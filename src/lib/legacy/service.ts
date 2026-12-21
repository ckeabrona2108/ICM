/**
 * Server entry points for the cabinet: who the owner is, the owner's view, preferences, public links.
 */
import { randomBytes } from "node:crypto";

import type { PrismaClient } from "@prisma/client";

import { getPartnerAccountByUser } from "@/lib/partner-account";

import { getAchievement } from "./catalog";
import { optional } from "./db";
import { effectiveCatalog } from "./engine";
import { PASSPORT_FIELDS, type PassportBadge, type PassportField } from "./passport";
import type { CareerRecord } from "./records";
import { passportThemesFor, REWARDS } from "./rewards";
import {
  readLevelHistory,
  readOverrides,
  readProfile,
  readProgress,
  readUnlockStats,
  readUnlocks,
  recordEvent,
  writePreferences,
  type LegacyPreferences
} from "./store";
import { ensureFresh, isLegacyEnabled } from "./sync";
import type { OwnerType } from "./types";
import { buildView, type LegacyView } from "./view";

export interface ResolvedOwner {
  ownerType: OwnerType;
  ownerId: string;
  name: string;
  avatar: string | null;
  joinedAt: string | null;
  specialties?: string[];
}

/** The artist owner is the user; the partner owner is the user's partner account (organization). */
export async function resolveOwner(
  db: PrismaClient, userId: string, ownerType: OwnerType, { draftLogo = true }: { draftLogo?: boolean } = {}
): Promise<ResolvedOwner | null> {
  if (ownerType === "ARTIST") {
    const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, avatar: true, emailVerified: true } });
    if (!user) return null;
    const performer = await db.release.findFirst({ where: { userId, performer: { not: null } }, orderBy: { date: "desc" }, select: { performer: true } });
    return { ownerType, ownerId: user.id, name: performer?.performer?.trim() || user.name, avatar: user.avatar, joinedAt: user.emailVerified?.toISOString() ?? null };
  }
  const account = await getPartnerAccountByUser(db, userId).catch(() => null);
  if (!account || account.status !== "active") return null;
  const [showcase] = (await optional(() => db.$queryRaw<Array<{ published: unknown; draft: unknown }>>`
    SELECT published, draft FROM icecream.partner_showcases WHERE partner_id = ${account.id}::uuid`)) ?? [];
  const profile = (showcase?.published as { profile?: { specialties?: string[]; logoUrl?: string } } | null)?.profile;
  // Same logo as the cabinet sidebar first, so the partner sees one mark everywhere; then the showcase one.
  // The career page is the partner's own: before the showcase is published, the logo from its draft is shown.
  // A public passport never shows a logo that is still only in the draft.
  const pending = draftLogo ? (showcase?.draft as { logoUrl?: unknown } | null)?.logoUrl : null;
  return {
    ownerType,
    ownerId: account.id,
    name: account.brandName,
    avatar: account.logoUrl || profile?.logoUrl || (typeof pending === "string" && pending ? pending : null),
    joinedAt: account.createdAt,
    specialties: Array.isArray(profile?.specialties) ? profile.specialties.slice(0, 4) : []
  };
}

export async function readMaterialRewardsEnabled(db: PrismaClient): Promise<Set<string>> {
  const rows = (await optional(() => db.$queryRaw<Array<{ reward_key: string; enabled: boolean }>>`
    SELECT reward_key, enabled FROM icecream.legacy_reward_settings`)) ?? [];
  const material = new Set(REWARDS.filter((reward) => reward.kind === "material").map((reward) => reward.key));
  return new Set(rows.filter((row) => row.enabled && material.has(row.reward_key)).map((row) => row.reward_key));
}

