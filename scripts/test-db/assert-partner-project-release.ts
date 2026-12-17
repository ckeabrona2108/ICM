import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CopyObjectCommand, GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";

test("an approved project master creates one artist-owned draft with an independent private master", async (t) => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
  assert.equal(process.env.DATABASE_URL, target.url);
  assert.equal(process.env.DIRECT_URL, target.url);
  const bucket = "local-private-project-release-test";
  Object.assign(process.env, {
    S3_ENDPOINT: "http://127.0.0.1:59999",
    S3_ACCESS_KEY_ID: "test-key",
    S3_SECRET_ACCESS_KEY: "test-value",
    S3_BUCKET: "local-release-test",
    PARTNER_PROJECT_STORAGE_BUCKET: bucket
  });

  const { prisma } = await import("../../src/lib/prisma");
  const { mapReleaseToCabinetRelease } = await import("../../src/lib/cabinet-release-server");
  const { mapCabinetReleaseToWizardSeed } = await import("../../src/lib/map-cabinet-to-wizard-seed");
  const { enablePartnerAccount } = await import("../../src/lib/partner-account");
  const { getAdminReleaseDownloadTarget } = await import("../../src/lib/admin-release-details");
  const { resolveTrackAudioAsset } = await import("../../src/lib/release-media-asset");
  const { signPartnerReleaseMasterDownload } = await import("../../src/lib/partner-project-storage");
  const { createReleaseDraftFromProject, partnerReleaseMasterReleaseId, readPartnerReleaseMaster } =
    await import("../../src/lib/partner-project-release");

  const userIds = [randomUUID(), randomUUID(), randomUUID()];
  const [partnerId, artistId, adminId] = userIds;
  const projectId = randomUUID();
  const fileId = randomUUID();
  const sourceKey = `project-files/${projectId}/${fileId}-${randomUUID()}.flac`;
  const sourceName = "Мастер согласован.flac";
  const media = Buffer.alloc(120);
  media.write("fLaC");
  const etag = '"test-etag"';
  const copied = new Set<string>();
  const missing = Object.assign(new Error("Missing test fixture"), {
    name: "NotFound", $metadata: { httpStatusCode: 404 }
  });
  let sourceAvailable = true;
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
  t.mock.method(S3Client.prototype, "send", async (command: CopyObjectCommand | GetObjectCommand | HeadObjectCommand) => {
    if (command.input.Bucket !== bucket) throw missing;
    if (command instanceof HeadObjectCommand) {
      if ((!sourceAvailable || command.input.Key !== sourceKey) && !copied.has(command.input.Key ?? "")) throw missing;
      return { ContentLength: media.length, ETag: etag, ContentType: "audio/flac" };
    }
    if (command instanceof GetObjectCommand) {
      assert.equal(command.input.Key, sourceKey);
      assert.equal(command.input.IfMatch, etag);
      assert.equal(command.input.Range, "bytes=0-119");
      return {
        ContentLength: media.length, ContentRange: "bytes 0-119/120", ETag: etag,
        Body: { transformToWebStream: () => new ReadableStream({
          start(controller) { controller.enqueue(media); controller.close(); }
        }) }
      };
    }
    assert(command instanceof CopyObjectCommand);
    assert.equal(command.input.CopySource, `${bucket}/${sourceKey}`);
    assert.equal(command.input.IfNoneMatch, "*");
    assert.ok(command.input.Key);
    copied.add(command.input.Key);
    return {};
  });

  try {
    await prisma.user.createMany({ data: userIds.map((id) => ({
      id, email: `${id}@example.test`, name: "Release bridge fixture", isAdmin: id === adminId
    })) });
    const partner = await enablePartnerAccount(prisma, {
      userId: partnerId, adminId, input: { slug: `bridge-${partnerId.slice(0, 8)}`, brandName: "Bridge fixture" }
    });
    const project = await prisma.partner_projects.create({ data: {
      id: projectId, partner_id: partner.id, partner_user_id: partnerId, client_user_id: artistId,
      title: "Проверяемый релиз", description: "Project-only notes", status: "in_review",
      invite_email: `${artistId}@example.test`
    } });
    await assert.rejects(createReleaseDraftFromProject(projectId, partnerId), { status: 404 });
    await assert.rejects(createReleaseDraftFromProject(projectId, artistId), { status: 409 });
    assert.equal(copied.size, 0);
    await prisma.partner_project_files.create({ data: {
      id: fileId, project_id: projectId, author_id: partnerId, name: sourceName, mime: "audio/flac", state: "ready",
      size_bytes: media.length, kind: "result", label: "Approved", comment: "", storage_key: sourceKey,
      upload_expires_at: new Date()
    } });
    await prisma.partner_projects.update({ where: { id: projectId }, data: { status: "master_approved", approved_file_id: fileId } });

    const [releaseId, repeatedId] = await Promise.all([
      createReleaseDraftFromProject(projectId, artistId), createReleaseDraftFromProject(projectId, artistId)
    ]);
    assert.equal(repeatedId, releaseId);
    assert.equal(copied.size, 1);
    const linked = await prisma.partner_projects.findUniqueOrThrow({ where: { id: projectId } });
    assert.equal(linked.release_id, releaseId);
    assert.ok(linked.release_drafted_at);
    const release = await prisma.release.findUniqueOrThrow({ where: { id: releaseId }, include: { track: true } });
    assert.equal(release.userId, artistId);
    assert.equal(await prisma.release.count({ where: { userId: artistId } }), 1);
    const cabinet = await mapReleaseToCabinetRelease(release, 1);
    assert.equal(cabinet.status, "draft");
    assert.equal(cabinet.paid, false);
    const seed = mapCabinetReleaseToWizardSeed(cabinet);
    const track = seed.tracks?.[0];
    assert.equal(seed.title, project.title);
    assert.equal(seed.releaseDate, "");
    assert.equal(track?.name, sourceName);
    assert.equal(track.hasAudio, true);
    assert.equal(track.durationSec, undefined);
    assert.ok(track.audioUpload);
    const audio = track.audioUpload;
    assert.equal(audio.sizeBytes, media.length);
    assert.equal(audio.contentType, "audio/flac");
    assert.equal(track.audioUrl, `/api/uploads/object/${audio.storageKey}`);
    assert.equal(partnerReleaseMasterReleaseId(audio.storageKey), releaseId);
    assert.equal(partnerReleaseMasterReleaseId(audio.storageKey.replace(releaseId, randomUUID())), null);
    assert.equal(partnerReleaseMasterReleaseId(`${audio.storageKey}/extra`), null);
    assert.equal(await readPartnerReleaseMaster(audio.storageKey, partnerId), null);
    assert.equal(await readPartnerReleaseMaster(`${audio.storageKey.slice(0, -41)}${randomUUID()}.flac`), null);
    const master = await readPartnerReleaseMaster(audio.storageKey, artistId);
    assert.equal(master?.fileName, sourceName);

    sourceAvailable = false;
    await prisma.partner_projects.delete({ where: { id: projectId } });
    const check = (userId?: string) => resolveTrackAudioAsset({ trackId: "track-1", audioFile: audio, userId, requireReachable: true });
    assert.equal((await check(artistId)).storageKey, audio.storageKey);
    assert.equal((await check(partnerId)).storageKey, null);
    assert.equal((await check()).storageKey, null);
    assert.deepEqual(await getAdminReleaseDownloadTarget({ releaseId, fileId: "track-1-audio" }), {
      storageKey: audio.storageKey, url: audio.url
    });
    assert.ok(master);
    const signed = new URL((await signPartnerReleaseMasterDownload(master)).url);
    assert.equal(signed.pathname, `/${bucket}/${audio.storageKey}`);
    assert.equal(signed.searchParams.get("response-cache-control"), "private, no-store");
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  }
});
