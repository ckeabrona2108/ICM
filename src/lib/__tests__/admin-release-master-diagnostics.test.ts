import assert from "node:assert/strict";
import test from "node:test";

import { HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";

test("admin diagnostics probe project masters only in private storage and do not suggest legacy repairs", async (t) => {
  const env = {
    S3_ENDPOINT: "http://127.0.0.1:59999",
    S3_ACCESS_KEY_ID: "test-access",
    S3_SECRET_ACCESS_KEY: "test-signing-key",
    S3_BUCKET: "legacy-test-bucket",
    PARTNER_PROJECT_STORAGE_BUCKET: "project-test-private"
  };
  const old = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [name, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  const releaseId = "11111111-1111-4111-8111-111111111111";
  const userId = "22222222-2222-4222-8222-222222222222";
  const masterId = "33333333-3333-4333-8333-333333333333";
  const storageKey = `release-masters/${releaseId}/${releaseId}-${masterId}.wav`;
  const fileName = "Master.wav";
  const trackId = "track-1";
  const release = {
    id: releaseId,
    userId,
    status: "moderating",
    roles: {
      partnerProjectMaster: { storageKey, fileName },
      submissionData: { tracks: [{ id: trackId, fileName, audioFile: { storageKey } }] }
    },
    track: []
  };
  const testGlobal = globalThis as typeof globalThis & { prisma?: unknown };
  const savedPrisma = testGlobal.prisma;
  testGlobal.prisma = { release: { findUnique: async () => release } };
  t.after(() => { testGlobal.prisma = savedPrisma; });
  const { getAdminReleaseMediaDiagnosticsById } = await import("@/lib/admin-release-details");
  let headStatus = 200;
  const calls: unknown[] = [];
  t.mock.method(S3Client.prototype, "send", async (command: unknown) => {
    calls.push(command);
    if (headStatus !== 200) throw { $metadata: { httpStatusCode: headStatus } };
    return { ContentLength: 100, ETag: '"master"', ContentType: "audio/wav" };
  });
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected public storage request");
  });

  for (const [httpStatus, status] of [[200, "ok"], [404, "missing_file"], [403, "access_denied"]] as const) {
    headStatus = httpStatus;
    const diagnostics = await getAdminReleaseMediaDiagnosticsById(releaseId);
    const audio = diagnostics?.track_audio_diagnoses[trackId];
    assert.equal(audio?.status, status);
    assert.equal(audio?.storage_key, storageKey);
    assert.equal(audio?.suggested_storage_key, null);
    assert.equal(audio?.suggested_source, null);
    assert.equal(diagnostics?.media_health.broken_audio_tracks, status === "ok" ? 0 : 1);
  }

  assert.equal(fetchMock.mock.callCount(), 0);
  assert.equal(calls.length, 3);
  for (const command of calls) {
    assert(command instanceof HeadObjectCommand);
    assert.equal(command.input.Bucket, env.PARTNER_PROJECT_STORAGE_BUCKET);
    assert.equal(command.input.Key, storageKey);
  }
});
