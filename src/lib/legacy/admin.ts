/**
 * Legacy Management (admin). Every manual change is one transaction that also writes the audit row with
 * admin, date, reason, the previous and the new result. Editing the catalog never changes past awards:
 * changing someone's awards is a separate, explicit operation with compensating XP entries.
 */
import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import { achievementsFor, getAchievement } from "./catalog";
import { optional } from "./db";
import { effectiveCatalog, evaluateAll, type DefinitionOverride } from "./engine";
import { RARITIES } from "./types";
import { REWARDS } from "./rewards";
import { lockOwner, readOverrides, readProfile, readUnlocks, refreshTotals } from "./store";
import { syncOwner } from "./sync";
import type { OwnerType } from "./types";
import { factsFromCache } from "./view";

export class LegacyAdminError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Owner = { ownerType: OwnerType; ownerId: string };

export async function assertAdminOwner(db: Pick<PrismaClient, "$queryRaw">, owner: Owner, lock = false): Promise<void> {
  const rows = owner.ownerType === "ARTIST"
    ? lock
      ? await db.$queryRaw<Array<{ id: string }>>`SELECT id FROM icecream."user" WHERE id = ${owner.ownerId}::uuid FOR KEY SHARE`
      : await db.$queryRaw<Array<{ id: string }>>`SELECT id FROM icecream."user" WHERE id = ${owner.ownerId}::uuid`
    : lock
      ? await db.$queryRaw<Array<{ id: string }>>`SELECT id FROM icecream.partner_accounts WHERE id = ${owner.ownerId}::uuid FOR KEY SHARE`
      : await db.$queryRaw<Array<{ id: string }>>`SELECT id FROM icecream.partner_accounts WHERE id = ${owner.ownerId}::uuid`;
  if (!rows.length) throw new LegacyAdminError(404, "Профиль не найден.");
}

async function lockAdminOwner(tx: Prisma.TransactionClient, owner: Owner): Promise<void> {
  await assertAdminOwner(tx, owner, true);
  await lockOwner(tx, owner.ownerType, owner.ownerId);
}

