/**
 * Artists of a label: the label's releases grouped by their first main artist (stage name), with the
 * artist's streams, releases and a page of its own in the partner cabinet.
 *
 * The label tidies the list itself: it merges several spellings into one artist, sets the name and
 * photo to show, and shares a read-only summary with the artist by a private link
 * (<slug>.icecreammusic.net/artist/<token>) that it can revoke. The summary has no money in it.
 *
 * Nothing about the releases changes: merges, names and photos only decide how the cabinet groups
 * them. They live in platform_settings: "partner_artists:<partner id>" for the label's settings and
 * "partner_artist_share:<token>" for each shared link.
 */
import type { Prisma, PrismaClient } from "@prisma/client";

import { getAnalyticsOverview, listAnalyticsReleases } from "@/lib/analytics-query-service";
import { partnerHostFor, type PartnerAccount } from "@/lib/partner-account";
import { primaryArtistName } from "@/lib/partner-artist-name";
import { partnerShortUrlsFor } from "@/lib/partner-short-links";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { normalizeReleaseCoverUrl } from "@/lib/release-cover";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { isMergedResubmissionCopy } from "@/lib/release-timeline";

type Db = PrismaClient | Prisma.TransactionClient;

export type ArtistReleaseStatus = "approved" | "moderation" | "changes" | "draft";

export interface PartnerArtistSettings {
  /** Spelling key → the artist key it is merged into. */
  merges: Record<string, string>;
  /** Artist key → what the label set: the name to show and a photo. */
  profiles: Record<string, { name?: string; photoUrl?: string }>;
  /** Artist key → token of its shared summary. */
  shares: Record<string, string>;
}

export interface PartnerArtistRelease {
  id: string;
  title: string;
  coverUrl: string | null;
  date: string;
  status: ArtistReleaseStatus;
  streams30d: number;
  shortUrl: string | null;
}

export interface PartnerArtist {
  key: string;
  name: string;
  /** The label's photo of the artist, or the cover of the latest released release. */
  photoUrl: string | null;
  hasOwnPhoto: boolean;
  /** Spellings merged into this artist, as written on the releases. */
  spellings: string[];
  released: number;
  onModeration: number;
  streams30d: number;
  streamsChangePercent: number | null;
  shareToken: string | null;
  releases: PartnerArtistRelease[];
}

export interface PartnerArtistSuggestion {
  keys: [string, string];
  names: [string, string];
}

const SETTINGS_KEY = (partnerId: string) => `partner_artists:${partnerId}`;
const SHARE_KEY = (token: string) => `partner_artist_share:${token}`;
const NAME_MAX = 60;

export function artistKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/gu, " ");
}

/** "YUNG$HVED" and "yung $hved" compare equal; used to suggest merges. */
function looseKey(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

export function normalizeArtistSettings(value: unknown): PartnerArtistSettings {
  const source = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const record = (input: unknown) => (input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {});
  const merges: Record<string, string> = {};
  for (const [from, into] of Object.entries(record(source.merges))) {
    if (typeof into === "string" && into && into !== from) merges[from] = into;
  }
  const profiles: PartnerArtistSettings["profiles"] = {};
  for (const [key, raw] of Object.entries(record(source.profiles))) {
    const item = record(raw);
    const name = typeof item.name === "string" ? item.name.trim().slice(0, NAME_MAX) : "";
    const photoUrl = typeof item.photoUrl === "string" && /^(https:\/\/|\/api\/uploads\/)/u.test(item.photoUrl) ? item.photoUrl : "";
    if (name || photoUrl) profiles[key] = { ...(name ? { name } : {}), ...(photoUrl ? { photoUrl } : {}) };
  }
  const shares: Record<string, string> = {};
  for (const [key, token] of Object.entries(record(source.shares))) {
    if (typeof token === "string" && /^[a-z0-9]{16,40}$/u.test(token)) shares[key] = token;
  }
  return { merges, profiles, shares };
}

/** Follows merges to the artist a spelling belongs to (a chain a → b → c ends at c; loops stop). */
export function resolveArtistKey(settings: PartnerArtistSettings, key: string): string {
  let current = key;
  const seen = new Set<string>();
  while (settings.merges[current] && !seen.has(current)) {
    seen.add(current);
    current = settings.merges[current];
  }
  return current;
}

export async function readArtistSettings(db: Db, partnerId: string): Promise<PartnerArtistSettings> {
  const row = await db.platform_settings
    .findUnique({ where: { key: SETTINGS_KEY(partnerId) }, select: { value_json: true } })
    .catch(() => null);
  return normalizeArtistSettings(row?.value_json);
}

async function writeArtistSettings(db: Db, partnerId: string, userId: string, settings: PartnerArtistSettings) {
  const json = settings as unknown as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: SETTINGS_KEY(partnerId) },
    create: { id: globalThis.crypto.randomUUID(), key: SETTINGS_KEY(partnerId), value_json: json, updated_by_id: userId },
    update: { value_json: json, updated_by_id: userId }
  });
}

