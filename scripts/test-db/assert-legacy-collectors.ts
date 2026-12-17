import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";

test("Legacy reconciles verified publication, partner requests and concurrent awards in PostgreSQL", async () => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
  assert.equal(process.env.DATABASE_URL, target.url);
  assert.equal(process.env.DIRECT_URL, target.url);

  const { prisma } = await import("../../src/lib/prisma");
  const { collectArtistRaw, buildArtistFacts } = await import("../../src/lib/legacy/metrics-artist");
  const { collectPartnerRaw, buildPartnerFacts } = await import("../../src/lib/legacy/metrics-partner");
  const { enablePartnerAccount } = await import("../../src/lib/partner-account");
  const { syncOwner } = await import("../../src/lib/legacy/sync");
  const { readProfile, readUnlocks, readUnseenNotifications } = await import("../../src/lib/legacy/store");

  const artistId = randomUUID();
  const partnerUserId = randomUUID();
  const released = randomUUID();
  const delivered = randomUUID();
  const projectId = randomUUID();
  const fileId = randomUUID();
  const verifiedRequestId = randomUUID();
  const now = new Date();
  const started = new Date(now.getTime() - 3 * 86_400_000);
  const partnerEmail = `${partnerUserId}@example.test`;
  let partnerId: string | undefined;

  try {
    await prisma.user.createMany({
      data: [artistId, partnerUserId].map((id) => ({ id, email: `${id}@example.test`, name: "Legacy fixture", emailVerified: started, isAdmin: id === artistId }))
    });
    const partner = await enablePartnerAccount(prisma, {
      userId: partnerUserId, adminId: artistId, input: { slug: `legacy-${partnerUserId.slice(0, 8)}`, brandName: "Legacy Studio" }
    });
    partnerId = partner.id;
    await prisma.release.createMany({
      data: [released, delivered].map((id) => ({
        id, userId: artistId, preview: "", title: "Test single", date: started, language: "ru",
        genre: "pop", startDate: started, preorderDate: started, type: "single", status: "approved", confirmed: true
      }))
    });
    await prisma.release_platform_matches.createMany({
      data: [
        { release_id: released, platform: "apple_music", status: "ok", checked_at: now, last_url: "https://music.apple.com/album/1" },
        { release_id: delivered, platform: "spotify", status: "pending" }
      ]
    });
    const reportDay = now.toISOString().slice(0, 10);
    const report = { user_id: artistId, release_id: released, upc: "1", country: "RU", platform: "Apple Music",
      pay_streams: 50, source_file_name: "legacy.csv", updated_at: now };
    await prisma.analytics_report_snapshots.createMany({
      data: [
        { ...report, id: randomUUID(), report_date: new Date(`${reportDay}T01:00:00Z`), streams: 80, period_days: 7 },
        { ...report, id: randomUUID(), report_date: new Date(`${reportDay}T06:00:00Z`), streams: 100, period_days: 30 }
      ]
    });
    const request = {
      partner_id: partner.id, client_name: "Legacy fixture", description: "", details: "", budget: "",
      ip_digest: "0".repeat(64), dedup_digest: "1".repeat(64), code_expires_at: now
    };
    await prisma.partner_requests.createMany({ data: [
      { ...request, id: randomUUID(), client_email: partnerEmail.toUpperCase(), status: "new", confirmed_at: now },
      { ...request, id: verifiedRequestId, client_user_id: artistId, client_email: `${artistId}@example.test`, status: "completed", confirmed_at: now },
      { ...request, id: randomUUID(), client_email: "unconfirmed@example.test", status: "awaiting_email" }
    ] });
    await prisma.partner_projects.create({
      data: { id: projectId, partner_id: partner.id, partner_user_id: partnerUserId, client_user_id: artistId,
        request_id: verifiedRequestId, title: "Test mix", description: "", status: "completed", invite_email: `${artistId}@example.test`,
        release_id: released, approved_file_id: fileId }
    });
    await prisma.partner_project_files.create({
      data: { id: fileId, project_id: projectId, author_id: partnerUserId, name: "test.wav", mime: "audio/wav",
        size_bytes: 4096, kind: "version", label: "Master", comment: "", storage_key: `legacy-fixture/${fileId}`, state: "ready", upload_expires_at: now }
    });
    await prisma.partner_project_reviews.create({
      data: { id: randomUUID(), project_id: projectId, file_id: fileId, actor_id: partnerUserId, decision: "approve", comment: "" }
    });
    const beforeApproval = await collectPartnerRaw(prisma, partner.id);
    assert.ok(beforeApproval);
    assert.equal(buildPartnerFacts(beforeApproval, now).get("partner.projects_completed")?.value, 0);
    await prisma.partner_project_reviews.create({
      data: { id: randomUUID(), project_id: projectId, file_id: fileId, actor_id: artistId, decision: "approve", comment: "" }
    });

    const artist = buildArtistFacts(await collectArtistRaw(prisma, artistId), now);
    assert.equal(artist.get("releases.released")?.value, 1);
    assert.equal(artist.get("release.platforms_max")?.value, 1);
    assert.equal(artist.get("streams.total")?.value, 100);
    const partnerRaw = await collectPartnerRaw(prisma, partner.id);
    assert.ok(partnerRaw);
    const partnerFacts = buildPartnerFacts(partnerRaw, now);
    assert.equal(partnerFacts.get("partner.requests_confirmed")?.value, 1);
    assert.equal(partnerFacts.get("partner.projects_completed")?.value, 1);
    assert.equal(partnerFacts.get("partner.client_releases")?.value, 1);
    assert.equal(partnerFacts.get("partner.client_streams")?.value, 100);
    assert.equal(artist.get("catalog.confirmed_streams")?.value, 100);
    assert.equal(partnerFacts.get("catalog.confirmed_streams")?.value, 0);
    await prisma.$executeRaw`INSERT INTO icecream.legacy_catalog_exclusions (release_id,report_day,reason)
      VALUES (${released}::uuid, ${reportDay}::date, 'disputed')`;
    assert.equal((await collectArtistRaw(prisma, artistId)).catalogStreams?.value, 0);
    const yesterday = new Date(now.getTime() - 86_400_000);
    await prisma.analytics_report_snapshots.createMany({ data: [
      { ...report, id: randomUUID(), report_date: yesterday, streams: 500000 },
      { ...report, user_id: partnerUserId, id: randomUUID(), country: "GB", report_date: yesterday, streams: 500000 }
    ] });
    assert.equal((await collectArtistRaw(prisma, artistId)).catalogStreams?.value, 500000);
    assert.equal((await collectPartnerRaw(prisma, partner.id))?.catalogStreams?.value, 0);
    const dryRun = await syncOwner(prisma, "ARTIST", artistId, { source: "backfill", dryRun: true, now });
    assert.ok(dryRun?.plan.unlocks.some(({ achievementId }) => achievementId === "A006"));
    assert.ok(dryRun?.plan.unlocks.some(({ achievementId }) => achievementId === "A121"));
    assert.equal(await readProfile(prisma, "ARTIST", artistId), null);
    const results = await Promise.all([
      syncOwner(prisma, "ARTIST", artistId, { source: "event", now }),
      syncOwner(prisma, "ARTIST", artistId, { source: "event", now }),
      syncOwner(prisma, "PARTNER", partner.id, { source: "event", now })
    ]);
    assert.equal(results.slice(0, 2).flatMap((result) => result?.inserted ?? []).filter((id) => id === "A006").length, 1);
    assert.equal(results.slice(0, 2).flatMap((result) => result?.inserted ?? []).filter((id) => id === "A121").length, 1);
    const { readOwnLabelProgress } = await import("../../src/lib/legacy/unlocks-server");
    assert.deepEqual(await readOwnLabelProgress(prisma, "ARTIST", artistId),
      { achievementId: "A121", threshold: 500000, streams: 500000, earned: true });
    assert.deepEqual(await readOwnLabelProgress(prisma, "PARTNER", partner.id),
      { achievementId: "P061", threshold: 500000, streams: 0, earned: false });
    const managedId = randomUUID();
    await prisma.release.create({ data: {
      id: managedId, userId: partnerUserId, preview: "", title: "Managed record", date: started, language: "ru",
      genre: "pop", startDate: started, preorderDate: started, type: "single", status: "approved", confirmed: true
    } });
    const managedReport = await prisma.analytics_report_snapshots.create({ data: {
      ...report, id: randomUUID(), upc: "2", user_id: partnerUserId, release_id: managedId, report_date: yesterday, streams: 499999
    } });
    const { getImprintState } = await import("../../src/lib/imprint");
    await syncOwner(prisma, "PARTNER", partner.id, { source: "event", now });
    assert.equal((await getImprintState(partnerUserId)).active, false);
    await prisma.analytics_report_snapshots.update({ where: { id: managedReport.id }, data: { streams: 500000 } });
    const managedResult = await syncOwner(prisma, "PARTNER", partner.id, { source: "event", now });
    assert.ok(managedResult?.inserted.includes("P061"));
    assert.equal((await getImprintState(partnerUserId)).active, true);
    assert.equal((await getImprintState(artistId)).active, true);
    assert.deepEqual(await readOwnLabelProgress(prisma, "PARTNER", partner.id),
      { achievementId: "P061", threshold: 500000, streams: 500000, earned: true });
    const { getPartnerLegacyIntro } = await import("../../src/lib/legacy/intro");
    const enabled = process.env.LEGACY_ENABLED;
    try {
      process.env.LEGACY_ENABLED = "0";
      assert.equal(await getPartnerLegacyIntro(partner.id), null);
      process.env.LEGACY_ENABLED = "1";
      const intro = await getPartnerLegacyIntro(partner.id);
      assert.ok(intro?.earned.includes("Свой лейбл"));
      assert.equal(intro?.threshold, 500000);
      assert.equal(intro?.xp, (await readProfile(prisma, "PARTNER", partner.id))?.xpTotal);
    } finally {
      if (enabled === undefined) delete process.env.LEGACY_ENABLED;
      else process.env.LEGACY_ENABLED = enabled;
    }
    assert.ok(results[2]?.inserted.includes("P010"));
    assert.ok(results[2]?.inserted.includes("P023"));
    assert.ok(results[2]?.inserted.includes("P031"));
    const artistUnlocks = await readUnlocks(prisma, "ARTIST", artistId);
    const partnerUnlocks = await readUnlocks(prisma, "PARTNER", partner.id);
    assert.ok(artistUnlocks.every(({ achievementId }) => achievementId.startsWith("A")));
    assert.ok(partnerUnlocks.every(({ achievementId }) => achievementId.startsWith("P")));
    assert.deepEqual(await readUnlocks(prisma, "PARTNER", artistId), []);
    assert.equal((await readProfile(prisma, "ARTIST", artistId))?.xpTotal, artistUnlocks.reduce((sum, { xp }) => sum + xp, 0));
    const [journal] = await prisma.$queryRaw<Array<{ count: number; xp: number }>>`
      SELECT COUNT(*)::integer AS count, SUM(delta)::integer AS xp FROM icecream.legacy_xp_ledger
      WHERE owner_type = 'ARTIST' AND owner_id = ${artistId}::uuid AND achievement_id = 'A006'`;
    assert.deepEqual(journal, { count: 1, xp: 150 });
    assert.deepEqual((await readUnseenNotifications(prisma, "ARTIST", artistId)).map(({ kind }) => kind), ["summary"]);
  } finally {
    if (partnerId) {
      await prisma.partner_projects.deleteMany({ where: { id: projectId } });
      await prisma.partner_requests.deleteMany({ where: { partner_id: partnerId } });
      await prisma.$executeRaw`DELETE FROM icecream.partner_accounts WHERE id = ${partnerId}::uuid`;
      assert.deepEqual(await readUnlocks(prisma, "PARTNER", partnerId), []);
    }
    await prisma.user.deleteMany({ where: { id: { in: [artistId, partnerUserId] } } });
    assert.deepEqual(await readUnlocks(prisma, "ARTIST", artistId), []);
    await prisma.$disconnect();
  }
});