async function lockReward(tx: Prisma.TransactionClient, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('legacy_reward'), hashtext(${key}))`;
}

function requireReason(reason: unknown): string {
  const text = typeof reason === "string" ? reason.trim() : "";
  if (text.length < 5) throw new LegacyAdminError(400, "Укажите причину (не короче 5 символов).");
  return text.slice(0, 1000);
}

async function audit(
  tx: Pick<PrismaClient, "$executeRaw">,
  entry: { adminId: string; action: string; owner?: Owner; achievementId?: string | null; reason: string; before: unknown; after: unknown }
) {
  await tx.$executeRaw`
    INSERT INTO icecream.legacy_admin_audit (admin_id, action, owner_type, owner_id, achievement_id, reason, before, after)
    VALUES (${entry.adminId}::uuid, ${entry.action}, ${entry.owner?.ownerType ?? null}, ${entry.owner?.ownerId ?? null}::uuid,
            ${entry.achievementId ?? null}, ${entry.reason}, ${JSON.stringify(entry.before ?? null)}::jsonb, ${JSON.stringify(entry.after ?? null)}::jsonb)`;
}

async function snapshot(db: PrismaClient | Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0], owner: Owner, achievementId?: string) {
  const profile = await readProfile(db, owner.ownerType, owner.ownerId);
  const unlock = achievementId ? (await readUnlocks(db, owner.ownerType, owner.ownerId)).find((item) => item.achievementId === achievementId) : undefined;
  return {
    xp: profile?.xpTotal ?? 0,
    level: profile?.level ?? 1,
    ...(achievementId ? { unlocked: Boolean(unlock && !unlock.revokedAt), revokedAt: unlock?.revokedAt ?? null, grants: unlock?.grants ?? 0 } : {})
  };
}

function checkOwnerAchievement(owner: Owner, achievementId: string) {
  const definition = getAchievement(achievementId);
  if (!definition || definition.owner !== owner.ownerType) throw new LegacyAdminError(404, "Достижение не найдено для этого типа владельца.");
  return definition;
}

export async function grantAchievement(db: PrismaClient, params: Owner & { adminId: string; achievementId: string; reason: unknown }) {
  const reason = requireReason(params.reason);
  const definition = checkOwnerAchievement(params, params.achievementId);
  return db.$transaction(async (tx) => {
    await lockAdminOwner(tx, params);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('legacy_definition'), hashtext(${definition.id}))`;
    const overrides = await readOverrides(tx);
    const effective = effectiveCatalog(params.ownerType, overrides).find((item) => item.id === definition.id)!;
    if (!effective.active) throw new LegacyAdminError(409, "Достижение отключено или его источник недоступен.");
    const { xp } = effective;
    const before = await snapshot(tx, params, definition.id);
    if (before.unlocked) throw new LegacyAdminError(409, "Достижение уже получено.");
    await tx.$executeRaw`INSERT INTO icecream.legacy_profiles (owner_type, owner_id) VALUES (${params.ownerType}, ${params.ownerId}::uuid) ON CONFLICT DO NOTHING`;
    const grant = (before.grants ?? 0) + 1;
    if (before.grants) {
      await tx.$executeRaw`
        UPDATE icecream.legacy_unlocks SET revoked_at = NULL, revoked_reason = NULL, grants = ${grant}, xp = ${xp}, discovered_at = now(), source = 'admin'
        WHERE owner_type = ${params.ownerType} AND owner_id = ${params.ownerId}::uuid AND achievement_id = ${definition.id}`;
    } else {
      await tx.$executeRaw`
        INSERT INTO icecream.legacy_unlocks (owner_type, owner_id, achievement_id, rule_version, xp, source)
        VALUES (${params.ownerType}, ${params.ownerId}::uuid, ${definition.id}, ${definition.ruleVersion}, ${xp}, 'admin')`;
    }
    if (xp) {
      await tx.$executeRaw`
        INSERT INTO icecream.legacy_xp_ledger (owner_type, owner_id, delta, reason, achievement_id, idempotency_key, admin_id, note)
        VALUES (${params.ownerType}, ${params.ownerId}::uuid, ${xp}, ${before.grants ? "regrant" : "unlock"}, ${definition.id},
                ${`unlock:${params.ownerType}:${params.ownerId}:${definition.id}:${grant}`}, ${params.adminId}::uuid, ${reason})`;
    }
    await refreshTotals(tx, params.ownerType, params.ownerId, new Date());
    const after = await snapshot(tx, params, definition.id);
    await audit(tx, { adminId: params.adminId, action: "grant", owner: params, achievementId: definition.id, reason, before, after });
    return after;
  });
}

export async function revokeAchievement(db: PrismaClient, params: Owner & { adminId: string; achievementId: string; reason: unknown }) {
  const reason = requireReason(params.reason);
  const definition = checkOwnerAchievement(params, params.achievementId);
  return db.$transaction(async (tx) => {
    await lockAdminOwner(tx, params);
    const before = await snapshot(tx, params, definition.id);
    if (!before.unlocked) throw new LegacyAdminError(409, "Достижение не получено.");
    const unlock = (await readUnlocks(tx, params.ownerType, params.ownerId)).find((item) => item.achievementId === definition.id)!;
    await tx.$executeRaw`
      UPDATE icecream.legacy_unlocks SET revoked_at = now(), revoked_reason = ${reason}
      WHERE owner_type = ${params.ownerType} AND owner_id = ${params.ownerId}::uuid AND achievement_id = ${definition.id}`;
    if (unlock.xp) {
      await tx.$executeRaw`
        INSERT INTO icecream.legacy_xp_ledger (owner_type, owner_id, delta, reason, achievement_id, idempotency_key, admin_id, note)
        VALUES (${params.ownerType}, ${params.ownerId}::uuid, ${-unlock.xp}, 'revoke', ${definition.id},
                ${`revoke:${params.ownerType}:${params.ownerId}:${definition.id}:${unlock.grants}`}, ${params.adminId}::uuid, ${reason})`;
    }
    await refreshTotals(tx, params.ownerType, params.ownerId, new Date());
    const after = await snapshot(tx, params, definition.id);
    await audit(tx, { adminId: params.adminId, action: "revoke", owner: params, achievementId: definition.id, reason, before, after });
    return after;
  });
}