function releaseStatus(status: string, roles: unknown): ArtistReleaseStatus {
  const lifecycle = getReleaseLifecycleStatus(status as never, roles);
  if (lifecycle === "approved" || lifecycle === "dsp_confirmed") return "approved";
  if (lifecycle === "moderation" || lifecycle === "pending_verification") return "moderation";
  if (lifecycle === "changes_required") return "changes";
  return "draft";
}

/** The performer as written: the release field, or what the wizard saved when that field is empty. */
function performerOf(performer: string | null, roles: unknown): string | null {
  if (performer && performer.trim() && performer.trim().toLowerCase() !== "null") return performer;
  const roleRecord = roles && typeof roles === "object" ? (roles as Record<string, unknown>) : null;
  const submission = roleRecord?.submissionData;
  const fromWizard = submission && typeof submission === "object" ? (submission as Record<string, unknown>).performer : null;
  return typeof fromWizard === "string" && fromWizard.trim() ? fromWizard : null;
}

function changePercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/**
 * Every artist of the label with something sent to moderation (drafts alone do not make an artist),
 * most streamed first, plus pairs of artists that look like one person written two ways.
 */
export async function loadPartnerArtists(
  db: PrismaClient,
  partner: PartnerAccount
): Promise<{ artists: PartnerArtist[]; suggestions: PartnerArtistSuggestion[]; settings: PartnerArtistSettings }> {
  const [settings, releases, streams] = await Promise.all([
    readArtistSettings(db, partner.id),
    db.release.findMany({
      where: { userId: partner.userId },
      select: { id: true, title: true, performer: true, status: true, date: true, roles: true, preview: true },
      orderBy: { date: "desc" }
    }),
    listAnalyticsReleases(db, { user_id: partner.userId, days: 30 }).catch(() => [])
  ]);
  const streamsByRelease = new Map(streams.map((item) => [item.release_id, item]));

  const visible = releases.filter((release) => !isReleaseHiddenFromCabinet(release.roles) && !isMergedResubmissionCopy(release.roles));
  const shortUrls = await partnerShortUrlsFor(
    db,
    partner,
    visible.filter((release) => releaseStatus(String(release.status), release.roles) === "approved").map((release) => release.id)
  ).catch(() => new Map<string, string>());

  const groups = new Map<string, { spellings: Set<string>; firstName: string; items: PartnerArtistRelease[]; previous: number }>();
  for (const release of visible) {
    const spelling = primaryArtistName(performerOf(release.performer, release.roles));
    const key = resolveArtistKey(settings, artistKey(spelling));
    const group = groups.get(key) ?? { spellings: new Set<string>(), firstName: spelling, items: [], previous: 0 };
    group.spellings.add(spelling);
    const status = releaseStatus(String(release.status), release.roles);
    const stat = streamsByRelease.get(release.id);
    const current = status === "approved" ? stat?.streams ?? 0 : 0;
    if (current > 0 && stat?.changePercent !== null && stat?.changePercent !== undefined && stat.changePercent > -100) {
      group.previous += current / (1 + stat.changePercent / 100);
    }
    group.items.push({
      id: release.id,
      title: release.title || "Без названия",
      coverUrl: normalizeReleaseCoverUrl(release.preview, release.id),
      date: release.date.toISOString().slice(0, 10),
      status,
      streams30d: current,
      shortUrl: shortUrls.get(release.id) ?? null
    });
    groups.set(key, group);
  }

  const artists: PartnerArtist[] = [];
  for (const [key, group] of groups) {
    const sent = group.items.filter((item) => item.status !== "draft");
    if (sent.length === 0) continue;
    const profile = settings.profiles[key] ?? {};
    const released = group.items.filter((item) => item.status === "approved");
    const streams30d = released.reduce((sum, item) => sum + item.streams30d, 0);
    // The key's own spelling names the artist; a merged-away key never is the group key.
    const ownSpelling = [...group.spellings].find((spelling) => artistKey(spelling) === key) ?? group.firstName;
    artists.push({
      key,
      name: profile.name || ownSpelling,
      photoUrl: profile.photoUrl || released.find((item) => item.coverUrl)?.coverUrl || sent.find((item) => item.coverUrl)?.coverUrl || null,
      hasOwnPhoto: Boolean(profile.photoUrl),
      spellings: [...group.spellings],
      released: released.length,
      onModeration: group.items.filter((item) => item.status === "moderation").length,
      streams30d,
      streamsChangePercent: changePercent(streams30d, Math.round(group.previous)),
      shareToken: settings.shares[key] ?? null,
      releases: group.items
    });
  }
  artists.sort((a, b) => b.streams30d - a.streams30d || b.released - a.released || a.name.localeCompare(b.name, "ru"));

  const suggestions: PartnerArtistSuggestion[] = [];
  for (let i = 0; i < artists.length; i += 1) {
    for (let j = i + 1; j < artists.length; j += 1) {
      const a = looseKey(artists[i].name);
      const b = looseKey(artists[j].name);
      if (a.length < 3 || b.length < 3) continue;
      if (a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a)))) {
        suggestions.push({ keys: [artists[i].key, artists[j].key], names: [artists[i].name, artists[j].name] });
      }
    }
  }
  return { artists, suggestions: suggestions.slice(0, 5), settings };
}

