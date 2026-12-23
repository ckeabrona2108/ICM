import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { type LegacyDb } from "@/lib/legacy/db";
import { thresholdKey } from "@/lib/legacy/imprint-threshold";
import { readOwnLabelProgress } from "@/lib/legacy/unlocks-server";
import { ensureFresh, isLegacyEnabled } from "@/lib/legacy/sync";
import {
  approvedImprint, DEFAULT_IMPRINT, ImprintError, transitionImprint, validImprintName,
  type AdminCommand, type ImprintRow, type UserCommand
} from "./imprint-policy";

async function readRow(db: LegacyDb, userId: string, lock = false) {
  const [row] = await db.$queryRaw<ImprintRow[]>`
    SELECT active,status,reason,name,revision,basis FROM icecream.custom_imprints
    WHERE user_id=${userId}::uuid ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`;
  return row;
}

async function reserved(db: LegacyDb, name: string) {
  return !!await db.label_commission_rates.findFirst({
    where: { label_name: { equals: name, mode: "insensitive" } }, select: { id: true }
  });
}

async function audit(db: LegacyDb, userId: string | null, actor: string | null, action: string, name: string | null, reason: string | null) {
  await db.$executeRaw`INSERT INTO icecream.imprint_audit (user_id,actor_id,action,name,reason)
    VALUES (${userId}::uuid,${actor}::uuid,${action},${name},${reason})`;
}

// Only insert once. In particular a historical resync must never overwrite a fraud revocation.
async function initialize(db: LegacyDb, userId: string, active: boolean, basis: string) {
  return db.$executeRaw`INSERT INTO icecream.custom_imprints (user_id,active,basis)
    VALUES (${userId}::uuid,${active},${basis}) ON CONFLICT (user_id) DO NOTHING`;
}

/** An artist of a label's platform releases under the label's imprint: the label's own user. */
async function platformLabelOwner(db: LegacyDb, userId: string): Promise<{ userId: string; brandName: string } | null> {
  const rows = await db.$queryRaw<Array<{ user_id: string; brand_name: string }>>`
    SELECT pa.user_id::text AS user_id, pa.brand_name FROM icecream.partner_platform_members m
      JOIN icecream.partner_accounts pa ON pa.id = m.partner_id
     WHERE m.user_id = ${userId}::uuid LIMIT 1`.catch(() => []);
  const row = rows[0];
  return row && typeof row.user_id === "string" && row.user_id ? { userId: row.user_id, brandName: row.brand_name ?? "" } : null;
}

export async function getImprintState(userId: string) {
  const label = await platformLabelOwner(prisma, userId);
  if (label) {
    const labelRow = await readRow(prisma, label.userId);
    const labelApproved = approvedImprint(labelRow);
    return {
      active: false, status: "UNSET" as const, name: null, reason: null, revision: 0, ownerType: "ARTIST" as const, streams: 0, threshold: 0,
      approvedName: labelApproved && !await reserved(prisma, labelApproved) ? labelApproved : null,
      platformLabel: { brandName: label.brandName }
    };
  }
  const partner = await getActivePartnerAccount(prisma, userId);
  const ownerType = partner ? "PARTNER" as const : "ARTIST" as const;
  const ownerId = partner?.id ?? userId;
  if (isLegacyEnabled()) await ensureFresh(prisma, ownerType, ownerId);
  const { earned, achievementId, threshold, streams } = await readOwnLabelProgress(prisma, ownerType, ownerId);
  let row = await readRow(prisma, userId);
  if (!row && earned) {
    const basis = [achievementId, ownerId, streams, threshold].join(" · ");
    row = await prisma.$transaction(async tx => {
      if (await initialize(tx, userId, true, basis)) await audit(tx, userId, null, "unlock", null, basis);
      return readRow(tx, userId);
    });
  }
  const approved = approvedImprint(row);
  return {
    active: row?.active ?? false, status: row?.status ?? "UNSET", name: row?.name ?? null,
    reason: row?.reason ?? null, revision: row?.revision ?? 0, ownerType, streams, threshold,
    approvedName: approved && !await reserved(prisma, approved) ? approved : null,
    platformLabel: null as { brandName: string } | null
  };
}

export async function canUseImprint(userId: string, name: string, db: LegacyDb = prisma): Promise<boolean> {
  if (name === DEFAULT_IMPRINT) return true;
  if (!name || !userId) return false;
  const row = await readRow(db, userId, db !== prisma);
  if (approvedImprint(row) === name) return !await reserved(db, name);
  const label = await platformLabelOwner(db, userId);
  if (!label) return false;
  return approvedImprint(await readRow(db, label.userId)) === name && !await reserved(db, name);
}

