import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";
import type { AccountEmail } from "../../src/lib/account-security";
import { enablePartnerAccount } from "../../src/lib/partner-account";
import { publicPartnerRequestSchema } from "../../src/lib/partner-request-schema";
import { profileSchema, serviceSchema, SPECIALTIES } from "../../src/lib/partner-showcase-schema";

test("confirmed guest requests, partner ownership, spam review and delivery limits on migrated PostgreSQL", async () => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
  assert.equal(process.env.DATABASE_URL, target.url);
  assert.equal(process.env.DIRECT_URL, target.url);

  const { prisma } = await import("../../src/lib/prisma");
  const { ShowcaseError, listShowcaseReviews, moderateShowcase, updateShowcase } =
    await import("../../src/lib/partner-showcase");
  const {
    beginPartnerRequest, confirmPartnerRequest, listPartnerRequestReports, listPartnerRequests,
    resolvePartnerRequestReport, updatePartnerRequest
  } = await import("../../src/lib/partner-requests");
  const userIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const [adminId, ownerAId, ownerBId, artistId] = userIds;
  const suffix = ownerAId.slice(0, 8);
  const slugA = `request-a-${suffix}`;
  const slugB = `request-b-${suffix}`;
  const clientEmail = `guest-${suffix}@example.test`;
  const emailOutbox: AccountEmail[] = [];
  const sendEmail = async (email: AccountEmail) => { emailOutbox.push(email); };
  const errorStatus = (status: number) => (error: unknown) =>
    error instanceof ShowcaseError && error.status === status;

  const guestInput = publicPartnerRequestSchema.parse({
    action: "start", partnerSlug: slugA, serviceSlug: "mixing", name: "Guest client", email: clientEmail,
    description: "Mix a vocal track for my next release.", consent: true
  });
  assert.equal(guestInput.action, "start");
  const lastCode = () => {
    const code = emailOutbox.at(-1)?.text.match(/\b\d{8}\b/u)?.[0];
    assert.ok(code);
    return code;
  };

  try {
    await prisma.user.createMany({
      data: userIds.map((id) => ({
        id, email: `${id}@example.test`, name: "Request test account", isAdmin: id === adminId
      }))
    });
    const [partnerA, partnerB] = await Promise.all([
      enablePartnerAccount(prisma, { userId: ownerAId, adminId, input: { slug: slugA, brandName: "Studio A" } }),
      enablePartnerAccount(prisma, { userId: ownerBId, adminId, input: { slug: slugB, brandName: "Studio B" } })
    ]);
    await updateShowcase(partnerA, {
      action: "saveProfile", profile: profileSchema.parse({
        slug: slugA, brandName: "Studio A", summary: "Vocal mixing service", specialties: [SPECIALTIES[2]]
      })
    });
    await updateShowcase(partnerA, {
      action: "saveService", service: serviceSchema.parse({
        slug: "mixing", title: "Vocal mixing", priceType: "quote", visible: true
      })
    });
    await assert.rejects(beginPartnerRequest(guestInput, "192.0.2.10", sendEmail), errorStatus(404));
    await updateShowcase(partnerA, { action: "submit" });
    const review = (await listShowcaseReviews()).rows.find((row) => row.partnerId === partnerA.id);
    assert.ok(review);
    await moderateShowcase({ partnerId: partnerA.id, adminId, action: "approve", revision: review.revision, reason: "" });
    await updateShowcase(partnerA, { action: "publish" });

    await beginPartnerRequest({ ...guestInput, website: "hidden-field" }, "192.0.2.10", sendEmail);
    assert.equal(emailOutbox.length, 0);
    assert.equal(await prisma.partner_requests.count({ where: { partner_id: partnerA.id } }), 0);

    const first = await beginPartnerRequest(guestInput, "192.0.2.10", sendEmail);
    const firstCode = lastCode();
    assert.equal(emailOutbox[0].to, clientEmail);
    assert.deepEqual((await listPartnerRequests(partnerA.id)).rows, []);
    await assert.rejects(beginPartnerRequest(guestInput, "192.0.2.11", sendEmail), errorStatus(409));
    const differentCode = firstCode === "00000000" ? "00000001" : "00000000";
    await assert.rejects(confirmPartnerRequest(first, differentCode), errorStatus(400));
    assert.deepEqual((await listPartnerRequests(partnerA.id)).rows, []);

    // Move the first fixture beyond the resend cooldown to exercise the confirmation race.
    await prisma.partner_requests.update({
      where: { id: first }, data: { created_at: new Date(Date.now() - 61_000) }
    });
    const resend = await beginPartnerRequest(guestInput, "192.0.2.11", sendEmail);
    const resendCode = lastCode();
    const confirmations = await Promise.all([
      confirmPartnerRequest(first, firstCode), confirmPartnerRequest(resend, resendCode)
    ]);
    assert.equal(confirmations[0].requestId, confirmations[1].requestId);
    assert.deepEqual(confirmations.map(({ notifyUserId }) => notifyUserId).filter(Boolean), [ownerAId]);
    const requestId = confirmations[0].requestId;
    await assert.rejects(confirmPartnerRequest(first, firstCode), errorStatus(400));
    await assert.rejects(confirmPartnerRequest(resend, resendCode), errorStatus(400));
    const inbox = (await listPartnerRequests(partnerA.id)).rows;
    assert.deepEqual(inbox.map(({ id }) => id), [requestId]);
    assert.equal(inbox[0].serviceTitle, "Vocal mixing");
    assert.equal(inbox[0].email, clientEmail);
    assert.equal((await prisma.partner_requests.findUnique({ where: { id: requestId } }))?.client_user_id, null);
    assert.deepEqual((await listPartnerRequests(partnerB.id)).rows, []);

    await assert.rejects(updatePartnerRequest(partnerB, {
      id: requestId, action: "update", status: "accepted", note: "Different partner"
    }), errorStatus(404));
    await assert.rejects(updatePartnerRequest(partnerA, {
      id: requestId, action: "update", status: "completed", note: ""
    }), errorStatus(409));
    await updatePartnerRequest(partnerA, { id: requestId, action: "update", status: "reviewing", note: "Private review note" });
    await updatePartnerRequest(partnerA, { id: requestId, action: "update", status: "accepted", note: "Private accepted note" });
    const accepted = (await listPartnerRequests(partnerA.id, "accepted")).rows[0];
    assert.equal(accepted.note, "Private accepted note");
    assert.deepEqual(new Set(accepted.history.map(({ status }) => status)), new Set(["new", "reviewing", "accepted"]));

    await updatePartnerRequest(partnerA, { id: requestId, action: "report_spam" });
    const pendingReport = (await listPartnerRequestReports()).rows.find(({ id }) => id === requestId);
    assert.ok(pendingReport);
    assert.ok(!("email" in pendingReport));
    await resolvePartnerRequestReport(requestId, adminId, "legitimate", "Confirmed by moderation");
    await assert.rejects(resolvePartnerRequestReport(requestId, adminId, "spam", "Already handled"), errorStatus(409));
    const reviewRecord = await prisma.partner_requests.findUnique({ where: { id: requestId } });
    assert.equal(reviewRecord?.spam_resolution, "legitimate");
    assert.equal(reviewRecord?.spam_resolved_by, adminId);
    assert.equal(reviewRecord?.spam_reason, "Confirmed by moderation");

    const awaiting = await beginPartnerRequest({
      ...guestInput, description: "A distinct request for album vocal takes."
    }, "192.0.2.12", sendEmail);
    const awaitingCode = lastCode();
    await assert.rejects(beginPartnerRequest({
      ...guestInput, description: "One more separately requested service."
    }, "192.0.2.13", sendEmail), errorStatus(429));
    assert.equal(emailOutbox.length, 3);

    const artistRequest = await beginPartnerRequest({
      ...guestInput, email: `${artistId}@example.test`, name: "Signed-in artist",
      description: "An artist would like mixing for two tracks."
    }, "192.0.2.14", sendEmail);
    await confirmPartnerRequest(artistRequest, lastCode(), artistId);
    assert.equal((await prisma.partner_requests.findUnique({ where: { id: artistRequest } }))?.client_user_id, artistId);

    await updateShowcase(partnerA, { action: "unpublish" });
    await assert.rejects(confirmPartnerRequest(awaiting, awaitingCode), errorStatus(404));
    assert.deepEqual((await listPartnerRequests(partnerA.id)).rows.map(({ id }) => id), [artistRequest, requestId]);

    // Imported or bulk-confirmed rows can differ at microsecond precision within one millisecond.
    const historicalIds = Array.from({ length: 20 }, () => randomUUID());
    const historicalDate = new Date("2026-01-03T00:00:00Z");
    await prisma.partner_requests.createMany({
      data: historicalIds.map((id) => ({
        id, partner_id: partnerA.id, client_name: "Historical fixture", client_email: `${id}@example.test`,
        description: "Historical request", details: "", budget: "", status: "new",
        ip_digest: "0".repeat(64), dedup_digest: "0".repeat(64), code_expires_at: historicalDate,
        confirmed_at: historicalDate
      }))
    });
    for (const [index, id] of historicalIds.entries()) {
      await prisma.$executeRaw`
        UPDATE icecream.partner_requests
        SET created_at = ${historicalDate}::timestamptz + ${index + 1} * interval '1 microsecond'
        WHERE id = ${id}::uuid
      `;
    }
    const firstPage = await listPartnerRequests(partnerA.id);
    assert.ok(firstPage.nextCursor);
    const secondPage = await listPartnerRequests(partnerA.id, undefined, firstPage.nextCursor);
    assert.deepEqual(
      [...firstPage.rows, ...secondPage.rows].map(({ id }) => id),
      [artistRequest, requestId, ...historicalIds.reverse()]
    );
    assert.equal(secondPage.nextCursor, null);
    await assert.rejects(listPartnerRequests(partnerB.id, undefined, firstPage.nextCursor), errorStatus(400));
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  }
});