export interface PartnerArtistDetails {
  artist: PartnerArtist;
  /** Every artist of the label, for «это тот же артист, что и…». */
  others: Array<{ key: string; name: string }>;
  streams7d: number;
  streams90d: number;
  daily: Array<{ date: string; streams: number }>;
  platforms: Array<{ platform: string; streams: number; sharePercent: number }>;
}

/** One artist's page: 7/30/90-day streams, the daily chart and the platforms of its released releases. */
export async function loadPartnerArtistDetails(db: PrismaClient, partner: PartnerAccount, key: string): Promise<PartnerArtistDetails | null> {
  const { artists, settings } = await loadPartnerArtists(db, partner);
  // An old link to a spelling that was merged away opens the artist it went into.
  const resolved = resolveArtistKey(settings, artistKey(key));
  const artist = artists.find((item) => item.key === resolved);
  if (!artist) return null;
  const releasedIds = new Set(artist.releases.filter((item) => item.status === "approved").map((item) => item.id));
  const [week, quarter] = await Promise.all([
    listAnalyticsReleases(db, { user_id: partner.userId, days: 7 }).catch(() => []),
    listAnalyticsReleases(db, { user_id: partner.userId, days: 90 }).catch(() => [])
  ]);
  const sum = (items: Array<{ release_id: string; streams: number }>) =>
    items.filter((item) => releasedIds.has(item.release_id)).reduce((total, item) => total + item.streams, 0);

  // The chart and the platforms are summed over the artist's most streamed releases.
  const top = artist.releases.filter((item) => item.status === "approved").sort((a, b) => b.streams30d - a.streams30d).slice(0, 25);
  const overviews = await Promise.all(
    top.map((item) => getAnalyticsOverview(db, { user_id: partner.userId, release_id: item.id, days: 30 }).catch(() => null))
  );
  const daily = new Map<string, number>();
  const platforms = new Map<string, number>();
  for (const overview of overviews) {
    if (!overview) continue;
    for (const point of overview.chart) daily.set(point.date, (daily.get(point.date) ?? 0) + point.streams);
    for (const item of overview.platformsBreakdown) platforms.set(item.platform, (platforms.get(item.platform) ?? 0) + item.streams);
  }
  const platformTotal = [...platforms.values()].reduce((total, value) => total + value, 0);
  return {
    artist,
    others: artists.map((item) => ({ key: item.key, name: item.name })),
    streams7d: sum(week),
    streams90d: sum(quarter),
    daily: [...daily.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, streams]) => ({ date, streams })),
    platforms: [...platforms.entries()]
      .filter(([, streams]) => streams > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([platform, streams]) => ({ platform, streams, sharePercent: platformTotal ? Math.round((streams / platformTotal) * 100) : 0 }))
  };
}

