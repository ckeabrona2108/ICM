import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";

import { withDraftLastChangedAt } from "@/lib/draft-retention";
import {
  copyPartnerProjectMasterForRelease,
  PartnerProjectStorageError,
  removePartnerReleaseMaster
} from "@/lib/partner-project-storage";
import { ShowcaseError } from "@/lib/partner-showcase";
import { sendPartnerNotification } from "@/lib/partner-notifications";
import { prisma } from "@/lib/prisma";
import { getReleaseLifecycleStatus, withReleaseLifecycleState } from "@/lib/release-counts";
import type { ReleaseSubmissionData } from "@/lib/release-policy";
import { withReleaseTimelineStamp } from "@/lib/release-timeline";

export const PARTNER_RELEASE_MASTER_PREFIX = "release-masters";
const MASTER_ROLE_KEY = "partnerProjectMaster";
const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const masterKeyPattern = new RegExp(
  `^${PARTNER_RELEASE_MASTER_PREFIX}/(${UUID_PATTERN})/\\1-${UUID_PATTERN}\\.(?:wav|flac)$`,
  "u"
);

type LockedProject = {
  title: string;
  status: string;
  approved_file_id: string | null;
  release_id: string | null;
};

export function partnerReleaseMasterReleaseId(key: string) {
  return masterKeyPattern.exec(key)?.[1] ?? null;
}

export function partnerReleaseMasterUrl(key: string) {
  return `/api/uploads/object/${key}`;
}

export async function readPartnerReleaseMaster(key: string, ownerId?: string) {
  const releaseId = partnerReleaseMasterReleaseId(key);
  if (!releaseId) return null;
  const release = await prisma.release.findUnique({
    where: { id: releaseId },
    select: { userId: true, roles: true }
  });
  if (!release || (ownerId !== undefined && release.userId !== ownerId)) return null;
  const roles = release.roles;
  const master = roles && typeof roles === "object" && !Array.isArray(roles) ? roles[MASTER_ROLE_KEY] : null;
  if (!master || typeof master !== "object" || Array.isArray(master) || master.storageKey !== key || typeof master.fileName !== "string") {
    return null;
  }
  return { releaseId, key, fileName: master.fileName, userId: release.userId };
}

function draftSubmission(title: string, audioFile?: NonNullable<ReleaseSubmissionData["tracks"][number]["audioFile"]>): ReleaseSubmissionData {
  return {
    cover: null,
    language: "",
    title,
    genre: "",
    type: "single",
    label: "ICECREAMMUSIC",
    persons: [],
    preorderDate: "",
    startDate: "",
    releaseDate: "",
    territoryMode: "all",
    territoryCountries: [],
    tracks: audioFile ? [{
      fileName: audioFile.fileName ?? "",
      hasAudio: true,
      audioFile,
      title: "",
      metadataLanguage: "",
      trackPersons: []
    }] : []
  };
}

export function partnerDraftData(
  releaseId: string, clientId: string, title: string, now: Date,
  audioFile?: NonNullable<ReleaseSubmissionData["tracks"][number]["audioFile"]>
): Prisma.releaseUncheckedCreateInput {
  const submissionData = draftSubmission(title, audioFile);
  const roles = withReleaseLifecycleState(withDraftLastChangedAt({
    ...withReleaseTimelineStamp({}, "createdAt", now),
    ...(audioFile && { [MASTER_ROLE_KEY]: { storageKey: audioFile.storageKey, fileName: audioFile.fileName } }),
    submissionData
  }, now), "draft") as Prisma.InputJsonValue;
  return {
    id: releaseId,
    userId: clientId,
    preview: "",
    title,
    date: now,
    language: "Russian",
    genre: "Не указан",
    labelName: submissionData.label,
    startDate: now,
    preorderDate: now,
    type: "single",
    confirmed: false,
    status: "moderating",
    roles
  };
}

type Db = Prisma.TransactionClient;

