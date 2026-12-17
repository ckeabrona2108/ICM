import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";

test("Legacy admin requires a real owner, audits changes and serializes limited material grants", async () => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
  assert.equal(process.env.DATABASE_URL, target.url);
  assert.equal(process.env.DIRECT_URL, target.url);
  const { prisma } = await import("../../src/lib/prisma");
  const { adjustXp, grantAchievement, grantReward, LegacyAdminError, readAudit, revokeAchievement, updateDefinition, updateRewardSetting } = await import("../../src/lib/legacy/admin");
  const { readProfile, readLedger } = await import("../../src/lib/legacy/store");
  const [adminId, first, second] = [randomUUID(), randomUUID(), randomUUID()];
  const people = [adminId, first, second];
  const owner = (ownerId: string) => ({ adminId, ownerType: "ARTIST" as const, ownerId });
  const reason = "Legacy admin regression fixture";
  const rewardKey = "promo-release";
  const status = (expected: number) => (error: unknown) => error instanceof LegacyAdminError && error.status === expected;
  const [existing] = await prisma.$queryRaw<Array<{ enabled: boolean; terms: string | null; limit_total: number | null; updated_by: string | null; updated_at: Date }>>`
    SELECT enabled, terms, limit_total, updated_by::text, updated_at FROM icecream.legacy_reward_settings WHERE reward_key = ${rewardKey}`;
  const [existingDefinition] = await prisma.$queryRaw<Array<{ saved: unknown }>>`
    SELECT to_jsonb(d) AS saved FROM icecream.legacy_definition_overrides d WHERE achievement_id = 'A003'`;
  try {
    await prisma.user.createMany({ data: people.map((id) => ({ id, email: `${id}@example.test`, name: "Legacy admin fixture", isAdmin: id === adminId })) });
    await assert.rejects(() => grantAchievement(prisma, { ...owner(randomUUID()), achievementId: "A003", reason }), status(404));
    await assert.rejects(() => adjustXp(prisma, { ...owner(randomUUID()), delta: 100, reason }), status(404));
    await grantAchievement(prisma, { ...owner(first), achievementId: "A003", reason });
    await updateDefinition(prisma, { adminId, achievementId: "A003", patch: { enabled: false, xp: 100 }, reason });
    await assert.rejects(() => grantAchievement(prisma, { ...owner(second), achievementId: "A003", reason }), status(409));
    assert.equal((await readProfile(prisma, "ARTIST", first))?.xpTotal, 25);
    await revokeAchievement(prisma, { ...owner(first), achievementId: "A003", reason });
    assert.equal((await readProfile(prisma, "ARTIST", first))?.xpTotal, 0);
    assert.deepEqual((await readLedger(prisma, "ARTIST", first)).map(({ delta }) => delta).sort((a, b) => a - b), [-25, 25]);
    const changes = await readAudit(prisma, owner(first));
    const grant = changes.find(({ action }) => action === "grant");
    assert.equal(grant?.admin_id, adminId);
    assert.equal(grant?.reason, reason);
    assert.deepEqual(grant?.before, { level: 1, xp: 0, unlocked: false, revokedAt: null, grants: 0 });
    assert.deepEqual(grant?.after, { level: 1, xp: 25, unlocked: true, revokedAt: null, grants: 1 });
    await Promise.all([first, second].map((id) => adjustXp(prisma, { ...owner(id), delta: 3000, reason })));
    await updateRewardSetting(prisma, { adminId, rewardKey, enabled: true, limit: 1, reason });
    const results = await Promise.allSettled([first, second].map((id) => grantReward(prisma, { ...owner(id), rewardKey, reason })));
    assert.equal(results.filter(({ status: result }) => result === "fulfilled").length, 1);
    const rejected = results.find((result) => result.status === "rejected");
    assert.ok(rejected && status(409)(rejected.reason));
    assert.match(rejected.reason.message, /Лимит/);
    const winner = results[0].status === "fulfilled" ? first : second;
    await assert.rejects(() => grantReward(prisma, { ...owner(winner), rewardKey, reason }), /уже выдана/);
    const rewardActions = (await readAudit(prisma, owner(winner))).filter(({ action }) => action === "grant_reward");
    assert.equal(rewardActions.length, 1);
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: people } } });
    await prisma.$executeRaw`DELETE FROM icecream.legacy_admin_audit WHERE admin_id = ${adminId}::uuid`;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`DELETE FROM icecream.legacy_definition_overrides WHERE achievement_id = 'A003' AND updated_by = ${adminId}::uuid`;
      if (existingDefinition) await tx.$executeRaw`
        INSERT INTO icecream.legacy_definition_overrides
        SELECT * FROM jsonb_populate_record(NULL::icecream.legacy_definition_overrides, ${JSON.stringify(existingDefinition.saved)}::jsonb)
        ON CONFLICT DO NOTHING`;
    });
    if (existing) {
      await prisma.$executeRaw`
        UPDATE icecream.legacy_reward_settings SET enabled = ${existing.enabled}, terms = ${existing.terms},
          limit_total = ${existing.limit_total}, updated_by = ${existing.updated_by}::uuid, updated_at = ${existing.updated_at}
        WHERE reward_key = ${rewardKey}`;
    } else {
      await prisma.$executeRaw`DELETE FROM icecream.legacy_reward_settings WHERE reward_key = ${rewardKey}`;
    }
    await prisma.$disconnect();
  }
});
