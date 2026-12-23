import assert from "node:assert/strict";
import test from "node:test";

import {
  describeVideoShotRejection,
  isOwnVideoShotUpload,
  listOpenVideoShotRejections,
  readTrackVideoShotFile,
  readVideoShotReviews,
  resolveVideoShotStatus,
  withVideoShotDecision
} from "@/lib/video-shot-shared";

const NOW = new Date("2026-12-23T10:00:00Z");

test("a video shot with no decision, or a decision for another file, waits to be sent", () => {
  assert.equal(resolveVideoShotStatus("uploads/u1/a.mp4", undefined), "pending");
  const roles = withVideoShotDecision({}, { trackId: "t1", file: "uploads/u1/a.mp4", decision: "sent", adminId: "adm", now: NOW });
  const review = readVideoShotReviews(roles).t1;
  assert.equal(resolveVideoShotStatus("uploads/u1/a.mp4", review), "sent");
  // The artist uploaded a new file: the old decision does not apply to it.
  assert.equal(resolveVideoShotStatus("uploads/u1/b.mp4", review), "pending");
});

test("sent → published keeps the sending date; a step back to pending clears the decision", () => {
  const sent = withVideoShotDecision({ other: 1 }, { trackId: "t1", file: "f", decision: "sent", adminId: "adm", now: NOW });
  const published = withVideoShotDecision(sent, {
    trackId: "t1",
    file: "f",
    decision: "published",
    adminId: "adm",
    now: new Date("2026-12-25T10:00:00Z")
  });
  const review = readVideoShotReviews(published).t1;
  assert.equal(review.status, "published");
  assert.equal(review.sentAt, NOW.toISOString());
  assert.equal(review.publishedAt, "2026-12-25T10:00:00.000Z");
  assert.equal((published as Record<string, unknown>).other, 1);
  const reset = withVideoShotDecision(published, { trackId: "t1", file: "f", decision: "pending", adminId: "adm" });
  assert.deepEqual(readVideoShotReviews(reset), {});
});

test("a rejection keeps the reason and comment and reads as text for the artist", () => {
  const roles = withVideoShotDecision({}, {
    trackId: "t1",
    file: "f",
    decision: "rejected",
    adminId: "adm",
    reason: "sound",
    comment: "  Уберите музыку  ",
    now: NOW
  });
  const review = readVideoShotReviews(roles).t1;
  assert.equal(review.reason, "sound");
  assert.equal(review.comment, "Уберите музыку");
  assert.equal(describeVideoShotRejection(review), "В видео есть звук. Уберите музыку");
  assert.equal(describeVideoShotRejection({ reason: "other", comment: "Слишком тёмное" }), "Слишком тёмное");
});

test("the cabinet shows a rejection only until the file is replaced", () => {
  const roles = withVideoShotDecision({}, { trackId: "t2", file: "uploads/u1/old.mp4", decision: "rejected", adminId: "adm", reason: "format" });
  const tracks = [
    { id: "t1", index: 1, title: "Первый", video_shot: "uploads/u1/x.mp4" },
    { id: "t2", index: 2, title: "Второй", video_shot: "uploads/u1/old.mp4" }
  ];
  assert.deepEqual(listOpenVideoShotRejections(roles, tracks), [
    { trackId: "t2", trackNumber: 2, trackTitle: "Второй", message: "Неверный формат или ориентация" }
  ]);
  assert.deepEqual(listOpenVideoShotRejections(roles, [{ ...tracks[1], video_shot: "uploads/u1/new.mp4" }]), []);
});

test("a video shot that is the video clip itself is not a separate video shot", () => {
  assert.equal(readTrackVideoShotFile({ video_shot: "uploads/u1/v.mp4", video: "uploads/u1/v.mp4" }), null);
  assert.equal(readTrackVideoShotFile({ video_shot: " uploads/u1/s.mp4 ", video: "uploads/u1/v.mp4" }), "uploads/u1/s.mp4");
  assert.equal(readTrackVideoShotFile({ video_shot: null }), null);
});

test("only the artist's own uploaded MP4 / MOV can replace a video shot", () => {
  assert.equal(isOwnVideoShotUpload("uploads/u1/1700-shot.mp4", "u1"), true);
  assert.equal(isOwnVideoShotUpload("uploads/u1/1700-shot.MOV", "u1"), true);
  assert.equal(isOwnVideoShotUpload("uploads/u2/1700-shot.mp4", "u1"), false);
  assert.equal(isOwnVideoShotUpload("uploads/u1/../u2/shot.mp4", "u1"), false);
  assert.equal(isOwnVideoShotUpload("uploads/u1/shot.wav", "u1"), false);
});