/** Why a label cannot get this imprint, or null when it can: reserved for a label commission, or another user's approved name. */
export async function partnerImprintBlocked(db: LegacyDb, userId: string, name: string): Promise<string | null> {
  if (!validImprintName(name)) return "Название импринта не подходит.";
  if (await reserved(db, name)) return `Импринт «${name}» зарезервирован. Согласуйте с лейблом другое название.`;
  const [taken] = await db.$queryRaw<Array<{ user_id: string }>>`
    SELECT user_id::text AS user_id FROM icecream.custom_imprints
     WHERE status IN ('APPROVED', 'SUSPENDED') AND lower(name) = lower(${name}) AND user_id <> ${userId}::uuid LIMIT 1`;
  return taken ? `Импринт «${name}» уже одобрен другому пользователю. Согласуйте с лейблом другое название.` : null;
}

/**
 * Approving a label's API and White Label application approves its imprint too: the label's
 * own row becomes active and APPROVED with that name, and its artists release under it.
 */
export async function grantPartnerImprint(db: LegacyDb, params: { userId: string; actorId: string; name: string }): Promise<void> {
  const blocked = await partnerImprintBlocked(db, params.userId, params.name);
  if (blocked) throw new ImprintError(blocked);
  await db.$executeRaw`INSERT INTO icecream.custom_imprints (user_id, active, basis, status, name, reason, revision)
    VALUES (${params.userId}::uuid, true, 'PARTNER_API', 'APPROVED', ${params.name}, null, 1)
    ON CONFLICT (user_id) DO UPDATE SET active = true, basis = 'PARTNER_API', status = 'APPROVED', name = EXCLUDED.name,
      reason = null, revision = icecream.custom_imprints.revision + 1, updated_at = now()`;
  await audit(db, params.userId, params.actorId, "approve", params.name, "partner_api_application");
}

/**
 * An edit of an approved release keeps that release's label, unless the artist's own imprint of that
 * name was suspended, rejected or taken away since: then the edit has to pick another label.
 */
export async function canKeepPublishedImprint(userId: string, name: string, db: LegacyDb = prisma): Promise<boolean> {
  if (!name || !userId) return false;
  const row = await readRow(db, userId);
  if (row?.name === name && !approvedImprint(row)) return false;
  return true;
}

export async function updateImprint(actor: string, command: AdminCommand | UserCommand) {
  return prisma.$transaction(async tx => {
    if (command.action === "threshold") {
      const value = { value_number: command.threshold, updated_by_id: actor };
      await tx.platform_settings.upsert({
        where: { key: thresholdKey }, update: value, create: { key: thresholdKey, ...value }
      });
      await audit(tx, null, actor, "threshold", null, String(command.threshold));
      return;
    }
    const userId = "userId" in command ? command.userId : actor;
    if ("userId" in command && command.revision === undefined) {
      if (command.action !== "grant" && command.action !== "revoke") throw new ImprintError("Нужна версия заявки.");
      const exists = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!exists) throw new ImprintError("Пользователь не найден.");
      const active = command.action === "grant";
      if (!await initialize(tx, userId, active, active ? "ADMIN" : "REVOKED")) {
        throw new ImprintError("Запись уже существует. Откройте её для изменения.");
      }
      await audit(tx, userId, actor, command.action, null, command.reason);
      return 1;
    }
    const row = await readRow(tx, userId, true);
    if (!row) throw new ImprintError("Нет права на собственный импринт.");
    const next = transitionImprint(row, command);
    if (next.status === "APPROVED" && next.active && next.name && await reserved(tx, next.name)) {
      throw new ImprintError("Это название зарезервировано.");
    }
    await tx.$executeRaw`UPDATE icecream.custom_imprints SET active=${next.active}, basis=${next.basis},
      status=${next.status}, name=${next.name}, reason=${next.reason}, revision=${next.revision}, updated_at=now()
      WHERE user_id=${userId}::uuid`;
    await audit(tx, userId, actor, command.action, next.name ?? row.name,
      "reason" in command ? command.reason : command.action === "submit" ? "rights_confirmed" : null);
    return next.revision;
  });
}

export async function listImprints(page: number) {
  return prisma.$queryRaw<(ImprintRow & {userId:string; email:string})[]>`
    SELECT i.*, i.user_id AS "userId", u.email FROM icecream.custom_imprints i
    JOIN icecream."user" u ON u.id=i.user_id
    ORDER BY (i.status='PENDING') DESC, i.updated_at DESC, i.user_id LIMIT 26 OFFSET ${page * 25}`;
}

export async function imprintHistory(userId: string | null) {
  return prisma.$queryRaw<{ action:string; name:string|null; reason:string|null; actor_id:string|null; created_at:Date }[]>`
    SELECT action,name,reason,actor_id,created_at FROM icecream.imprint_audit
    WHERE user_id IS NOT DISTINCT FROM ${userId}::uuid ORDER BY id DESC`;
}