export async function getOwnerView(db: PrismaClient, owner: { ownerType: OwnerType; ownerId: string }, options: { refresh?: boolean } = {}): Promise<LegacyView> {
  if (options.refresh !== false) await ensureFresh(db, owner.ownerType, owner.ownerId);
  const [overrides, profile, unlocks, progress, levelHistory, stats, material] = await Promise.all([
    readOverrides(db),
    readProfile(db, owner.ownerType, owner.ownerId),
    readUnlocks(db, owner.ownerType, owner.ownerId),
    readProgress(db, owner.ownerType, owner.ownerId),
    readLevelHistory(db, owner.ownerType, owner.ownerId),
    readUnlockStats(db, owner.ownerType).catch(() => null),
    readMaterialRewardsEnabled(db)
  ]);
  return buildView({
    ownerType: owner.ownerType,
    definitions: effectiveCatalog(owner.ownerType, overrides),
    unlocks,
    metrics: progress?.metrics ?? null,
    computedAt: progress?.computedAt ?? null,
    xpTotal: profile?.xpTotal ?? 0,
    levelReachedAt: profile?.levelReachedAt ?? null,
    preferences: profile?.preferences ?? {},
    levelHistory,
    stats,
    records: Array.isArray(progress?.records) ? (progress!.records as CareerRecord[]) : [],
    materialRewardsEnabled: material
  });
}

const BOOL_KEYS = ["showFinance", "showStreams", "showGeography", "animations", "sounds", "telegram"] as const;

/** Validates owner input and limits public selections and themes to what the owner has earned. */
export async function updatePreferences(db: PrismaClient, owner: { ownerType: OwnerType; ownerId: string }, input: unknown): Promise<LegacyPreferences> {
  const body = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const profile = await readProfile(db, owner.ownerType, owner.ownerId);
  const unlocked = new Set((await readUnlocks(db, owner.ownerType, owner.ownerId)).filter((unlock) => {
    const achievement = getAchievement(unlock.achievementId);
    return !unlock.revokedAt && achievement?.owner === owner.ownerType && !achievement.private;
  }).map((unlock) => unlock.achievementId));
  const next: LegacyPreferences = { ...(profile?.preferences ?? {}) };
  for (const key of BOOL_KEYS) if (typeof body[key] === "boolean") next[key] = body[key] as boolean;
  const ids = (value: unknown, max: number) => (Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && unlocked.has(id)))].slice(0, max) : undefined);
  const featured = ids(body.featured, 5);
  if (featured) next.featured = featured;
  if (owner.ownerType === "PARTNER") {
    const showcase = ids(body.showcase, 12);
    if (showcase) next.showcase = showcase;
  }
  const themes = passportThemesFor(owner.ownerType, profile?.level ?? 1);
  if (typeof body.theme === "string" && themes.includes(body.theme)) next.theme = body.theme;
  await writePreferences(db, owner.ownerType, owner.ownerId, next);
  return next;
}

// ---------- public passport links (explicit, revocable) ----------

export const PUBLIC_FIELDS = PASSPORT_FIELDS;
export type PublicField = PassportField;

export async function createPublicLink(db: PrismaClient, owner: { ownerType: OwnerType; ownerId: string }, fields: unknown): Promise<string> {
  const chosen = Array.isArray(fields) ? fields.filter((field): field is PublicField => (PUBLIC_FIELDS as readonly string[]).includes(String(field))) : ["level", "achievements", "featured"];
  const token = randomBytes(12).toString("base64url");
  await db.$executeRaw`
    INSERT INTO icecream.legacy_public_links (token, owner_type, owner_id, fields) VALUES (${token}, ${owner.ownerType}, ${owner.ownerId}::uuid, ${JSON.stringify(chosen)}::jsonb)`;
  return token;
}

export async function listPublicLinks(db: PrismaClient, owner: { ownerType: OwnerType; ownerId: string }) {
  return (await optional(() => db.$queryRaw<Array<{ token: string; fields: string[]; created_at: Date }>>`
    SELECT token, fields, created_at FROM icecream.legacy_public_links
    WHERE owner_type = ${owner.ownerType} AND owner_id = ${owner.ownerId}::uuid AND revoked_at IS NULL ORDER BY created_at DESC`)) ?? [];
}

export async function revokePublicLink(db: PrismaClient, owner: { ownerType: OwnerType; ownerId: string }, token: string): Promise<boolean> {
  const count = await db.$executeRaw`
    UPDATE icecream.legacy_public_links SET revoked_at = now()
    WHERE token = ${token} AND owner_type = ${owner.ownerType} AND owner_id = ${owner.ownerId}::uuid AND revoked_at IS NULL`;
  return count > 0;
}