function fakeDb(release: Record<string, unknown>) {
  const updates: Array<{ model: string; data: Record<string, unknown> }> = [];
  const notifications: unknown[] = [];
  const db = {
    release: {
      findUnique: async (args: { select: { track: { where: { id: string } } } }) => ({
        ...release,
        track: (release.track as Array<{ id: string }>).filter((track) => track.id === args.select.track.where.id)
      }),
      findFirst: async () => release,
      update: (args: { data: Record<string, unknown> }) => {
        updates.push({ model: "release", data: args.data });
        release.roles = args.data.roles;
        return Promise.resolve({});
      }
    },
    track: {
      update: (args: { data: Record<string, unknown> }) => {
        updates.push({ model: "track", data: args.data });
        return Promise.resolve({});
      }
    },
    ai_user_notifications: {
      upsert: async (args: unknown) => {
        notifications.push(args);
        return {};
      }
    },
    $transaction: async (ops: Array<Promise<unknown>>) => Promise.all(ops)
  };
  return { db, updates, notifications };
}

test("rejecting tells the artist; acting on a file that was replaced meanwhile is refused", async () => {
  const { decideVideoShot } = await import("@/lib/video-shot-review");
  const release = {
    id: "r1",
    title: "Альбом",
    userId: "u1",
    roles: {},
    track: [{ id: "t1", title: "Трек", video_shot: "uploads/u1/a.mp4", video: null }]
  };
  const { db, updates, notifications } = fakeDb(release);
  const stale = await decideVideoShot({
    prisma: db as never,
    adminId: "adm",
    releaseId: "r1",
    trackId: "t1",
    file: "uploads/u1/older.mp4",
    decision: "sent"
  });
  assert.deepEqual(stale, { ok: false, status: 409, error: "Артист уже заменил видеошот. Обновите страницу и посмотрите новый файл." });
  assert.equal(updates.length, 0);

  const noReason = await decideVideoShot({ prisma: db as never, adminId: "adm", releaseId: "r1", trackId: "t1", file: "uploads/u1/a.mp4", decision: "rejected" });
  assert.equal(noReason.ok, false);

  const result = await decideVideoShot({
    prisma: db as never,
    adminId: "adm",
    releaseId: "r1",
    trackId: "t1",
    file: "uploads/u1/a.mp4",
    decision: "rejected",
    reason: "sound"
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(readVideoShotReviews(release.roles).t1.status, "rejected");
  assert.equal(notifications.length, 1);
  const notice = (notifications[0] as { create: { user_id: string; kind: string; message: string } }).create;
  assert.equal(notice.user_id, "u1");
  assert.equal(notice.kind, "release_video_shot_rejected");
  assert.match(notice.message, /не подошёл: в видео есть звук/u);
});

test("the artist replaces a rejected video shot in the track and in the wizard form", async () => {
  const { replaceRejectedVideoShot } = await import("@/lib/video-shot-review");
  const roles = withVideoShotDecision(
    { submissionData: { tracks: [{ title: "Трек", videoShotFile: { storageKey: "uploads/u1/a.mp4" } }] } },
    { trackId: "t1", file: "uploads/u1/a.mp4", decision: "rejected", adminId: "adm", reason: "sound" }
  );
  const release = { id: "r1", roles, track: [{ id: "t1", index: 1, title: "Трек", video_shot: "uploads/u1/a.mp4", video: null }] };
  const { db, updates } = fakeDb(release);

  const foreign = await replaceRejectedVideoShot({
    prisma: db as never,
    userId: "u1",
    releaseId: "r1",
    trackId: "t1",
    file: { storageKey: "uploads/u2/b.mp4" }
  });
  assert.equal(foreign.ok, false);

  const result = await replaceRejectedVideoShot({
    prisma: db as never,
    userId: "u1",
    releaseId: "r1",
    trackId: "t1",
    file: { storageKey: "uploads/u1/b.mp4", fileName: "b.mp4", contentType: "video/mp4" }
  });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(updates.find((update) => update.model === "track")?.data, { video_shot: "uploads/u1/b.mp4" });
  const nextRoles = updates.find((update) => update.model === "release")?.data.roles as {
    submissionData: { tracks: Array<{ videoShotFile: { storageKey: string } }> };
  };
  assert.equal(nextRoles.submissionData.tracks[0].videoShotFile.storageKey, "uploads/u1/b.mp4");
  // The new file is not rejected: it waits for the admins again.
  assert.equal(resolveVideoShotStatus("uploads/u1/b.mp4", readVideoShotReviews(nextRoles).t1), "pending");
});

test("a video shot that is not rejected cannot be swapped from the cabinet", async () => {
  const { replaceRejectedVideoShot } = await import("@/lib/video-shot-review");
  const release = { id: "r1", roles: {}, track: [{ id: "t1", index: 1, title: "Трек", video_shot: "uploads/u1/a.mp4", video: null }] };
  const { db } = fakeDb(release);
  const result = await replaceRejectedVideoShot({
    prisma: db as never,
    userId: "u1",
    releaseId: "r1",
    trackId: "t1",
    file: { storageKey: "uploads/u1/b.mp4" }
  });
  assert.equal(result.ok, false);
});
