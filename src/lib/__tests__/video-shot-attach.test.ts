import assert from "node:assert/strict";
import test from "node:test";

import {
  buildVideoShotTelegramText,
  directVideoShotToKeep,
  readVideoShotUpload,
  videoShotPriceRub,
  withSubmissionVideoShot
} from "@/lib/video-shot-attach";

const track = (id: string, video_shot: string | null = null) => ({ id, text: null, karaoke: null, text_sync: null, ringtone: null, video: null, video_shot });

test("a video shot costs 150 ₽ without PRO, nothing with it or when it was paid before", () => {
  const base = { tracks: [track("a"), track("b", "uploads/u/old.mp4")], trackId: "a", roles: {} };
  assert.equal(videoShotPriceRub({ ...base, extrasIncluded: false }), 150);
  assert.equal(videoShotPriceRub({ ...base, extrasIncluded: true }), 0);
  const paid = { paidExtras: { lyrics: 0, karaoke: 0, video: 0, videoShot: 2 } };
  assert.equal(videoShotPriceRub({ ...base, roles: paid, extrasIncluded: false }), 0);
});

test("the shot is written into the form of its own track only", () => {
  const roles = { submissionData: { title: "x", tracks: [{ title: "1" }, { title: "2" }] } };
  const next = withSubmissionVideoShot(roles, 1, { storageKey: "uploads/u/a.mp4" }) as typeof roles;
  assert.deepEqual(next.submissionData.tracks[0], { title: "1" });
  assert.equal((next.submissionData.tracks[1] as { videoShotFile?: { fileName: string } }).videoShotFile?.fileName, "a.mp4");
  assert.equal(withSubmissionVideoShot({}, 0, { storageKey: "k" }).submissionData, undefined);
});

test("an edit started before the shot was added keeps it; a later one may take it off", () => {
  const sourceRoles = { videoShotsAdded: { t1: { file: { storageKey: "uploads/u/a.mp4" }, addedAt: "2026-12-20T10:00:00.000Z" } } };
  const params = { sourceRoles, sourceTrack: { id: "t1", video_shot: "uploads/u/a.mp4", video: null }, copyVideoShot: null };
  assert.equal(directVideoShotToKeep({ ...params, copyCreatedAt: new Date("2026-12-19T10:00:00Z") })?.storageKey, "uploads/u/a.mp4");
  assert.equal(directVideoShotToKeep({ ...params, copyCreatedAt: new Date("2026-12-21T10:00:00Z") }), null);
  assert.equal(directVideoShotToKeep({ ...params, copyVideoShot: "uploads/u/own.mp4", copyCreatedAt: null }), null);
  // Added through an ordinary edit: the usual merge rules apply.
  assert.equal(directVideoShotToKeep({ ...params, sourceRoles: {}, copyCreatedAt: null }), null);
});

test("an upload without a storage key is refused; the admin message names the track and links the section", () => {
  assert.equal(readVideoShotUpload({ url: "https://x" }), null);
  const text = buildVideoShotTelegramText({ trackTitle: "Роза", releaseTitle: "Роза", artistName: "LORO22" });
  assert.match(text, /^Новый видеошот\nРоза — LORO22\n.*\/admin\/video-shots$/u);
});