export async function adjustXp(db: PrismaClient, params: Owner & { adminId: string; delta: unknown; reason: unknown }) {
  const reason = requireReason(params.reason);
  const delta = Number(params.delta);
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100_000) throw new LegacyAdminError(400, "Корректировка — целое число от −100 000 до 100 000, не 0.");
  return db.$transaction(async (tx) => {
    await lockAdminOwner(tx, params);
    const before = await snapshot(tx, params);
    if (before.xp + delta < 0) throw new LegacyAdminError(400, "XP не может стать отрицательным.");
    await tx.$executeRaw`INSERT INTO icecream.legacy_profiles (owner_type, owner_id) VALUES (${params.ownerType}, ${params.ownerId}::uuid) ON CONFLICT DO NOTHING`;
    await tx.$executeRaw`
      INSERT INTO icecream.legacy_xp_ledger (owner_type, owner_id, delta, reason, idempotency_key, admin_id, note)
      VALUES (${params.ownerType}, ${params.ownerId}::uuid, ${delta}, 'adjust', ${`adjust:${randomUUID()}`}, ${params.adminId}::uuid, ${reason})`;
    await refreshTotals(tx, params.ownerType, params.ownerId, new Date());
    const after = await snapshot(tx, params);
    await audit(tx, { adminId: params.adminId, action: "adjust_xp", owner: params, reason, before, after: { ...after, delta } });
    return after;
  });
}

/** Re-runs the rules now, and lists earned achievements whose condition the current data no longer meets. */
export async function recheckOwner(db: PrismaClient, params: Owner & { adminId: string }) {
  await assertAdminOwner(db, params);
  const result = await syncOwner(db, params.ownerType, params.ownerId, { source: "admin" });
  if (!result) throw new LegacyAdminError(404, "Владелец не найден.");
  const unlocks = await readUnlocks(db, params.ownerType, params.ownerId);
  const noLongerMet = unlocks
    .filter((unlock) => !unlock.revokedAt && unlock.source !== "admin")
    .filter((unlock) => {
      const state = result.evaluation.get(unlock.achievementId);
      return state && !state.unknown && !state.met;
    })
    .map((unlock) => unlock.achievementId);
  await audit(db, { adminId: params.adminId, action: "recheck", owner: params, reason: "Повторная проверка условий", before: null, after: { added: result.inserted, noLongerMet } });
  return { added: result.inserted, noLongerMet, unavailable: result.unavailable };
}

