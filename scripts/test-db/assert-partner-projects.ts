import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";
import type { AccountEmail } from "../../src/lib/account-security";
import { enablePartnerAccount } from "../../src/lib/partner-account";

test("private projects: accepted request, verified invitation, participants, messages and master approval", async () => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
  assert.equal(process.env.DATABASE_URL, target.url);
  assert.equal(process.env.DIRECT_URL, target.url);

  const { prisma } = await import("../../src/lib/prisma");
  const { ShowcaseError } = await import("../../src/lib/partner-showcase");
  const { updatePartnerRequest } = await import("../../src/lib/partner-requests");
  const { changeProject, createProject, joinProject, listProjects, readProject, resendProjectInvitation } =
    await import("../../src/lib/partner-projects");
  const userIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const [adminId, ownerId, anotherPartnerId, artistId] = userIds;
  const suffix = ownerId.slice(0, 8);
  const artistEmail = `artist-${suffix}@example.test`;
  const emailOutbox: AccountEmail[] = [];
  const sendEmail = async (email: AccountEmail) => { emailOutbox.push(email); };
  const errorStatus = (status: number) => (error: unknown) =>
    error instanceof ShowcaseError && error.status === status;
  const latestToken = () => {
    const url = emailOutbox.at(-1)?.text.match(/https?:\/\/\S+$/u)?.[0];
    assert.ok(url);
    const token = new URL(url).searchParams.get("invite");
    assert.match(token ?? "", /^[A-Za-z0-9_-]{43}$/u);
    return token!;
  };
  const readyFile = (projectId: string, authorId: string, label: string, mime = "audio/wav") => {
    const id = randomUUID();
    return prisma.partner_project_files.create({
      data: {
        id, project_id: projectId, author_id: authorId, name: `${label}.wav`, mime, size_bytes: 4096,
        kind: "version", label, comment: "", storage_key: `test-project-file/${projectId}/${id}`, state: "ready",
        upload_expires_at: new Date()
      }
    });
  };

  try {
    await prisma.user.createMany({
      data: [adminId, ownerId, anotherPartnerId].map((id) => ({
        id, email: `${id}@example.test`, name: "Project test account", isAdmin: id === adminId,
        emailVerified: new Date()
      }))
    });
    const owner = await enablePartnerAccount(prisma, {
      userId: ownerId, adminId, input: { slug: `project-a-${suffix}`, brandName: "Studio A" }
    });
    await enablePartnerAccount(prisma, {
      userId: anotherPartnerId, adminId, input: { slug: `project-b-${suffix}`, brandName: "Studio B" }
    });
    await prisma.user_notification_settings.create({ data: { user_id: ownerId, telegram: false } });
    await prisma.user.create({ data: { id: artistId, email: artistEmail, name: "Artist who joined as guest" } });
    await prisma.user_notification_settings.create({ data: { user_id: artistId, telegram: false } });
    await assert.rejects(listProjects(artistId), errorStatus(403));
    const local = await createProject(ownerId, {
      action: "create", title: "Internal", description: "", email: artistEmail
    }, sendEmail);
    assert.equal(emailOutbox.length, 0);
    assert.equal((await readProject(local.projectId, ownerId)).project.internal, true);
    await assert.rejects(readProject(local.projectId, artistId), errorStatus(403));
    await assert.rejects(joinProject(artistId, "x".repeat(43)), errorStatus(403));
    await changeProject(local.projectId, ownerId, { action: "status", status: "completed" });
    await enablePartnerAccount(prisma, {
      userId: artistId, adminId, input: { slug: `project-c-${suffix}`, brandName: "Studio C" }
    });
    const requestId = randomUUID();
    const confirmedAt = new Date();
    await prisma.partner_requests.create({
      data: {
        id: requestId, partner_id: owner.id, client_name: "Guest artist", client_email: artistEmail,
        description: "Mix the first single.", details: "", budget: "", status: "new",
        ip_digest: "0".repeat(64), dedup_digest: "0".repeat(64), code_expires_at: confirmedAt,
        confirmed_at: confirmedAt
      }
    });
    const createFromRequest = { action: "create", title: "First single", description: "Vocal mix", requestId } as const;
    await assert.rejects(createProject(ownerId, createFromRequest, sendEmail), errorStatus(409));
    await updatePartnerRequest(owner, { action: "update", id: requestId, status: "accepted", note: "" });
    await assert.rejects(createProject(anotherPartnerId, createFromRequest, sendEmail), errorStatus(404));
    const results = await Promise.all([
      createProject(ownerId, createFromRequest, sendEmail), createProject(ownerId, createFromRequest, sendEmail)
    ]);
    const id = results[0].projectId;
    assert.equal(results[1].projectId, id);
    assert.equal(emailOutbox.length, 1);
    assert.equal(emailOutbox[0].to, artistEmail);
    assert.deepEqual((await listProjects(anotherPartnerId)).projects, []);
    assert.equal((await readProject(id, ownerId)).project.status, "awaiting_confirmation");
    const request = await prisma.partner_requests.findUnique({ where: { id: requestId }, include: { history: true } });
    assert.equal(request?.status, "project");
    assert.equal(request.history.filter(({ status }) => status === "project").length, 1);

    const originalToken = latestToken();
    await assert.rejects(joinProject(anotherPartnerId, originalToken), errorStatus(403));
    await assert.rejects(resendProjectInvitation(id, ownerId, sendEmail), errorStatus(429));
    await prisma.partner_projects.update({
      where: { id }, data: { invited_at: new Date(Date.now() - 16 * 60_000) }
    });
    await resendProjectInvitation(id, ownerId, sendEmail);
    const token = latestToken();
    assert.notEqual(token, originalToken);
    await assert.rejects(joinProject(anotherPartnerId, originalToken), errorStatus(404));

    await assert.rejects(joinProject(artistId, token), errorStatus(403));
    await assert.rejects(readProject(id, artistId), errorStatus(404));
    await prisma.user.update({ where: { id: artistId }, data: { emailVerified: new Date() } });
    assert.equal((await joinProject(artistId, token)).projectId, id);
    await assert.rejects(joinProject(artistId, token), errorStatus(404));
    assert.equal((await readProject(id, artistId)).project.status, "awaiting_sources");
    assert.equal((await prisma.partner_requests.findUnique({ where: { id: requestId } }))?.client_user_id, artistId);
    await assert.rejects(readProject(id, anotherPartnerId), errorStatus(404));
    await assert.rejects(changeProject(id, anotherPartnerId, {
      action: "message", body: "Unrelated project", attachmentIds: []
    }), errorStatus(404));

    const direct = { action: "create", title: "Direct invite", description: "A second project", email: artistEmail } as const;
    await assert.rejects(createProject(artistId, direct, sendEmail), errorStatus(400));
    const otherProject = await createProject(anotherPartnerId, direct, sendEmail);
    assert.ok(otherProject.invitationSent);
    await joinProject(artistId, latestToken());
    assert.deepEqual(new Set((await listProjects(artistId)).projects.map(({ id }) => id)), new Set([id, otherProject.projectId]));

    await changeProject(id, ownerId, { action: "status", status: "in_progress" });
    const [file1, file2, outsiderFile] = await Promise.all([
      readyFile(id, ownerId, "Mix V1"), readyFile(id, ownerId, "Mix V2"), readyFile(otherProject.projectId, artistId, "Other track")
    ]);
    await assert.rejects(changeProject(id, artistId, {
      action: "message", body: "A file from my other project", attachmentIds: [outsiderFile.id]
    }), errorStatus(404));
    await changeProject(id, ownerId, { action: "message", body: "First mix", attachmentIds: [file1.id] });
    assert.equal((await listProjects(artistId)).projects.find((project) => project.id === id)?.unread, true);
    const artistView = await readProject(id, artistId);
    assert.deepEqual(artistView.messages[0].attachmentIds, [file1.id]);
    assert.equal(artistView.messages[0].author, "partner");
    assert.ok(!artistView.files.some(({ id }) => id === outsiderFile.id));
    assert.equal((await listProjects(artistId)).projects.find((project) => project.id === id)?.unread, false);
    await changeProject(id, artistId, { action: "message", body: "Artist response", attachmentIds: [] });
    assert.equal((await listProjects(ownerId)).projects[0].unread, true);

    const oldIds = Array.from({ length: 30 }, () => randomUUID());
    await prisma.partner_project_messages.createMany({
      data: oldIds.map((messageId) => ({
        id: messageId, project_id: id, author_id: artistId, body: "Earlier message", attachment_ids: [],
        created_at: new Date("2026-01-03T00:00:00Z")
      }))
    });
    const firstPage = await readProject(id, ownerId);
    assert.equal(firstPage.messages.length, 30);
    assert.ok(firstPage.nextCursor);
    const nextPage = await readProject(id, ownerId, firstPage.nextCursor);
    assert.equal(nextPage.messages.length, 2);
    assert.equal(nextPage.nextCursor, null);
    assert.deepEqual(
      new Set([...firstPage.messages.slice(2), ...nextPage.messages].map(({ id }) => id)), new Set(oldIds)
    );
    await assert.rejects(readProject(otherProject.projectId, artistId, firstPage.nextCursor), errorStatus(400));

    await assert.rejects(changeProject(id, artistId, { action: "propose", fileId: file1.id }), errorStatus(403));
    await changeProject(id, ownerId, { action: "propose", fileId: file1.id });
    await assert.rejects(changeProject(id, ownerId, {
      action: "review", fileId: file1.id, decision: "approve", comment: ""
    }), errorStatus(403));
    await assert.rejects(changeProject(id, artistId, {
      action: "review", fileId: file2.id, decision: "approve", comment: ""
    }), errorStatus(409));
    await changeProject(id, artistId, {
      action: "review", fileId: file1.id, decision: "changes", comment: "Please lower the lead vocal."
    });
    assert.equal((await readProject(id, artistId)).project.status, "changes_requested");
    await changeProject(id, ownerId, { action: "propose", fileId: file2.id });
    await changeProject(id, artistId, {
      action: "review", fileId: file2.id, decision: "approve", comment: "Approved for distribution."
    });
    const file3 = await readyFile(id, ownerId, "Mix V3");
    const approved = await readProject(id, artistId);
    assert.equal(approved.project.approvedId, file2.id);
    assert.equal(approved.project.status, "master_approved");
    assert.deepEqual(new Set(approved.files.map(({ id }) => id)), new Set([file1.id, file2.id, file3.id]));
    assert.deepEqual(new Set(approved.reviews.map(({ fileId, decision, author }) => `${fileId}:${decision}:${author}`)), new Set([
      `${file1.id}:proposed:partner`, `${file1.id}:changes:client`,
      `${file2.id}:proposed:partner`, `${file2.id}:approve:client`
    ]));
    await changeProject(id, ownerId, { action: "status", status: "completed" });
    await assert.rejects(changeProject(id, artistId, { action: "message", body: "After close", attachmentIds: [] }), errorStatus(409));
    assert.equal((await prisma.partner_requests.findUnique({ where: { id: requestId } }))?.status, "completed");
  } finally {
    const notifications = await prisma.ai_user_notifications.findMany({
      where: { user_id: { in: userIds }, kind: "partner_project_update" }, select: { id: true }
    });
    await prisma.partner_notification_events.deleteMany({ where: { id: { in: notifications.map(({ id }) => id) } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  }
});