/** Copies the approved master into a new draft owned by `ownerId`; the caller holds the project row locked. */
async function draftFromApprovedMaster(db: Db, projectId: string, project: LockedProject, ownerId: string, copied: { key?: string }) {
  if (!project.approved_file_id || !["master_approved", "completed"].includes(project.status)) {
    throw new ShowcaseError(409, "Сначала утвердите финальный мастер проекта.");
  }
  const file = await db.partner_project_files.findFirst({
    where: { id: project.approved_file_id, project_id: projectId, state: "ready", kind: { in: ["result", "version"] } },
    select: { storage_key: true, name: true, size_bytes: true }
  });
  if (!file) throw new ShowcaseError(404, "Утверждённый мастер проекта не найден.");
  const releaseId = randomUUID();
  const copy = await copyPartnerProjectMasterForRelease({ projectId, key: file.storage_key, releaseId, fileName: file.name });
  copied.key = copy.key;
  if (copy.sizeBytes !== file.size_bytes) throw new ShowcaseError(409, "Размер утверждённого мастера изменился.");
  const now = new Date();
  await db.release.create({ data: partnerDraftData(releaseId, ownerId, project.title, now, {
    storageKey: copy.key, url: partnerReleaseMasterUrl(copy.key), fileName: file.name, contentType: copy.contentType, sizeBytes: copy.sizeBytes
  }) });
  await db.partner_projects.update({ where: { id: projectId }, data: { release_id: releaseId, release_drafted_at: now } });
  return releaseId;
}

async function withMasterCopy<T>(work: (copied: { key?: string }) => Promise<T>, releaseOf: (copied: { key?: string }) => string | null) {
  const copied: { key?: string } = {};
  try {
    return await work(copied);
  } catch (error) {
    const releaseId = releaseOf(copied);
    if (copied.key && releaseId) {
      try {
        // If commit succeeded before the database connection failed, keep the committed release's master.
        const committed = await prisma.release.findUnique({ where: { id: releaseId }, select: { id: true } });
        if (!committed) await removePartnerReleaseMaster({ releaseId, key: copied.key });
      } catch {
        console.warn("[partner-project-release] Unable to confirm or clean up release master", { releaseId });
      }
    }
    if (error instanceof PartnerProjectStorageError) throw new ShowcaseError(error.status, error.message);
    throw error;
  }
}

const releaseIdOfKey = (copied: { key?: string }) => (copied.key ? partnerReleaseMasterReleaseId(copied.key) : null);

export async function createReleaseDraftFromProject(projectId: string, clientId: string): Promise<string> {
  return withMasterCopy((copied) => prisma.$transaction(async (db) => {
    const [project] = await db.$queryRaw<LockedProject[]>`
      SELECT title, status, approved_file_id, release_id
      FROM icecream.partner_projects
      WHERE id = ${projectId}::uuid AND client_user_id = ${clientId}::uuid
        -- The studio that owns the project must still be active; the client is an ordinary artist.
        AND EXISTS (SELECT 1 FROM icecream.partner_accounts a WHERE a.id = partner_projects.partner_id AND a.status = 'active')
      FOR UPDATE
    `;
    if (!project) throw new ShowcaseError(404, "Проект не найден.");
    if (project.release_id) {
      const owner = await db.release.findUnique({ where: { id: project.release_id }, select: { userId: true } });
      if (owner?.userId === clientId) return project.release_id;
      if (owner) throw new ShowcaseError(409, "Трек выпускает студия на своём лейбле.");
    }
    if ((await readLabelRelease(db, projectId))?.answer === "accepted") throw new ShowcaseError(409, "Трек выпускает студия на своём лейбле.");
    return draftFromApprovedMaster(db, projectId, project, clientId, copied);
  }, { timeout: 45_000 }), releaseIdOfKey);
}

/* ───────── «Выпустить на мой лейбл»: the studio offers, the client agrees ───────── */

export const labelReleaseKey = (projectId: string) => `project_label_release:${projectId}`;
export type LabelRelease = { offeredAt: string; answer?: "accepted" | "declined"; answeredAt?: string };

export async function readLabelRelease(db: Db | typeof prisma, projectId: string) {
  const row = await db.platform_settings.findUnique({ where: { key: labelReleaseKey(projectId) }, select: { value_json: true } });
  return (row?.value_json ?? null) as LabelRelease | null;
}

async function writeLabelRelease(db: Db, projectId: string, value: LabelRelease) {
  const json = value as unknown as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: labelReleaseKey(projectId) }, create: { key: labelReleaseKey(projectId), value_json: json }, update: { value_json: json }
  });
}

type LabelProject = LockedProject & { partner_user_id: string; client_user_id: string | null };

async function lockLabelProject(db: Db, projectId: string, userId: string, role: "partner" | "client") {
  const [project] = await db.$queryRaw<LabelProject[]>`
    SELECT title, status, approved_file_id, release_id, partner_user_id, client_user_id
    FROM icecream.partner_projects
    WHERE id = ${projectId}::uuid
      AND (CASE WHEN ${role} = 'partner' THEN partner_user_id = ${userId}::uuid ELSE client_user_id = ${userId}::uuid END)
      AND EXISTS (SELECT 1 FROM icecream.partner_accounts a WHERE a.id = partner_projects.partner_id AND a.status = 'active')
    FOR UPDATE
  `;
  if (!project) throw new ShowcaseError(404, "Проект не найден.");
  return project;
}

