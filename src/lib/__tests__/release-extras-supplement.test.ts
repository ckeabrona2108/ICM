import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateExtrasSupplement,
  countReleaseExtras,
  describePendingExtrasSupplement,
  planExtrasSupplement,
  readPaidExtras,
  readPendingExtrasSupplement,
  resolveReleaseAmountDue,
  withExtrasSupplement,
  withExtrasSupplementPaid,
  withExtrasSupplementWaived,
  withPaidExtras,
  withoutExtrasSupplement
} from "@/lib/release-extras-supplement";

const bare = { text: null, text_sync: null, video: null, video_shot: null };
const withLyrics = { ...bare, text: "куплет" };
const withAll = { text: "куплет", text_sync: "s3://k.ttml", video: "s3://v.mp4", video_shot: "s3://v.mp4" };

test("countReleaseExtras counts tracks per extra, one video per track", () => {
  assert.deepEqual(countReleaseExtras([bare, withLyrics, withAll]), { lyrics: 2, karaoke: 1, video: 1, videoShot: 0 });
});

test("lyrics, karaoke and video added to an approved release are charged, base fee is not", () => {
  const price = calculateExtrasSupplement([withAll, withAll], countReleaseExtras([bare, bare]));
  assert.equal(price.lines.some((line) => line.kind === "base"), false);
  assert.equal(price.totalRub, 2 * 75 + 2 * 75 + 2 * 150);
});

test("extras that were already paid, removed or moved between tracks cost nothing", () => {
  assert.equal(calculateExtrasSupplement([withAll], countReleaseExtras([withAll])).totalRub, 0);
  assert.equal(calculateExtrasSupplement([bare], countReleaseExtras([withAll])).totalRub, 0);
  assert.equal(calculateExtrasSupplement([bare, withLyrics], countReleaseExtras([withLyrics, bare])).totalRub, 0);
});

test("planExtrasSupplement: subscribers have extras included", () => {
  assert.equal(planExtrasSupplement({ paidTracks: [bare], nextTracks: [withAll], extrasIncluded: true }), null);
  const plan = planExtrasSupplement({ paidTracks: [bare], nextTracks: [withLyrics], extrasIncluded: false });
  assert.equal(plan?.price.totalRub, 75);
});

test("a pending supplement keeps its baseline when the artist edits again", () => {
  const roles = withExtrasSupplement({}, { paid: { lyrics: 0, karaoke: 0, video: 0, videoShot: 0 }, amountRub: 75 });
  const pending = readPendingExtrasSupplement(roles);
  // The unpaid lyrics are already in the stored tracks; they must still be charged.
  const plan = planExtrasSupplement({ paidTracks: [withLyrics], nextTracks: [withLyrics], pending, extrasIncluded: false });
  assert.equal(plan?.price.totalRub, 75);
});

test("resolveReleaseAmountDue charges the supplement only, and the full price without one", () => {
  const roles = withExtrasSupplement({ submissionData: {} }, { paid: countReleaseExtras([bare]), amountRub: 150, sourceReleaseId: "r1" });
  assert.deepEqual(resolveReleaseAmountDue(roles, [{ ...bare, video: "v" }]), {
    supplement: true,
    price: { lines: [{ kind: "video", label: "Клип", unitRub: 150, count: 1, amountRub: 150 }], totalRub: 150 }
  });
  const full = resolveReleaseAmountDue({}, [withLyrics]);
  assert.equal(full.supplement, false);
  assert.equal(full.price.totalRub, 449 + 75);
});

test("a paid supplement no longer prices the release; labels follow", () => {
  const roles = withExtrasSupplement({}, { paid: countReleaseExtras([bare]), amountRub: 75 });
  assert.equal(describePendingExtrasSupplement(roles, false), "Ждёт доплату за дополнения: 75 ₽");
  assert.equal(describePendingExtrasSupplement(roles, true), null);
  const paid = withExtrasSupplementPaid(roles, { orderId: "o1" });
  assert.equal(readPendingExtrasSupplement(paid), null);
  assert.equal(resolveReleaseAmountDue(paid, [withLyrics]).supplement, false);
  assert.equal("extrasSupplement" in withoutExtrasSupplement(roles), false);
});