// ---------- changes by the label ----------

export class PartnerArtistError extends Error {}

export async function mergePartnerArtists(db: Db, params: { partnerId: string; userId: string; from: string; into: string }) {
  const settings = await readArtistSettings(db, params.partnerId);
  const from = resolveArtistKey(settings, params.from);
  const into = resolveArtistKey(settings, params.into);
  if (!from || !into || from === into) throw new PartnerArtistError("Выберите двух разных артистов.");
  settings.merges[from] = into;
  // The merged-away artist's name, photo and shared link go with it.
  if (settings.profiles[from] && !settings.profiles[into]) settings.profiles[into] = settings.profiles[from];
  delete settings.profiles[from];
  if (settings.shares[from]) {
    await db.platform_settings.deleteMany({ where: { key: SHARE_KEY(settings.shares[from]) } });
    delete settings.shares[from];
  }
  await writeArtistSettings(db, params.partnerId, params.userId, settings);
}

/** Splits every spelling merged into this artist back out. */
export async function unmergePartnerArtist(db: Db, params: { partnerId: string; userId: string; key: string }) {
  const settings = await readArtistSettings(db, params.partnerId);
  for (const [from] of Object.entries(settings.merges)) {
    if (resolveArtistKey(settings, from) === params.key) delete settings.merges[from];
  }
  await writeArtistSettings(db, params.partnerId, params.userId, settings);
}

export async function updatePartnerArtistProfile(
  db: Db,
  params: { partnerId: string; userId: string; key: string; name?: unknown; photoUrl?: unknown }
) {
  const settings = await readArtistSettings(db, params.partnerId);
  const current = settings.profiles[params.key] ?? {};
  const next = normalizeArtistSettings({
    profiles: {
      [params.key]: {
        name: params.name === undefined ? current.name : params.name,
        photoUrl: params.photoUrl === undefined ? current.photoUrl : params.photoUrl
      }
    }
  }).profiles[params.key];
  if (next) settings.profiles[params.key] = next;
  else delete settings.profiles[params.key];
  await writeArtistSettings(db, params.partnerId, params.userId, settings);
}

function newToken(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0")).join("").slice(0, 20);
}

export function partnerArtistShareUrl(partnerSlug: string, token: string): string {
  return `https://${partnerHostFor(partnerSlug)}/artist/${token}`;
}

/** The artist's private summary link; an existing one is kept. */
export async function sharePartnerArtist(db: Db, params: { partnerId: string; userId: string; key: string }): Promise<string> {
  const settings = await readArtistSettings(db, params.partnerId);
  const existing = settings.shares[params.key];
  if (existing) return existing;
  const token = newToken();
  settings.shares[params.key] = token;
  await db.platform_settings.create({
    data: {
      id: globalThis.crypto.randomUUID(),
      key: SHARE_KEY(token),
      value_json: { partnerId: params.partnerId, artistKey: params.key, createdAt: new Date().toISOString() },
      updated_by_id: params.userId
    }
  });
  await writeArtistSettings(db, params.partnerId, params.userId, settings);
  return token;
}

export async function revokePartnerArtistShare(db: Db, params: { partnerId: string; userId: string; key: string }) {
  const settings = await readArtistSettings(db, params.partnerId);
  const token = settings.shares[params.key];
  if (!token) return;
  await db.platform_settings.deleteMany({ where: { key: SHARE_KEY(token) } });
  delete settings.shares[params.key];
  await writeArtistSettings(db, params.partnerId, params.userId, settings);
}

/** Who a shared link belongs to; null once revoked. */
export async function readPartnerArtistShare(db: Db, token: string): Promise<{ partnerId: string; artistKey: string } | null> {
  if (!/^[a-z0-9]{16,40}$/u.test(token)) return null;
  const row = await db.platform_settings.findUnique({ where: { key: SHARE_KEY(token) }, select: { value_json: true } }).catch(() => null);
  const value = row?.value_json && typeof row.value_json === "object" ? (row.value_json as Record<string, unknown>) : null;
  if (!value || typeof value.partnerId !== "string" || typeof value.artistKey !== "string") return null;
  return { partnerId: value.partnerId, artistKey: value.artistKey };
}
