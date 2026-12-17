import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";
import { enablePartnerAccount } from "../../src/lib/partner-account";
import { portfolioSchema, profileSchema, serviceSchema, SPECIALTIES } from "../../src/lib/partner-showcase-schema";

test("showcase review, ownership, and public visibility on migrated PostgreSQL", async () => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
  assert.equal(process.env.DATABASE_URL, target.url);
  assert.equal(process.env.DIRECT_URL, target.url);

  const { prisma } = await import("../../src/lib/prisma");
  const {
    ShowcaseError, listShowcaseReviews, moderateShowcase, readPublicShowcase, readShowcaseCabinet,
    readShowcasePreview, updateShowcase
  } = await import("../../src/lib/partner-showcase");
  const adminId = randomUUID();
  const ownerAId = randomUUID();
  const ownerBId = randomUUID();
  const userIds = [adminId, ownerAId, ownerBId];
  const suffix = ownerAId.slice(0, 8);
  const slugA = `showcase-a-${suffix}`;
  const slugB = `showcase-b-${suffix}`;

  const errorStatus = (status: number) => (error: unknown) =>
    error instanceof ShowcaseError && error.status === status;

  try {
    await prisma.user.createMany({
      data: userIds.map((id) => ({
        id, email: `${id}@example.test`, name: "Showcase test account", isAdmin: id === adminId
      }))
    });
    const [partnerA, partnerB] = await Promise.all([
      enablePartnerAccount(prisma, { userId: ownerAId, adminId, input: { slug: slugA, brandName: "Studio A" } }),
      enablePartnerAccount(prisma, { userId: ownerBId, adminId, input: { slug: slugB, brandName: "Studio B" } })
    ]);
    const profileA = profileSchema.parse({
      slug: slugA, brandName: "Studio A", summary: "First approved summary", specialties: [SPECIALTIES[0]]
    });
    const profileB = profileSchema.parse({
      slug: slugB, brandName: "Studio B", summary: "Second private profile", specialties: [SPECIALTIES[2]]
    });
    const service = serviceSchema.parse({ slug: "mixing", title: "Mixing", priceType: "fixed", amount: 45, visible: true });
    const portfolio = portfolioSchema.parse({
      title: "Published track", url: "https://example.test/work", kind: "platform", rightsConfirmed: true
    });
    const releaseDate = new Date("2026-01-01T00:00:00Z");
    const icmLinks = await Promise.all([partnerA, partnerB].map(async (partner, index) => {
      const shortName = `showcase-release-${index}-${suffix}`;
      await prisma.release.create({
        data: {
          userId: partner.userId,
          title: `Test release ${index}`,
          preview: "",
          date: releaseDate,
          startDate: releaseDate,
          preorderDate: releaseDate,
          language: "English",
          genre: "Electronica",
          type: "single",
          status: "approved",
          confirmed: true,
          promo_links: { create: { shortName } }
        }
      });
      return portfolioSchema.parse({
        title: `ICECREAMMUSIC release ${index}`,
        url: `https://www.icecreammusic.net/l/${shortName}`, kind: "icm", rightsConfirmed: true
      });
    }));

    await updateShowcase(partnerA, { action: "saveProfile", profile: profileA });
    await updateShowcase(partnerB, { action: "saveProfile", profile: profileB });
    await assert.rejects(updateShowcase(partnerB, { action: "saveProfile", profile: profileA }), errorStatus(409));
    const savedA = await updateShowcase(partnerA, { action: "saveService", service });
    await updateShowcase(partnerA, { action: "savePortfolio", item: portfolio });
    await updateShowcase(partnerA, { action: "savePortfolio", item: icmLinks[0] });
    await assert.rejects(updateShowcase(partnerA, { action: "savePortfolio", item: icmLinks[1] }), errorStatus(400));
    const serviceA = savedA.services[0];
    assert.ok(serviceA);
    await assert.rejects(updateShowcase(partnerA, { action: "saveService", service }), errorStatus(409));
    await updateShowcase(partnerB, { action: "saveService", service });
    await assert.rejects(updateShowcase(partnerB, { action: "archiveService", id: serviceA.id }), errorStatus(404));
    assert.equal((await readShowcaseCabinet(partnerA.id)).services[0].archived, false);
    assert.equal((await readShowcasePreview(partnerB))?.profile.brandName, profileB.brandName);
    assert.equal(await readPublicShowcase(slugA), null);
    await assert.rejects(updateShowcase(partnerA, { action: "publish" }), errorStatus(409));

    await updateShowcase(partnerA, { action: "submit" });
    assert.equal(await readPublicShowcase(slugA), null);
    const review = (await listShowcaseReviews()).rows.find((row) => row.partnerId === partnerA.id);
    assert.ok(review);
    assert.equal(review.reviewStatus, "pending");
    const decision = { partnerId: partnerA.id, adminId, revision: review.revision };
    await assert.rejects(moderateShowcase({
      ...decision, revision: review.revision - 1, action: "approve", reason: ""
    }), errorStatus(409));
    await moderateShowcase({ ...decision, action: "approve", reason: "" });
    assert.equal(await readPublicShowcase(slugA), null);
    await updateShowcase(partnerA, { action: "publish" });
    const published = await readPublicShowcase(slugA);
    assert.equal(published?.profile.summary, profileA.summary);
    assert.deepEqual(published?.services.map(({ id }) => id), [serviceA.id]);
    assert.deepEqual(new Set(published?.portfolio.map(({ title }) => title)), new Set([portfolio.title, icmLinks[0].title]));
    assert.equal(await readPublicShowcase(slugB), null);

    await moderateShowcase({ ...decision, action: "hide_service", reason: "Test moderation", serviceId: serviceA.id });
    assert.deepEqual((await readPublicShowcase(slugA))?.services, []);
    await moderateShowcase({ ...decision, action: "restore_service", reason: "Test restoration", serviceId: serviceA.id });
    assert.equal((await readPublicShowcase(slugA))?.services[0]?.id, serviceA.id);
    await updateShowcase(partnerA, { action: "unpublish" });
    assert.equal(await readPublicShowcase(slugA), null);
    await updateShowcase(partnerA, { action: "publish" });
    assert.ok(await readPublicShowcase(slugA));

    await updateShowcase(partnerA, {
      action: "saveProfile", profile: { ...profileA, summary: "New draft summary" }
    });
    assert.equal((await readPublicShowcase(slugA))?.profile.summary, profileA.summary);
    assert.equal((await readShowcasePreview(partnerA))?.profile.summary, "New draft summary");
    await assert.rejects(updateShowcase(partnerA, { action: "publish" }), errorStatus(409));

    const latest = (await listShowcaseReviews()).rows.find((row) => row.partnerId === partnerA.id);
    assert.ok(latest);
    await moderateShowcase({ ...decision, revision: latest.revision, action: "suspend", reason: "Test suspension" });
    assert.equal(await readPublicShowcase(slugA), null);
    assert.equal((await readShowcaseCabinet(partnerA.id)).reviewStatus, "suspended");
    assert.equal((await readShowcasePreview(partnerA))?.profile.summary, "New draft summary");
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  }
});