/** A client draft that is still unsent can give way to the studio's release; a sent one cannot. */
async function clientDraftState(db: Db, project: LabelProject) {
  if (!project.release_id) return { kind: "none" as const };
  const release = await db.release.findUnique({ where: { id: project.release_id }, select: { id: true, userId: true, status: true, roles: true } });
  if (!release) return { kind: "none" as const };
  if (release.userId !== project.client_user_id) return { kind: "studio" as const };
  return getReleaseLifecycleStatus(release.status, release.roles) === "draft" ? { kind: "draft" as const, release } : { kind: "sent" as const };
}

export async function offerLabelRelease(projectId: string, partnerUserId: string) {
  const clientId = await prisma.$transaction(async (db) => {
    const project = await lockLabelProject(db, projectId, partnerUserId, "partner");
    if (!project.client_user_id) throw new ShowcaseError(409, "В проекте нет клиента.");
    if (!project.approved_file_id || !["master_approved", "completed"].includes(project.status)) {
      throw new ShowcaseError(409, "Предложить выпуск можно после утверждения мастера.");
    }
    const state = await clientDraftState(db, project);
    if (state.kind === "sent") throw new ShowcaseError(409, "Клиент уже отправил трек на выпуск.");
    if (state.kind === "studio") throw new ShowcaseError(409, "Черновик на вашем лейбле уже создан.");
    const current = await readLabelRelease(db, projectId);
    if (current && !current.answer) return null;
    if (current?.answer === "accepted") throw new ShowcaseError(409, "Клиент уже согласился на выпуск.");
    const offeredAt = new Date().toISOString();
    await writeLabelRelease(db, projectId, { offeredAt });
    return { clientId: project.client_user_id, offeredAt };
  });
  if (clientId) {
    await sendPartnerNotification({
      id: `label-offer:${projectId}:${clientId.offeredAt}`, userId: clientId.clientId, kind: "partner_project_update", href: `/dashboard/projects/${projectId}`,
      title: "Студия предлагает выпустить трек", message: "Откройте проект, чтобы согласиться или выпустить трек самому."
    });
  }
  return { ok: true };
}

export async function answerLabelRelease(projectId: string, clientId: string, accept: boolean) {
  const removed: { roles: unknown }[] = [];
  const result = await withMasterCopy((copied) => prisma.$transaction(async (db) => {
    const project = await lockLabelProject(db, projectId, clientId, "client");
    const current = await readLabelRelease(db, projectId);
    if (!current || current.answer) throw new ShowcaseError(409, "Предложение уже неактуально.");
    const answeredAt = new Date().toISOString();
    if (!accept) {
      await writeLabelRelease(db, projectId, { ...current, answer: "declined", answeredAt });
      return { partnerUserId: project.partner_user_id, releaseId: null };
    }
    const state = await clientDraftState(db, project);
    if (state.kind === "sent") throw new ShowcaseError(409, "Вы уже отправили трек на выпуск.");
    if (state.kind === "draft") {
      // The unsent draft made for the client gives way to the studio's: one release per project.
      await db.release.delete({ where: { id: state.release.id } });
      removed.push(state.release);
      await db.partner_projects.update({ where: { id: projectId }, data: { release_id: null, release_drafted_at: null } });
      project.release_id = null;
    }
    const releaseId = state.kind === "studio" ? project.release_id! : await draftFromApprovedMaster(db, projectId, project, project.partner_user_id, copied);
    await writeLabelRelease(db, projectId, { ...current, answer: "accepted", answeredAt });
    return { partnerUserId: project.partner_user_id, releaseId };
  }, { timeout: 45_000 }), releaseIdOfKey);
  if (removed.length) {
    const { removeDraftMasters } = await import("@/lib/release-masters");
    await removeDraftMasters(removed);
  }
  await sendPartnerNotification({
    id: `label-answer:${projectId}`, userId: result.partnerUserId, kind: "partner_project_update", href: `/dashboard/projects/${projectId}`,
    title: accept ? "Клиент согласился на выпуск" : "Клиент выпустит трек сам",
    message: accept ? "Черновик релиза с мастером уже на вашем аккаунте — заполните данные и отправьте." : "Предложение выпуска на лейбле отклонено."
  });
  return { ok: true, releaseId: result.releaseId };
}
