import assert from "node:assert/strict";
import test from "node:test";

import { CopyObjectCommand, GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";

test("private project uploads validate and pin the source while creating a separate release master", async (t) => {
  const env = {
    S3_ENDPOINT: "http://127.0.0.1:59999",
    S3_ACCESS_KEY_ID: "test-access",
    S3_SECRET_ACCESS_KEY: "test-signing-key",
    S3_BUCKET: "legacy-test-bucket",
    PARTNER_PROJECT_STORAGE_BUCKET: "project-test-private"
  };
  const names = Object.keys(env);
  const old = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [name, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  const {
    copyPartnerProjectMasterForRelease,
    createPartnerProjectUpload,
    finalizePartnerProjectUpload,
    getPartnerProjectUploadSpec,
    signPartnerProjectDownload
  } = await import("@/lib/partner-project-storage");
  const projectId = "11111111-1111-4111-8111-111111111111";
  const releaseId = "22222222-2222-4222-8222-222222222222";
  const fileId = "33333333-3333-4333-8333-333333333333";
  const fileName = "Финальный мастер.FLAC";
  const input = { projectId, fileId, fileName, sizeBytes: 120, contentType: "audio/x-flac" };
  assert.throws(() => getPartnerProjectUploadSpec({ ...input, sizeBytes: 200 * 1024 ** 2 + 1 }), { status: 413 });
  const upload = await createPartnerProjectUpload(input);
  const uploadUrl = new URL(upload.url);

  assert.equal(upload.headers["Content-Type"], "audio/flac");
  assert.equal(uploadUrl.searchParams.get("X-Amz-SignedHeaders"), "content-length;content-type;host");
  assert.match(uploadUrl.pathname, /^\/project-test-private\/project-staging\//u);
  process.env.PARTNER_PROJECT_STORAGE_BUCKET = env.S3_BUCKET;
  await assert.rejects(createPartnerProjectUpload(input), { status: 503 });
  process.env.PARTNER_PROJECT_STORAGE_BUCKET = env.PARTNER_PROJECT_STORAGE_BUCKET;

  const media = Buffer.alloc(120);
  media.write("fLaC");
  const etag = '"temporaryETag"';
  const copies: string[] = [];
  let source: string | undefined;
  t.mock.method(S3Client.prototype, "send", async (command: CopyObjectCommand | GetObjectCommand | HeadObjectCommand) => {
    assert.equal(command.input.Bucket, env.PARTNER_PROJECT_STORAGE_BUCKET);
    if (command instanceof HeadObjectCommand) {
      source = command.input.Key;
      return { ContentLength: 120, ETag: etag, VersionId: "v1", ContentType: "audio/flac" };
    }
    if (command instanceof GetObjectCommand) {
      assert.equal(command.input.Key, source);
      assert.equal(command.input.Range, "bytes=0-119");
      assert.equal(command.input.IfMatch, etag);
      assert.equal(command.input.VersionId, "v1");
      return {
        Body: {
          transformToWebStream: () => new ReadableStream({
            start(controller) {
              controller.enqueue(media);
              controller.close();
            }
          })
        },
        ContentRange: "bytes 0-119/120",
        ContentLength: 120,
        ETag: etag
      };
    }
    assert(command instanceof CopyObjectCommand);
    const copy = command.input;
    assert.equal(copy.CopySource, `${env.PARTNER_PROJECT_STORAGE_BUCKET}/${source}?versionId=v1`);
    assert.equal(copy.CopySourceIfMatch, etag);
    assert.equal(copy.IfNoneMatch, "*");
    assert.equal(copy.MetadataDirective, "REPLACE");
    assert(copy.Key);
    copies.push(copy.Key);
    return {};
  });

  const pending = { ...input, key: upload.key, expiresAt: upload.expiresAt };
  const final = await finalizePartnerProjectUpload(pending);
  assert.equal(final.key, copies[0]);
  assert.match(final.key, new RegExp(`^project-files/${projectId}/${fileId}-[a-f0-9-]+\\.flac$`, "u"));
  const download = await signPartnerProjectDownload({ projectId, key: final.key, fileName, inline: true });
  assert.match(new URL(download.url).searchParams.get("response-content-disposition") ?? "", /^inline; filename="[^"]+"; filename\*=UTF-8''%/u);
  assert.throws(() => signPartnerProjectDownload({ projectId: releaseId, key: final.key, fileName }), { status: 404 });

  const release = await copyPartnerProjectMasterForRelease({ projectId, key: final.key, releaseId, fileName });
  assert.equal(release.key, copies[1]);
  assert.match(release.key, new RegExp(`^release-masters/${releaseId}/${releaseId}-[a-f0-9-]+\\.flac$`, "u"));

  media.fill(0);
  await assert.rejects(finalizePartnerProjectUpload(pending), { status: 415 });
  assert.equal(copies.length, 2);
});
