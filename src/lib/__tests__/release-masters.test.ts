import assert from "node:assert/strict";
import { test } from "node:test";

import { connectMasterExtension } from "@/lib/partner-project-storage";
import { draftMaster } from "@/lib/release-masters";

const id = "3f2b8c1e-9a4d-4e6f-8b21-0c7d5e9f1a23";

test("draft master is found only under release-masters/<uuid>/", () => {
  assert.deepEqual(draftMaster({ partnerProjectMaster: { storageKey: `release-masters/${id}/${id}-x.wav`, fileName: "a.wav" } }), {
    releaseId: id, key: `release-masters/${id}/${id}-x.wav`
  });
  assert.equal(draftMaster({ partnerProjectMaster: { storageKey: `partner-projects/${id}/a.wav` } }), null);
  assert.equal(draftMaster({ partnerProjectMaster: { storageKey: "release-masters/../etc/a.wav" } }), null);
  assert.equal(draftMaster({}), null);
  assert.equal(draftMaster(null), null);
  assert.equal(draftMaster([]), null);
});

test("only WAV and FLAC chat masters are kept", () => {
  assert.equal(connectMasterExtension("Master FINAL.WAV"), "wav");
  assert.equal(connectMasterExtension("mix.v2.flac"), "flac");
  assert.equal(connectMasterExtension("mix.mp3"), null);
  assert.equal(connectMasterExtension("wav"), null);
  assert.equal(connectMasterExtension("song.wav.zip"), null);
});
