import { IMPRINT_DENIED, readPublishedReleaseLabel, resolveReleaseImprint } from "@/lib/release-imprint";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import type { ReleaseDraftSaveRequest, ReleaseDraftSaveResponse } from "@/lib/api/contracts";
import { refuseOtherAccount } from "@/lib/account-guard";
import { getReleaseSession } from "@/lib/release-actor";
import { withDraftLastChangedAt } from "@/lib/draft-retention";
import { prisma } from "@/lib/prisma";
import { withReleaseTimelineStamp } from "@/lib/release-timeline";
import { normalizeReleaseCoverUrl, resolveReleasePreviewForPersistence } from "@/lib/release-cover";
import {
  getReleaseSidebarCountsForUser,
  getReleaseLifecycleStatus,
  withReleaseLifecycleState
} from "@/lib/release-counts";
import { canEditRelease } from "@/lib/release-policy";
import { isReleaseClaimedByModerator } from "@/lib/release-moderation-claim";
import { readReleaseTypeFromSubmissionData } from "@/lib/release-submit-tracks";
import { findOpenReleaseCopy, withReleaseCopySource, type OpenReleaseCopy } from "@/lib/release-resubmission";

export const dynamic = "force-dynamic";

function parseDate(value: unknown, fallback: Date): Date {
  if (typeof value !== "string") return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return date;
}

