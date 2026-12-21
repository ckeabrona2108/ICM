import type { Prisma } from "@prisma/client";

import { partnerReleaseMasterUrl } from "@/lib/partner-project-release";
import { prisma } from "@/lib/prisma";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import type { ReleaseSubmissionData } from "@/lib/release-policy";

type Db = Prisma.TransactionClient | typeof prisma;
type AudioFile = NonNullable<ReleaseSubmissionData["tracks"][number]["audioFile"]>;

/** Where the copy of a chat master is kept: platform_settings `connect_master:<materialId>`. */
export const connectMasterSettingKey = (materialId: string) => `connect_master:${materialId}`;
export type StoredConnectMaster = { orderId: string; key: string; fileName: string; sizeBytes: number; contentType: string; storedAt: string };

export async function rememberConnectMaster(db: Db, materialId: string, master: Omit<StoredConnectMaster, "storedAt">) {
  const value = { ...master, storedAt: new Date().toISOString() } as unknown as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: connectMasterSettingKey(materialId) },
    create: { key: connectMasterSettingKey(materialId), value_json: value },
    update: { value_json: value }
  });
}

export async function readConnectMaster(db: Db, materialId: string | null | undefined) {
  if (!materialId) return null;
  const row = await db.platform_settings.findUnique({ where: { key: connectMasterSettingKey(materialId) }, select: { value_json: true } });
  return (row?.value_json ?? null) as StoredConnectMaster | null;
}

/**
 * The approved chat master copied into a new release draft, or undefined when there is none (sent as a
 * link, or too big for the bot): then the draft asks to upload the file as before.
 */
export async function connectMasterForDraft(db: Db, materialId: string | null, releaseId: string): Promise<AudioFile | undefined> {
  const master = await readConnectMaster(db, materialId);
  if (!master) return undefined;
  const { copyConnectMasterForRelease } = await import("@/lib/partner-project-storage");
  try {
    const copy = await copyConnectMasterForRelease({ orderId: master.orderId, key: master.key, releaseId });
    return { storageKey: copy.key, url: partnerReleaseMasterUrl(copy.key), fileName: master.fileName, contentType: copy.contentType, sizeBytes: copy.sizeBytes };
  } catch (error) {
    console.warn("[release-masters] chat master not copied", error instanceof Error ? error.message : "unknown");
    return undefined;
  }
}

export function draftMaster(roles: unknown): { releaseId: string; key: string } | null {
  const root = roles && typeof roles === "object" && !Array.isArray(roles) ? roles as Record<string, unknown> : null;
  const master = root?.partnerProjectMaster;
  if (!master || typeof master !== "object" || Array.isArray(master)) return null;
  const key = (master as Record<string, unknown>).storageKey;
  const releaseId = typeof key === "string" ? /^release-masters\/([0-9a-f-]{36})\//u.exec(key)?.[1] : undefined;
  return typeof key === "string" && releaseId ? { releaseId, key } : null;
}

/** Drafts that are deleted (by hand or after the retention period) take their copied master with them. */
export async function removeDraftMasters(releases: { roles: unknown }[]) {
  const masters = releases.map((release) => draftMaster(release.roles)).filter((item): item is { releaseId: string; key: string } => Boolean(item));
  if (!masters.length) return;
  const { removePartnerReleaseMaster } = await import("@/lib/partner-project-storage");
  for (const master of masters) {
    await removePartnerReleaseMaster(master).catch(() => console.warn("[release-masters] draft master not removed", master.releaseId));
  }
}

const reminderKey = (projectId: string) => `project_release_reminder:${projectId}`;
/** Days after the approval before the client is reminded that the master waits in the drafts. */
export const RELEASE_REMINDER_DAYS = 2;
/** How long a chat master nobody released is kept: the same as an unsent draft. */
const CONNECT_MASTER_DAYS = 180;

/**
 * Daily: one reminder per project whose master was approved over two days ago and is still unsent,
 * then tidying of chat masters that were copied into a draft or waited too long.
 */
export async function runApprovedMasterReminders(db: typeof prisma = prisma, now = new Date()) {
  const due = new Date(now.getTime() - RELEASE_REMINDER_DAYS * 86_400_000);
  const rows = await db.$queryRaw<{ id: string; title: string; client_user_id: string; release_id: string | null }[]>`
    SELECT p.id, p.title, p.client_user_id, p.release_id
    FROM icecream.partner_projects p
    JOIN icecream.partner_accounts a ON a.id = p.partner_id AND a.status = 'active'
    WHERE p.status IN ('master_approved', 'completed') AND p.approved_file_id IS NOT NULL AND p.client_user_id IS NOT NULL
      AND (SELECT MAX(r.created_at) FROM icecream.partner_project_reviews r WHERE r.project_id = p.id AND r.decision = 'approve') <= ${due}
      AND NOT EXISTS (SELECT 1 FROM icecream.platform_settings s WHERE s.key = 'project_release_reminder:' || p.id::text)
      AND NOT EXISTS (SELECT 1 FROM icecream.platform_settings s WHERE s.key = 'project_label_release:' || p.id::text
        AND (s.value_json->>'answer' IS NULL OR s.value_json->>'answer' = 'accepted'))
    LIMIT 200
  `;
  const { sendPartnerNotification } = await import("@/lib/partner-notifications");
  let reminded = 0;
  for (const row of rows) {
    if (row.release_id) {
      // Only the client's own unsent draft: a sent release or the studio's needs no reminder.
      const release = await db.release.findUnique({ where: { id: row.release_id }, select: { userId: true, status: true, roles: true } });
      if (release && (release.userId !== row.client_user_id || getReleaseLifecycleStatus(release.status, release.roles) !== "draft")) continue;
    }
    const claimed = await db.platform_settings.createMany({
      data: { key: reminderKey(row.id), value_json: { at: now.toISOString() } }, skipDuplicates: true
    });
    if (!claimed.count) continue;
    await sendPartnerNotification({
      id: `release-reminder:${row.id}`, userId: row.client_user_id, kind: "partner_project_update",
      href: row.release_id ? `/dashboard/releases/${row.release_id}/edit?quick=1` : `/dashboard/projects/${row.id}`,
      title: "Выпустим трек?",
      message: `Мастер «${row.title}» уже готов и лежит в черновиках. Пара полей — и трек уходит на проверку.`
    });
    reminded += 1;
  }

  // Chat masters: drop the ones already copied into a release and the ones nobody released in time.
  const stale = new Date(now.getTime() - CONNECT_MASTER_DAYS * 86_400_000).toISOString();
  const masters = await db.$queryRaw<{ key: string; value_json: StoredConnectMaster }[]>`
    SELECT s.key, s.value_json FROM icecream.platform_settings s
    WHERE s.key LIKE 'connect_master:%' AND (
      s.value_json->>'storedAt' < ${stale}
      OR EXISTS (SELECT 1 FROM icecream.connect_orders o WHERE o.id::text = s.value_json->>'orderId' AND o.release_id IS NOT NULL)
    )
    LIMIT 200
  `;
  const { removeConnectMaster } = await import("@/lib/partner-project-storage");
  let removed = 0;
  for (const master of masters) {
    try {
      await removeConnectMaster({ orderId: master.value_json.orderId, key: master.value_json.key });
      await db.platform_settings.delete({ where: { key: master.key } });
      removed += 1;
    } catch {
      console.warn("[release-masters] chat master not removed", master.key);
    }
  }
  return { reminded, removed };
}
