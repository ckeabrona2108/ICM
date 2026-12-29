import assert from "node:assert/strict";
import test from "node:test";

import { buildVideoShotPublicUrl, isVideoShotLinkValid } from "@/lib/video-shot-link";
import { buildVideoShotLetter } from "@/lib/video-shot-shared";

test("the letter follows the owner's wording", () => {
  const letter = buildVideoShotLetter({
    trackTitle: "После конца",
    artist: "LORO22",
    upc: "5064133727673",
    isrc: "QT9WL2692141",
    publicUrl: "https://example.test/v/t1/abc"
  });
  assert.equal(
    letter,
    "Просьба добавить видеошот - https://example.test/v/t1/abc\nТрек После конца — LORO22\nUPC 5064133727673\nISRC QT9WL2692141"
  );
});

test("the link opens only its own track and file", () => {
  const url = buildVideoShotPublicUrl("t1", "uploads/u1/a.mp4", "secret");
  const signature = url?.split("/").pop() ?? "";
  assert.match(url ?? "", /\/v\/t1\/[\w-]{22}$/u);
  assert.equal(isVideoShotLinkValid({ trackId: "t1", file: "uploads/u1/a.mp4", signature }, "secret"), true);
  assert.equal(isVideoShotLinkValid({ trackId: "t1", file: "uploads/u1/b.mp4", signature }, "secret"), false);
  assert.equal(isVideoShotLinkValid({ trackId: "t2", file: "uploads/u1/a.mp4", signature }, "secret"), false);
  assert.equal(isVideoShotLinkValid({ trackId: "t1", file: "uploads/u1/a.mp4", signature: "" }, "secret"), false);
  assert.equal(buildVideoShotPublicUrl("t1", "f", ""), null);
  assert.equal(isVideoShotLinkValid({ trackId: "t1", file: "f", signature }, ""), false);
});