test("extras recorded as paid stay paid after a moderator removed them", () => {
  // Paid with lyrics and karaoke, accepted without them: the approved tracks are bare.
  const roles = withPaidExtras({}, countReleaseExtras([withAll]));
  const withLyricsAndKaraoke = { ...bare, text: "куплет", text_sync: "s3://k.ttml" };
  assert.equal(
    planExtrasSupplement({
      paidTracks: [bare],
      nextTracks: [withLyricsAndKaraoke],
      paidExtras: readPaidExtras(roles),
      extrasIncluded: false
    }),
    null
  );
  // Without the record the artist would be charged 75 + 75.
  const plan = planExtrasSupplement({ paidTracks: [bare], nextTracks: [withLyricsAndKaraoke], extrasIncluded: false });
  assert.equal(plan?.price.totalRub, 150);
});

test("withPaidExtras never lowers what was paid", () => {
  const roles = withPaidExtras(withPaidExtras({}, { lyrics: 2, karaoke: 1, video: 0, videoShot: 0 }), { lyrics: 0, karaoke: 0, video: 1, videoShot: 0 });
  assert.deepEqual(readPaidExtras(roles), { lyrics: 2, karaoke: 1, video: 1, videoShot: 0 });
  assert.equal(readPaidExtras({}), null);
});

test("admin waiver closes the pending supplement and records the extras as paid", () => {
  const roles = withExtrasSupplement({}, { paid: { lyrics: 0, karaoke: 0, video: 0, videoShot: 0 }, amountRub: 150 });
  const waived = withExtrasSupplementWaived(roles, { adminId: "a1", covered: { lyrics: 1, karaoke: 1, video: 0, videoShot: 0 } });
  assert.equal(readPendingExtrasSupplement(waived), null);
  assert.deepEqual(readPaidExtras(waived), { lyrics: 1, karaoke: 1, video: 0, videoShot: 0 });
  assert.equal(withExtrasSupplementWaived({}, { adminId: "a1", covered: { lyrics: 1, karaoke: 0, video: 0, videoShot: 0 } }).paidExtras, undefined);
});

test("a video shot of its own is charged on top of the clip; the old shared file is one clip", () => {
  const legacy = [{ video: "video/clip.mp4", video_shot: "video/clip.mp4" }];
  assert.deepEqual(countReleaseExtras(legacy), { lyrics: 0, karaoke: 0, video: 1, videoShot: 0 });

  const withShot = [{ video: "video/clip.mp4", video_shot: "video/shot.mp4" }];
  const plan = planExtrasSupplement({ paidTracks: legacy, nextTracks: withShot, extrasIncluded: false });
  assert.equal(plan?.price.totalRub, 150);
  assert.equal(plan?.price.lines[0]?.kind, "videoShot");

  assert.equal(planExtrasSupplement({ paidTracks: legacy, nextTracks: withShot, extrasIncluded: true }), null);
  assert.equal(planExtrasSupplement({ paidTracks: withShot, nextTracks: withShot, extrasIncluded: false }), null);
});

test("the amount due for an added video shot is 150 ₽ and the payment records it as paid", () => {
  const tracks = [{ video: null, video_shot: "video/shot.mp4" }];
  const roles = withExtrasSupplement({}, { paid: { lyrics: 0, karaoke: 0, video: 0, videoShot: 0 }, amountRub: 150 });
  const due = resolveReleaseAmountDue(roles, tracks);
  assert.equal(due.supplement, true);
  assert.equal(due.price.totalRub, 150);
  assert.deepEqual(readPaidExtras(withPaidExtras(roles, countReleaseExtras(tracks))), { lyrics: 0, karaoke: 0, video: 0, videoShot: 1 });
});
