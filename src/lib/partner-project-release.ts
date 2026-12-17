import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";

import { withDraftLastChangedAt } from "@/lib/draft-retention";
import {
  copyPartnerProjectMasterForRelease,
  PartnerProjectStorageError,
  removePartnerReleaseMaster
} from "@/lib/partner-project-storage";
import { ShowcaseError } from "@/lib/partner-showcase";
import { prisma } from "@/lib/prisma";
import { withReleaseLifecycleState } from "@/lib/release-counts";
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

export async function createReleaseDraftFromProject(projectId: string, clientId: string): Promise<string> {
  const releaseId = randomUUID();
  let copiedKey: string | undefined;
  try {
    return await prisma.$transaction(async (db) => {
      const [project] = await db.$queryRaw<LockedProject[]>`
        SELECT title, status, approved_file_id, release_id
        FROM icecream.partner_projects
        WHERE id = ${projectId}::uuid AND client_user_id = ${clientId}::uuid
          -- The studio that owns the project must still be active; the client is an ordinary artist.
          AND EXISTS (SELECT 1 FROM icecream.partner_accounts a WHERE a.id = partner_projects.partner_id AND a.status = 'active')
        FOR UPDATE
      `;
      if (!project) throw new ShowcaseError(404, "Проект не найден.");
      if (project.release_id) return project.release_id;
      if (!project.approved_file_id || !["master_approved", "completed"].includes(project.status)) {
        throw new ShowcaseError(409, "Сначала утвердите финальный мастер проекта.");
      }

      const file = await db.partner_project_files.findFirst({
        where: {
          id: project.approved_file_id,
          project_id: projectId,
          state: "ready",
          kind: { in: ["result", "version"] }
        },
        select: { storage_key: true, name: true, size_bytes: true }
      });
      if (!file) throw new ShowcaseError(404, "Утверждённый мастер проекта не найден.");
      const copy = await copyPartnerProjectMasterForRelease({
        projectId, key: file.storage_key, releaseId, fileName: file.name
      });
      copiedKey = copy.key;
      if (copy.sizeBytes !== file.size_bytes) throw new ShowcaseError(409, "Размер утверждённого мастера изменился.");

      const now = new Date();
      await db.release.create({ data: partnerDraftData(releaseId, clientId, project.title, now, {
        storageKey: copy.key,
        url: partnerReleaseMasterUrl(copy.key),
        fileName: file.name,
        contentType: copy.contentType,
        sizeBytes: copy.sizeBytes
      }) });
      await db.partner_projects.update({
        where: { id: projectId }, data: { release_id: releaseId, release_drafted_at: now }
      });
      return releaseId;
    }, { timeout: 45_000 });
  } catch (error) {
    if (copiedKey) {
      try {
        // If commit succeeded before the database connection failed, keep the committed release's master.
        const committed = await prisma.release.findUnique({ where: { id: releaseId }, select: { id: true } });
        if (!committed) await removePartnerReleaseMaster({ releaseId, key: copiedKey });
      } catch {
        console.warn("[partner-project-release] Unable to confirm or clean up release master", { releaseId });
      }
    }
    if (error instanceof PartnerProjectStorageError) throw new ShowcaseError(error.status, error.message);
    throw error;
  }
}
