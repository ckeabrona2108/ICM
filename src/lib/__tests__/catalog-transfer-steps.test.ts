import assert from "node:assert/strict";
import test from "node:test";

import { transferProgress, type TransferStepInput } from "../catalog-transfer-steps";
import { TRANSFER_IMPRINT } from "../catalog-transfer-shared";

const release = (extra: Partial<TransferStepInput["releases"][number]> = {}) => ({ imprint: TRANSFER_IMPRINT, ...extra });
const request = (extra: Partial<TransferStepInput> = {}): TransferStepInput => ({
  status: "review",
  releases: [release(), release()],
  withoutAudio: 0,
  contract: { number: "1/1" },
  verificationId: "v",
  foreign: { upcs: [], isrcs: [] },
  claimedByOthers: [],
  ...extra
});
const skipped = { at: "2026-12-28", reason: "нет прав" };

test("a new request waits for the admin's check", () => {
  const progress = transferProgress(request());
  assert.deepEqual([progress.step, progress.turn, progress.doubts], ["check", "admin", 0]);
});

test("each doubtful line of the check is counted once", () => {
  const progress = transferProgress(
    request({ contract: undefined, foreign: { upcs: [1], isrcs: [1, 2] }, claimedByOthers: [1], releases: [release({ imprint: "Чужой" }), release({ imprint: "Чужой" })] })
  );
  assert.equal(progress.doubts, 4);
  assert.match(progress.action, /вопросы/u);
});

test("a foreign imprint of a skipped release is no doubt", () => {
  assert.equal(transferProgress(request({ releases: [release(), release({ imprint: "Чужой", skipped })] })).doubts, 0);
});

test("sent waits for Zvonko until every moving release is here", () => {
  const progress = transferProgress(request({ status: "transferring", releases: [release({ boundReleaseId: "a" }), release(), release({ skipped })] }));
  assert.deepEqual([progress.step, progress.turn, progress.arrived, progress.moving], ["arrive", "zvonko", 1, 2]);
});

test("audio comes after the releases, the stores after the audio", () => {
  const releases = [release({ boundReleaseId: "a" }), release({ skipped })];
  assert.equal(transferProgress(request({ status: "transferring", releases, withoutAudio: 1 })).step, "audio");
  assert.equal(transferProgress(request({ status: "transferring", releases })).step, "finish");
});

test("nothing left to move is not a finished transfer", () => {
  const progress = transferProgress(request({ status: "sent", releases: [release({ skipped })] }));
  assert.deepEqual([progress.step, progress.turn], ["arrive", "admin"]);
});

test("returned waits for the artist, closed ones for nobody", () => {
  assert.equal(transferProgress(request({ status: "changes" })).turn, "artist");
  assert.equal(transferProgress(request({ status: "done", releases: [release({ boundReleaseId: "a" })] })).turn, "closed");
  assert.equal(transferProgress(request({ status: "rejected" })).turn, "closed");
});