export async function readPublicLink(db: PrismaClient, token: string) {
  if (!/^[A-Za-z0-9_-]{16}$/u.test(token)) return null;
  const [row] = (await optional(() => db.$queryRaw<Array<{ owner_type: OwnerType; owner_id: string; fields: string[] }>>`
    SELECT owner_type, owner_id::text, fields FROM icecream.legacy_public_links WHERE token = ${token} AND revoked_at IS NULL`)) ?? [];
  return row ?? null;
}

export async function resolvePublicPassportOwner(db: PrismaClient, link: { owner_type: OwnerType; owner_id: string }) {
  if (link.owner_type === "ARTIST") return resolveOwner(db, link.owner_id, "ARTIST");
  const [partner] = await db.$queryRaw<Array<{ userId: string }>>`
    SELECT user_id::text AS "userId" FROM icecream.partner_accounts WHERE id = ${link.owner_id}::uuid AND status = 'active'`;
  if (!partner) return null;
  const owner = await resolveOwner(db, partner.userId, "PARTNER", { draftLogo: false });
  return owner?.ownerId === link.owner_id ? owner : null;
}

export async function readShowcaseLegacyAwards(db: PrismaClient, partnerSlug: string): Promise<PassportBadge[]> {
  if (!isLegacyEnabled()) return [];
  const [partner] = (await optional(() => db.$queryRaw<Array<{ id: string }>>`
    SELECT id::text FROM icecream.partner_accounts WHERE slug = ${partnerSlug} AND status = 'active'`)) ?? [];
  if (!partner) return [];
  const profile = await readProfile(db, "PARTNER", partner.id);
  const ids = profile?.preferences.showcase ?? [];
  if (!ids.length) return [];
  const [unlocks, overrides] = await Promise.all([readUnlocks(db, "PARTNER", partner.id), readOverrides(db)]);
  const unrevoked = new Set(unlocks.filter((unlock) => !unlock.revokedAt).map((unlock) => unlock.achievementId));
  const definitions = new Map(effectiveCatalog("PARTNER", overrides).map((definition) => [definition.id, definition]));
  return ids.slice(0, 12).flatMap((id) => {
    const badge = definitions.get(id);
    return badge?.active && !badge.private && unrevoked.has(id)
      ? [{ id, icon: badge.icon, title: badge.title, rarity: badge.rarity }]
      : [];
  });
}

// ---------- presence & easter egg (forward-only events) ----------

const GHOST_DAYS = 180;

/** Updates last_seen (once an hour) and records a return after ≥180 days of absence measured by Legacy. */
export async function touchPresence(db: PrismaClient, owner: { ownerType: OwnerType; ownerId: string }, now = new Date()): Promise<void> {
  const profile = await readProfile(db, owner.ownerType, owner.ownerId);
  const last = profile?.lastSeenAt ?? null;
  if (last && now.getTime() - last.getTime() < 3_600_000) return;
  if (last && now.getTime() - last.getTime() >= GHOST_DAYS * 86_400_000) {
    await recordEvent(db, { ...owner, key: "ghost_return", dedupKey: `ghost:${owner.ownerType}:${owner.ownerId}:${now.toISOString().slice(0, 10)}`, at: now });
  }
  await db.$executeRaw`
    INSERT INTO icecream.legacy_profiles (owner_type, owner_id, last_seen_at) VALUES (${owner.ownerType}, ${owner.ownerId}::uuid, ${now})
    ON CONFLICT (owner_type, owner_id) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at`;
}

export async function recordEasterEgg(db: PrismaClient, ownerId: string): Promise<boolean> {
  return recordEvent(db, { ownerType: "ARTIST", ownerId, key: "easter_egg", dedupKey: `easter_egg:ARTIST:${ownerId}` });
}

/** A finished snippet: one per release and fragment start, however many formats were rendered. */
export async function recordSnippetMade(db: PrismaClient, userId: string, releaseId: string | null, clipStart: number): Promise<boolean> {
  const fragment = Math.max(0, Math.round(clipStart));
  return recordEvent(db, { ownerType: "ARTIST", ownerId: userId, key: "snippet_made", dedupKey: `snippet:${userId}:${releaseId ?? "file"}:${fragment}` });
}

export async function recordReleaseCheckPassed(db: PrismaClient, userId: string): Promise<void> {
  await recordEvent(db, { ownerType: "ARTIST", ownerId: userId, key: "release_check_passed", dedupKey: `release_check:${userId}` }).catch(() => false);
}