function readTitle(data: Record<string, unknown>): string {
  const value = typeof data.title === "string" ? data.title.trim() : "";
  return value || "Новый релиз";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readCoverUploadUrl(data: Record<string, unknown>): string | null {
  const coverUpload = asRecord(data.coverUpload);
  return normalizeReleaseCoverUrl(coverUpload, null);
}

function readGenre(data: Record<string, unknown>): string {
  const value = typeof data.genre === "string" ? data.genre.trim() : "";
  return value || "Не указан";
}

function readLanguage(data: Record<string, unknown>): string {
  const value = typeof data.language === "string" ? data.language.trim() : "";
  return value || "Russian";
}

function readPerformer(data: Record<string, unknown>): string | null {
  const explicit = typeof data.artist === "string" ? data.artist.trim() : "";
  if (explicit) return explicit;

  const persons = Array.isArray(data.persons) ? data.persons : [];
  const performerNames = persons
    .map((item) => asRecord(item))
    .filter(Boolean)
    .filter((item) => {
      const role = typeof item?.role === "string" ? item.role.trim().toLowerCase() : "";
      return role === "исполнитель";
    })
    .map((item) => (typeof item?.name === "string" ? item.name.trim() : ""))
    .filter(Boolean);

  return performerNames.join(", ") || null;
}

function mergeSubmissionData(roles: unknown, submissionData: Record<string, unknown>): Record<string, unknown> {
  const root =
    roles && typeof roles === "object" && !Array.isArray(roles)
      ? (roles as Record<string, unknown>)
      : {};
  return {
    ...root,
    submissionData
  };
}

function withDraftPersistenceState(
  roles: unknown,
  submissionData: Record<string, unknown>,
  now: Date
): Prisma.InputJsonValue {
  return withDraftLastChangedAt(mergeSubmissionData(roles, submissionData), now);
}

function readSubmissionDataCover(data: Record<string, unknown>): string | null {
  return readCoverUploadUrl(data) ?? normalizeReleaseCoverUrl(data.cover, null);
}

/** The approved release of this user that a new draft copies, or null when the link is not valid. */
async function resolveCopySourceId(userId: string, copyOfReleaseId: unknown): Promise<string | null> {
  const sourceId = typeof copyOfReleaseId === "string" ? copyOfReleaseId.trim() : "";
  if (!sourceId) return null;
  const source = await prisma.release.findFirst({
    where: { id: sourceId, userId },
    select: { id: true, status: true, roles: true }
  });
  if (!source) return null;
  const lifecycle = getReleaseLifecycleStatus(source.status, source.roles) ?? "draft";
  return canEditRelease({ status: lifecycle }).createsModerationCopy ? source.id : null;
}

/** Why "Редактировать" cannot start a copy now: the changes already started are on review or returned. */
function describeOpenCopyConflict(copy: OpenReleaseCopy | null): string | null {
  if (!copy || copy.stale) return copy?.kind === "moderation" ? MODERATION_COPY_MESSAGE : null;
  if (copy.kind === "moderation") return MODERATION_COPY_MESSAGE;
  if (copy.kind === "changes_required") {
    return "Изменения этого релиза вернули на доработку: откройте их в разделе «Требуют изменений» и отправьте снова.";
  }
  return null;
}

const MODERATION_COPY_MESSAGE =
  "Изменения этого релиза уже на проверке. Дождитесь решения модератора, затем отправьте новые правки.";

async function draftsCount(userId: string) {
  const counts = await getReleaseSidebarCountsForUser({
    userId,
    prisma
  });
  return counts.draft;
}

export async function POST(request: Request) {
  const session = await getReleaseSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const otherAccount = refuseOtherAccount(request, session.user.id);
  if (otherAccount) return otherAccount;

  let payload: ReleaseDraftSaveRequest;
  try {
    payload = (await request.json()) as ReleaseDraftSaveRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!payload?.data || typeof payload.data !== "object") {
    return NextResponse.json({ error: "Draft payload is required" }, { status: 400 });
  }

  const data = payload.data as Record<string, unknown>;
  const now = new Date();
  const releaseDate = parseDate(data.releaseDate, now);
  const startDate = parseDate(data.startDate, releaseDate);
  const preorderDate = parseDate(data.preorderDate, releaseDate);

  // An edited copy of an approved release remembers its original: moderation shows it as a
  // resubmission and approval merges it back instead of publishing a second release.
  const copySourceId = await resolveCopySourceId(session.user.id, payload.copyOfReleaseId);
  // One round of changes per approved release: an unsent copy (or one too old to send) is
  // reused instead of adding another copy each time "Редактировать" is opened.
  const openCopy = copySourceId
    ? await findOpenReleaseCopy(prisma, { userId: session.user.id, sourceReleaseId: copySourceId })
    : null;
  const openCopyConflict = describeOpenCopyConflict(openCopy);
  if (openCopyConflict) return NextResponse.json({ error: openCopyConflict }, { status: 409 });
  const newReleaseId = openCopy?.id ?? randomUUID();
  const initialRoles = withReleaseTimelineStamp({}, "createdAt", now) as Record<string, unknown>;
  const preview = await resolveReleasePreviewForPersistence({
    id: newReleaseId,
    preview: normalizeReleaseCoverUrl(data.cover, null),
    submissionData: payload.data,
    coverUpload: data.coverUpload,
    cover: data.cover,
    roles: { submissionData: payload.data },
    userId: session.user.id,
    title: readTitle(data)
  });
  const submissionDataCover = readSubmissionDataCover(data);
  console.log("[release-cover-save]", {
    releaseId: newReleaseId,
    preview,
    submissionDataCover
  });

  const saved = await prisma.$transaction(async (tx) => {
    const publishedLabel = copySourceId
      ? await readPublishedReleaseLabel(tx, session.user.id, { copyOfReleaseId: copySourceId })
      : null;
    const labelName = await resolveReleaseImprint(session.user.id, data, tx, publishedLabel);
    if (!labelName) return { denied: true };
    data.label = labelName;
    const columns = {
      preview,
      title: readTitle(data),
      date: releaseDate,
      language: readLanguage(data),
      subtitle: typeof data.subtitle === "string" ? data.subtitle : null,
      performer: readPerformer(data),
      feat: typeof data.feat === "string" ? data.feat : null,
      remixer: typeof data.remixer === "string" ? data.remixer : null,
      genre: readGenre(data),
      labelName,
      startDate,
      preorderDate,
      type: readReleaseTypeFromSubmissionData(data),
      earlyStartInRussia: data.earlyRussiaStart === true,
      realTimeDelivery: data.realTimeDelivery === true,
      yandexSoonNewRelease: parseDate(data.yandexPreReleaseDate, releaseDate),
      confirmed: false,
      status: "moderating" as const,
      roles: withReleaseLifecycleState(
        withDraftPersistenceState(
          copySourceId ? withReleaseCopySource(initialRoles, copySourceId) : initialRoles,
          payload.data as Record<string, unknown>,
          now
        ),
        "draft"
      ) as Prisma.InputJsonValue
    };
    if (!copySourceId) {
      return tx.release.create({ data: { id: newReleaseId, userId: session.user.id, ...columns }, select: { id: true } });
    }
    // Two tabs (or a double click) opening "Редактировать" at once still end with one copy.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`release-copy:${session.user.id}:${copySourceId}`}, 0))`;
    const current = await findOpenReleaseCopy(tx, { userId: session.user.id, sourceReleaseId: copySourceId });
    const conflict = describeOpenCopyConflict(current);
    if (conflict) return { conflict };
    if (current) {
      // Starts over from the current original: the old unsent draft (or stale copy) is replaced.
      await tx.track.deleteMany({ where: { releaseId: current.id } });
      return tx.release.update({ where: { id: current.id }, data: { ...columns, rejectReason: null, moderatorComment: null }, select: { id: true } });
    }
    return tx.release.create({ data: { id: newReleaseId, userId: session.user.id, ...columns }, select: { id: true } });
  });
  if ("denied" in saved) return NextResponse.json({ error: IMPRINT_DENIED }, { status: 403 });
  if ("conflict" in saved) return NextResponse.json({ error: saved.conflict }, { status: 409 });
  const created = saved;

  const response: ReleaseDraftSaveResponse = {
    ok: true,
    releaseId: created.id,
    draftsCount: await draftsCount(session.user.id),
    message: "Черновик сохранён."
  };
  return NextResponse.json(response, { status: 200 });
}

export async function PATCH(request: Request) {
  const session = await getReleaseSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const otherAccount = refuseOtherAccount(request, session.user.id);
  if (otherAccount) return otherAccount;

  let payload: ReleaseDraftSaveRequest;
  try {
    payload = (await request.json()) as ReleaseDraftSaveRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!payload?.releaseId?.trim()) {
    return NextResponse.json({ error: "releaseId is required" }, { status: 400 });
  }
  if (!payload?.data || typeof payload.data !== "object") {
    return NextResponse.json({ error: "Draft payload is required" }, { status: 400 });
  }

  const existing = await prisma.release.findFirst({
    where: { id: payload.releaseId, userId: session.user.id },
    select: {
      id: true,
      date: true,
      startDate: true,
      preorderDate: true,
      confirmed: true,
      status: true,
      roles: true
    }
  });
  if (!existing) {
    return NextResponse.json({ error: "Черновик не найден" }, { status: 404 });
  }

  const lifecycle = getReleaseLifecycleStatus(existing.status, existing.roles) ?? "draft";
  const editPermission = canEditRelease({
    status: lifecycle,
    moderationStarted: existing.status === "moderating",
    claimedByModerator: isReleaseClaimedByModerator(existing.status, existing.roles),
    awaitingPayment: !existing.confirmed
  });
  if (!editPermission.allowed) {
    return NextResponse.json({ error: editPermission.message }, { status: 409 });
  }
  // An approved release is changed only through its edited copy and moderation, never in place.
  if (editPermission.createsModerationCopy) {
    return NextResponse.json(
      { error: "Принятый релиз меняется через «Редактировать»: изменения уходят на проверку отдельной заявкой." },
      { status: 409 }
    );
  }

  const data = payload.data as Record<string, unknown>;
  const now = new Date();
  const releaseDate = parseDate(data.releaseDate, existing.date);
  const startDate = parseDate(data.startDate, existing.startDate);
  const preorderDate = parseDate(data.preorderDate, existing.preorderDate);

  const preview = await resolveReleasePreviewForPersistence({
    id: payload.releaseId,
    preview: normalizeReleaseCoverUrl(data.cover, null),
    submissionData: payload.data,
    coverUpload: data.coverUpload,
    cover: data.cover,
    roles: mergeSubmissionData(existing.roles, payload.data as Record<string, unknown>),
    userId: session.user.id,
    title: readTitle(data)
  });
  const submissionDataCover = readSubmissionDataCover(data);
  console.log("[release-cover-save]", {
    releaseId: payload.releaseId,
    preview,
    submissionDataCover
  });

  // An autosave that read the release before it was sent to moderation must not write the
  // draft state back over it: the row is locked (the submit route locks it too) and re-checked.
  const conflict = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "icecream"."release" WHERE id::text = ${payload.releaseId} AND "userId"::text = ${session.user.id} FOR UPDATE`;
    const current = await tx.release.findFirst({
      where: { id: payload.releaseId, userId: session.user.id },
      select: { confirmed: true, status: true, roles: true }
    });
    if (!current) return { status: 404, error: "Черновик не найден" };
    const currentLifecycle = getReleaseLifecycleStatus(current.status, current.roles) ?? "draft";
    if (current.status !== existing.status || currentLifecycle !== lifecycle) {
      return { status: 409, error: "Релиз уже изменился (например, отправлен на модерацию). Обновите страницу." };
    }
    const publishedLabel = await readPublishedReleaseLabel(tx, session.user.id, { roles: current.roles });
    const labelName = await resolveReleaseImprint(session.user.id, data, tx, publishedLabel);
    if (!labelName) return { status: 403, error: IMPRINT_DENIED };
    data.label = labelName;
    await tx.release.update({
      where: { id: payload.releaseId },
      data: {
        preview,
        title: readTitle(data),
        date: releaseDate,
        language: readLanguage(data),
        subtitle: typeof data.subtitle === "string" ? data.subtitle : null,
        performer: readPerformer(data),
        feat: typeof data.feat === "string" ? data.feat : null,
        remixer: typeof data.remixer === "string" ? data.remixer : null,
        genre: readGenre(data),
        labelName,
        startDate,
        preorderDate,
        type: readReleaseTypeFromSubmissionData(data),
        earlyStartInRussia: data.earlyRussiaStart === true,
        realTimeDelivery: data.realTimeDelivery === true,
        yandexSoonNewRelease: parseDate(data.yandexPreReleaseDate, releaseDate),
        confirmed: current.confirmed,
        status: current.status,
        roles: withReleaseLifecycleState(
          withDraftPersistenceState(current.roles, payload.data as Record<string, unknown>, now),
          currentLifecycle
        ) as Prisma.InputJsonValue
      }
    });
    return null;
  });
  if (conflict) {
    return NextResponse.json({ error: conflict.error }, { status: conflict.status });
  }

  const response: ReleaseDraftSaveResponse = {
    ok: true,
    releaseId: payload.releaseId,
    draftsCount: await draftsCount(session.user.id),
    message: "Черновик обновлён."
  };
  return NextResponse.json(response, { status: 200 });
}