export async function updateDefinition(db: PrismaClient, params: { adminId: string; achievementId: string; patch: unknown; reason: unknown }) {
  const reason = requireReason(params.reason);
  if (!getAchievement(params.achievementId)) throw new LegacyAdminError(404, "Достижение не найдено.");
  const body = (params.patch && typeof params.patch === "object" ? params.patch : {}) as Record<string, unknown>;
  const text = (value: unknown, max: number) => (value === null ? null : typeof value === "string" ? value.trim().slice(0, max) || null : undefined);
  const patch: DefinitionOverride = {};
  if ("enabled" in body) patch.enabled = typeof body.enabled === "boolean" ? body.enabled : null;
  if ("secret" in body) patch.secret = typeof body.secret === "boolean" ? body.secret : null;
  if ("title" in body) patch.title = text(body.title, 120);
  if ("description" in body) patch.description = text(body.description, 400);
  if ("unlockedDescription" in body) patch.unlockedDescription = text(body.unlockedDescription, 400);
  if ("rarity" in body) {
    if (body.rarity !== null && !(RARITIES as readonly unknown[]).includes(body.rarity)) throw new LegacyAdminError(400, "Неизвестная редкость.");
    patch.rarity = body.rarity as DefinitionOverride["rarity"];
  }
  if ("xp" in body) {
    if (body.xp !== null && !(Number.isInteger(body.xp) && (body.xp as number) >= 0 && (body.xp as number) <= 100_000)) throw new LegacyAdminError(400, "XP — целое число от 0 до 100 000.");
    patch.xp = body.xp as number | null;
  }
  if (!Object.keys(patch).length) throw new LegacyAdminError(400, "Укажите хотя бы одно изменение.");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('legacy_definition'), hashtext(${params.achievementId}))`;
    const before = (await readOverrides(tx)).get(params.achievementId) ?? null;
    const next = { ...(before ?? {}), ...patch };
    await tx.$executeRaw`
      INSERT INTO icecream.legacy_definition_overrides (achievement_id, enabled, title, description, unlocked_description, rarity, xp, secret, updated_by, updated_at)
      VALUES (${params.achievementId}, ${next.enabled ?? null}, ${next.title ?? null}, ${next.description ?? null}, ${next.unlockedDescription ?? null},
              ${next.rarity ?? null}, ${next.xp ?? null}, ${next.secret ?? null}, ${params.adminId}::uuid, now())
      ON CONFLICT (achievement_id) DO UPDATE SET enabled = EXCLUDED.enabled, title = EXCLUDED.title, description = EXCLUDED.description,
        unlocked_description = EXCLUDED.unlocked_description, rarity = EXCLUDED.rarity, xp = EXCLUDED.xp, secret = EXCLUDED.secret,
        updated_by = EXCLUDED.updated_by, updated_at = now()`;
    await audit(tx, { adminId: params.adminId, action: "edit_definition", achievementId: params.achievementId, reason, before, after: next });
    return next;
  });
}

export async function updateRewardSetting(db: PrismaClient, params: { adminId: string; rewardKey: string; enabled: unknown; terms?: unknown; limit?: unknown; reason: unknown }) {
  const reason = requireReason(params.reason);
  const reward = REWARDS.find((item) => item.key === params.rewardKey);
  if (!reward || reward.kind !== "material") throw new LegacyAdminError(404, "Материальная награда не найдена.");
  const enabled = params.enabled === true;
  const terms = typeof params.terms === "string" ? params.terms.trim().slice(0, 2000) || null : null;
  const limit = params.limit ?? null;
  if (limit !== null && (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 2_147_483_647)) {
    throw new LegacyAdminError(400, "Лимит должен быть положительным целым числом.");
  }
  await db.$transaction(async (tx) => {
    await lockReward(tx, reward.key);
    const [before] = await tx.$queryRaw<Array<{ enabled: boolean; terms: string | null; limit_total: number | null }>>`
      SELECT enabled, terms, limit_total FROM icecream.legacy_reward_settings WHERE reward_key = ${reward.key}`;
    await tx.$executeRaw`
      INSERT INTO icecream.legacy_reward_settings (reward_key, enabled, terms, limit_total, updated_by, updated_at)
      VALUES (${reward.key}, ${enabled}, ${terms}, ${limit}, ${params.adminId}::uuid, now())
      ON CONFLICT (reward_key) DO UPDATE SET enabled = EXCLUDED.enabled, terms = EXCLUDED.terms, limit_total = EXCLUDED.limit_total,
        updated_by = EXCLUDED.updated_by, updated_at = now()`;
    await audit(tx, { adminId: params.adminId, action: "reward_setting", reason, before: before ?? null, after: { key: reward.key, enabled, terms, limit } });
  });
}

/** Material rewards are granted by hand only; the actual benefit (promo code, release…) is issued separately. */
export async function grantReward(db: PrismaClient, params: Owner & { adminId: string; rewardKey: string; reason: unknown }) {
  const reason = requireReason(params.reason);
  const reward = REWARDS.find((item) => item.key === params.rewardKey && (item.owner === "BOTH" || item.owner === params.ownerType));
  if (!reward || reward.kind !== "material") throw new LegacyAdminError(404, "Материальная награда не найдена.");
  await db.$transaction(async (tx) => {
    await lockAdminOwner(tx, params);
    await lockReward(tx, reward.key);
    const profile = await readProfile(tx, params.ownerType, params.ownerId);
    if ((profile?.level ?? 1) < reward.level) throw new LegacyAdminError(409, `Нужен уровень ${reward.level}.`);
    const [setting] = await tx.$queryRaw<Array<{ enabled: boolean; limit_total: number | null }>>`
      SELECT enabled, limit_total FROM icecream.legacy_reward_settings WHERE reward_key = ${reward.key}`;
    if (!setting?.enabled) throw new LegacyAdminError(409, "Награда выключена в настройках.");
    const [before] = await tx.$queryRaw<Array<{ status: "granted" | "revoked" }>>`
      SELECT status FROM icecream.legacy_reward_grants
      WHERE owner_type = ${params.ownerType} AND owner_id = ${params.ownerId}::uuid AND reward_key = ${reward.key}`;
    if (before?.status === "granted") throw new LegacyAdminError(409, "Привилегия уже выдана.");
    if (setting.limit_total !== null) {
      const [totals] = await tx.$queryRaw<Array<{ total: bigint }>>`
        SELECT COUNT(*) AS total FROM icecream.legacy_reward_grants WHERE reward_key = ${reward.key} AND status = 'granted'`;
      if (Number(totals.total) >= setting.limit_total) throw new LegacyAdminError(409, "Лимит выдач уже достигнут.");
    }
    await tx.$executeRaw`
      INSERT INTO icecream.legacy_reward_grants (owner_type, owner_id, reward_key, status, admin_id, note)
      VALUES (${params.ownerType}, ${params.ownerId}::uuid, ${reward.key}, 'granted', ${params.adminId}::uuid, ${reason})
      ON CONFLICT (owner_type, owner_id, reward_key) DO UPDATE SET status = 'granted', admin_id = EXCLUDED.admin_id, note = EXCLUDED.note`;
    await audit(tx, { adminId: params.adminId, action: "grant_reward", owner: params, reason, before: before ?? null, after: { reward: reward.key, status: "granted" } });
  });
}

export async function searchOwners(db: PrismaClient, query: string) {
  const q = query.trim().replace(/[%_\\]/gu, "").slice(0, 120);
  if (q.length < 2) return [];
  const like = `%${q}%`;
  const users = await db.$queryRaw<Array<{ id: string; name: string; email: string; xp: number | null; level: number | null }>>`
    SELECT u.id::text, u.name, u.email, p.xp_total AS xp, p.level FROM icecream."user" u
    LEFT JOIN icecream.legacy_profiles p ON p.owner_type = 'ARTIST' AND p.owner_id = u.id
    WHERE u.email ILIKE ${like} OR u.name ILIKE ${like} OR u.id::text = ${q} ORDER BY u.name LIMIT 20`;
  const partners = (await optional(() => db.$queryRaw<Array<{ id: string; name: string; slug: string; xp: number | null; level: number | null }>>`
    SELECT a.id::text, a.brand_name AS name, a.slug, p.xp_total AS xp, p.level FROM icecream.partner_accounts a
    LEFT JOIN icecream.legacy_profiles p ON p.owner_type = 'PARTNER' AND p.owner_id = a.id
    WHERE a.brand_name ILIKE ${like} OR a.slug ILIKE ${like} OR a.id::text = ${q} ORDER BY a.brand_name LIMIT 20`)) ?? [];
  return [
    ...users.map((row) => ({ ownerType: "ARTIST" as const, ownerId: row.id, name: row.name, detail: row.email, xp: row.xp ?? 0, level: row.level ?? 1 })),
    ...partners.map((row) => ({ ownerType: "PARTNER" as const, ownerId: row.id, name: row.name, detail: row.slug, xp: row.xp ?? 0, level: row.level ?? 1 }))
  ];
}

export async function readAudit(db: PrismaClient, owner?: Owner, limit = 100) {
  return (await optional(() =>
    owner
      ? db.$queryRaw<Array<Record<string, unknown>>>`
          SELECT a.id::text, a.admin_id::text, u.name AS admin_name, a.action, a.owner_type, a.owner_id::text, a.achievement_id, a.reason, a.before, a.after, a.created_at
          FROM icecream.legacy_admin_audit a LEFT JOIN icecream."user" u ON u.id = a.admin_id
          WHERE a.owner_type = ${owner.ownerType} AND a.owner_id = ${owner.ownerId}::uuid ORDER BY a.created_at DESC LIMIT ${limit}`
      : db.$queryRaw<Array<Record<string, unknown>>>`
          SELECT a.id::text, a.admin_id::text, u.name AS admin_name, a.action, a.owner_type, a.owner_id::text, a.achievement_id, a.reason, a.before, a.after, a.created_at
          FROM icecream.legacy_admin_audit a LEFT JOIN icecream."user" u ON u.id = a.admin_id ORDER BY a.created_at DESC LIMIT ${limit}`)) ?? [];
}

/** Admin catalog: effective definitions with holders count and status. */
export async function readAdminCatalog(db: PrismaClient) {
  const overrides = await readOverrides(db);
  const counts = new Map(((await optional(() => db.$queryRaw<Array<{ achievement_id: string; count: bigint }>>`
    SELECT achievement_id, COUNT(*) AS count FROM icecream.legacy_unlocks WHERE revoked_at IS NULL GROUP BY achievement_id`)) ?? []).map((row) => [row.achievement_id, Number(row.count)]));
  const settings = (await optional(() => db.$queryRaw<Array<{ reward_key: string; enabled: boolean; terms: string | null; limit_total: number | null }>>`
    SELECT reward_key, enabled, terms, limit_total FROM icecream.legacy_reward_settings`)) ?? [];
  const toRow = (owner: OwnerType) => effectiveCatalog(owner, overrides).map((definition) => ({
    id: definition.id,
    owner,
    title: definition.title,
    description: definition.description,
    category: definition.category,
    rarity: definition.rarity,
    xp: definition.xp,
    icon: definition.icon,
    secret: definition.secret,
    private: definition.private,
    active: definition.active,
    awaitingModule: definition.awaitingModule,
    disabledByAdmin: definition.disabledByAdmin,
    modules: definition.modules,
    conditionType: definition.condition.type,
    holders: counts.get(definition.id) ?? 0,
    overridden: overrides.has(definition.id)
  }));
  return {
    achievements: [...toRow("ARTIST"), ...toRow("PARTNER")],
    rewards: REWARDS.map((reward) => {
      const setting = settings.find((row) => row.reward_key === reward.key);
      return { ...reward, enabled: reward.kind === "cosmetic" ? reward.enabledByDefault : Boolean(setting?.enabled), terms: setting?.terms ?? null, limit: setting?.limit_total ?? null };
    })
  };
}

/** Cached-progress evaluation for an owner (no new sync) — used by the admin detail screen. */
export async function readOwnerEvaluation(db: PrismaClient, owner: Owner, metrics: Record<string, number> | null) {
  const definitions = effectiveCatalog(owner.ownerType, await readOverrides(db));
  const unlocks = await readUnlocks(db, owner.ownerType, owner.ownerId);
  const evaluation = evaluateAll(definitions, factsFromCache(metrics), new Set(unlocks.filter((item) => !item.revokedAt).map((item) => item.achievementId)));
  return achievementsFor(owner.ownerType).map((definition) => ({
    id: definition.id,
    title: definition.title,
    unlock: unlocks.find((item) => item.achievementId === definition.id) ?? null,
    state: evaluation.get(definition.id) ?? null
  }));
}
