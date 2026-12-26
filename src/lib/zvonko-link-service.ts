/**
 * The Zvonko smart link an admin pastes on approval (or later): its store links fill the release's smart link,
 * the nightly job re-reads it for a week after the release date (or after the link was added, if later) until the
 * main stores are filled, and the artist hears about the release once it is out. After that week only a manual
 * refresh («Обновить ссылки», «Найти мои релизы») reads it again.
 * Stored in release.roles.zvonkoLink, no table of its own. Links the artist set or hid are never touched.
 */
import { releaseDayForLink, releaseLiveDate } from "@/lib/release-live-date";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { retryPrismaSerializationConflict } from "@/lib/prisma-errors";
import { sendReleaseLinksNotice } from "@/lib/release-links-notice";
import { normalizeSmartLinkUpc } from "@/lib/smart-link-autofill";
import { SMART_LINK_PRIMARY_PLATFORM_CATALOG } from "@/lib/smart-link-platforms";
import { getSmartLinkReleaseMoment, isSmartLinkPrerelease } from "@/lib/smart-link-release-date";
import { readReleasePlatformLinks, saveDiscoveredPlatformLinks } from "@/lib/smart-link-service";
import { fetchZvonkoSmartLink, parseZvonkoLinkUrl, type ZvonkoSmartLinkPage } from "@/lib/zvonko-smart-link";

const ROLES_KEY = "zvonkoLink";
/** How long the nightly job keeps re-reading a Zvonko page after the release date (or the day it was added). */
export const ZVONKO_RECHECK_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Pages read at once by the nightly job and a manual refresh of many releases. */
const READ_CONCURRENCY = 3;
/** A manual refresh of the whole discography reads at most this many pages (the route has 120 s). */
const MANUAL_REFRESH_LIMIT = 30;

export interface ZvonkoLinkState {
  url: string;
  code: string;
  addedAt: string;
  /** Last time the page was read, successfully or not. */
  checkedAt: string | null;
  /** Platforms the Zvonko page listed on the last successful read. */
  platforms: string[];
  error: string | null;
  /** When the artist got "Релиз появился на площадках" for this release. */
  announcedAt: string | null;
}

export type ZvonkoImportResult = { ok: true; added: string[]; found: string[] } | { ok: false; error: string };

export const ZVONKO_LINK_FORMAT_ERROR = "Это не ссылка Звонко. Нужна ссылка вида https://zvonko.link/2D3ECB6";
const ZVONKO_UNREADABLE_ERROR = "Страница Звонко не открылась или не читается, попробуем ещё раз ночью";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function readZvonkoLinkState(roles: unknown): ZvonkoLinkState | null {
  const raw = asRecord(asRecord(roles)?.[ROLES_KEY]);
  const url = asString(raw?.url);
  const code = asString(raw?.code);
  if (!raw || !url || !code) return null;
  return {
    url,
    code,
    addedAt: asString(raw.addedAt) ?? "",
    checkedAt: asString(raw.checkedAt),
    platforms: Array.isArray(raw.platforms) ? raw.platforms.filter((item): item is string => typeof item === "string") : [],
    error: asString(raw.error),
    announcedAt: asString(raw.announcedAt)
  };
}

/** Writes the Zvonko state on top of the release's current roles; `null` removes it. */
async function writeZvonkoLinkState(
  releaseId: string,
  update: (current: ZvonkoLinkState | null) => ZvonkoLinkState | null
): Promise<ZvonkoLinkState | null> {
  let saved: ZvonkoLinkState | null = null;
  await retryPrismaSerializationConflict(() =>
    prisma.$transaction(async (tx) => {
      const release = await tx.release.findUnique({ where: { id: releaseId }, select: { roles: true } });
      if (!release) return;
      const root = asRecord(release.roles) ? structuredClone(release.roles as Record<string, unknown>) : {};
      saved = update(readZvonkoLinkState(root));
      if (saved) root[ROLES_KEY] = saved;
      else delete root[ROLES_KEY];
      await tx.release.update({ where: { id: releaseId }, data: { roles: root as Prisma.InputJsonValue } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
  );
  return saved;
}

function upcMismatch(page: ZvonkoSmartLinkPage, releaseUpc: string | null | undefined): string | null {
  const ours = normalizeSmartLinkUpc(releaseUpc);
  if (!page.upc || !ours || page.upc === ours) return null;
  const what = [page.artist, page.title].filter(Boolean).join(" — ");
  return `Ссылка Звонко от другого релиза: там UPC ${page.upc}${what ? ` (${what})` : ""}, а у этого ${ours}`;
}

/**
 * Checks a pasted link before it is saved: the right format and, when Zvonko answers, the same UPC.
 * An unreachable page is not an error (the daily job reads it again); the page is returned for reuse.
 */
export async function checkZvonkoLink(
  url: string,
  releaseUpc: string | null | undefined
): Promise<{ ok: true; page: ZvonkoSmartLinkPage | null } | { ok: false; error: string }> {
  if (!parseZvonkoLinkUrl(url)) return { ok: false, error: ZVONKO_LINK_FORMAT_ERROR };
  const page = await fetchZvonkoSmartLink(url);
  const mismatch = page ? upcMismatch(page, releaseUpc) : null;
  return mismatch ? { ok: false, error: mismatch } : { ok: true, page };
}

/** Reads the release's Zvonko page and fills the smart link platforms that are still empty. */
export async function importZvonkoLinks(params: {
  releaseId: string;
  now?: Date;
  page?: ZvonkoSmartLinkPage | null;
}): Promise<ZvonkoImportResult> {
  const now = params.now ?? new Date();
  const release = await prisma.release.findUnique({ where: { id: params.releaseId }, select: { roles: true, upc: true } });
  const state = readZvonkoLinkState(release?.roles);
  if (!release || !state) return { ok: false, error: "У релиза нет ссылки Звонко" };

  const page = params.page ?? (await fetchZvonkoSmartLink(state.url));
  const error = page ? upcMismatch(page, release.upc) : ZVONKO_UNREADABLE_ERROR;
  if (!page || error) {
    await writeZvonkoLinkState(params.releaseId, (current) =>
      current && current.url === state.url ? { ...current, checkedAt: now.toISOString(), error } : current
    );
    return { ok: false, error: error ?? ZVONKO_UNREADABLE_ERROR };
  }

  const added = Object.keys(page.links).length > 0
    ? await saveDiscoveredPlatformLinks({ releaseId: params.releaseId, links: page.links })
    : [];
  if (added.length > 0) {
    // Those platforms are found now: drop "Это он?" questions and broken marks about them.
    await prisma.release_platform_matches.deleteMany({
      where: { release_id: params.releaseId, platform: { in: added }, status: { in: ["pending", "waiting", "broken"] } }
    });
  }
  const found = Object.keys(page.links);
  await writeZvonkoLinkState(params.releaseId, (current) =>
    current && current.url === state.url
      ? { ...current, checkedAt: now.toISOString(), platforms: found, error: null }
      : current
  );
  return { ok: true, added, found };
}

/**
 * Tells the artist the release is on the stores. A release with a Zvonko link is announced once, on or after
 * its release date, with every store it already has (links can be filled long before the date); later stores
 * and releases without Zvonko get a notice about the new platforms only. Returns whether a notice went out.
 */
export async function announceReleaseLinks(params: { releaseId: string; added: string[]; now?: Date }): Promise<boolean> {
  const now = params.now ?? new Date();
  const release = await prisma.release.findUnique({
    where: { id: params.releaseId },
    select: { id: true, userId: true, title: true, date: true, startDate: true, roles: true }
  });
  if (!release || isSmartLinkPrerelease(releaseDayForLink(release, now), now)) return false;
  const state = readZvonkoLinkState(release.roles);

  if (state && !state.announcedAt) {
    const live = Object.values(readReleasePlatformLinks(release.roles))
      .filter((item) => item.url && item.status === "live")
      .map((item) => item.code);
    if (live.length === 0) return false;
    await sendReleaseLinksNotice({ userId: release.userId, releaseId: release.id, title: release.title, platforms: live });
    await writeZvonkoLinkState(release.id, (current) => (current ? { ...current, announcedAt: now.toISOString() } : current));
    return true;
  }

  if (params.added.length === 0) return false;
  await sendReleaseLinksNotice({ userId: release.userId, releaseId: release.id, title: release.title, platforms: params.added });
  return true;
}

/**
 * Admin pastes (or clears, with an empty string) the Zvonko link of a release: saves it, fills the smart link
 * and announces the release if it is already out. A link of another release (UPC differs) is refused.
 */
export async function setReleaseZvonkoLink(params: {
  releaseId: string;
  url: string;
  now?: Date;
  /** The page already read by checkZvonkoLink, to avoid a second download. */
  page?: ZvonkoSmartLinkPage | null;
}): Promise<{ ok: true; state: ZvonkoLinkState | null; import: ZvonkoImportResult | null } | { ok: false; error: string }> {
  const now = params.now ?? new Date();
  const release = await prisma.release.findUnique({ where: { id: params.releaseId }, select: { upc: true } });
  if (!release) return { ok: false, error: "Релиз не найден" };

  if (!params.url.trim()) {
    await writeZvonkoLinkState(params.releaseId, () => null);
    return { ok: true, state: null, import: null };
  }
  const link = parseZvonkoLinkUrl(params.url);
  if (!link) return { ok: false, error: ZVONKO_LINK_FORMAT_ERROR };

  let page = params.page;
  if (page === undefined) {
    const check = await checkZvonkoLink(link.url, release.upc);
    if (!check.ok) return check;
    page = check.page;
  }

  await writeZvonkoLinkState(params.releaseId, (current) => ({
    url: link.url,
    code: link.code,
    addedAt: current?.url === link.url ? current.addedAt : now.toISOString(),
    checkedAt: current?.url === link.url ? current.checkedAt : null,
    platforms: current?.url === link.url ? current.platforms : [],
    error: null,
    // Re-pasting the link must not announce the release a second time.
    announcedAt: current?.announcedAt ?? null
  }));
  const result = await importZvonkoLinks({ releaseId: params.releaseId, now, page });
  await announceReleaseLinks({ releaseId: params.releaseId, added: result.ok ? result.added : [], now });

  const fresh = await prisma.release.findUnique({ where: { id: params.releaseId }, select: { roles: true } });
  return { ok: true, state: readZvonkoLinkState(fresh?.roles), import: result };
}

async function forEachLimited<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await worker(item);
      }
    })
  );
}

/** The main stores (Яндекс, VK, Звук, Spotify, Apple Music) all have a link or were hidden by the artist. */
export function hasAllPrimaryPlatformLinks(roles: unknown): boolean {
  const links = readReleasePlatformLinks(roles);
  return SMART_LINK_PRIMARY_PLATFORM_CATALOG.every(({ code }) => {
    const item = links[code];
    return !item || Boolean(item.url) || item.status === "hidden";
  });
}

/** Last moment the nightly job reads this link: a week after the release date or after the link was added. */
export function zvonkoRecheckUntil(state: ZvonkoLinkState, releaseDate: Date): Date {
  const releaseMoment = getSmartLinkReleaseMoment(toIsoDate(releaseDate)).getTime();
  const added = Date.parse(state.addedAt);
  const start = Number.isFinite(added) ? Math.max(added, releaseMoment) : releaseMoment;
  return new Date(start + ZVONKO_RECHECK_DAYS * DAY_MS);
}

/**
 * Re-reads the Zvonko pages of these releases (manual refresh); returns the platforms added per release with
 * a link. `skipFull` leaves out releases whose main stores are already filled, `limit` caps the pages read.
 */
export async function refreshZvonkoLinks(
  releaseIds: string[],
  options: { now?: Date; skipFull?: boolean; limit?: number } = {}
): Promise<Map<string, string[]>> {
  const now = options.now ?? new Date();
  const added = new Map<string, string[]>();
  if (releaseIds.length === 0) return added;
  const releases = await prisma.release.findMany({
    where: { id: { in: releaseIds } },
    select: { id: true, roles: true },
    orderBy: { date: "desc" }
  });
  const due = releases
    .filter((release) => readZvonkoLinkState(release.roles))
    .filter((release) => !options.skipFull || !hasAllPrimaryPlatformLinks(release.roles))
    .slice(0, options.limit ?? releases.length);
  await forEachLimited(due, READ_CONCURRENCY, async (release) => {
    const result = await importZvonkoLinks({ releaseId: release.id, now });
    added.set(release.id, result.ok ? result.added : []);
  });
  return added;
}

/** Manual refresh of the whole discography: releases still missing main stores, newest first. */
export function refreshOwnerZvonkoLinks(releaseIds: string[], now: Date = new Date()): Promise<Map<string, string[]>> {
  return refreshZvonkoLinks(releaseIds, { now, skipFull: true, limit: MANUAL_REFRESH_LIMIT });
}

/**
 * Nightly job (00:00 Moscow): every release with a Zvonko link, no matter whose. A page is read while its week
 * lasts and the main stores are not all filled; the artist is told once the release is out.
 */
export async function runZvonkoLinkJob(now: Date = new Date()): Promise<{
  linked: number;
  read: number;
  releasesWithNewLinks: number;
  announced: number;
}> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM icecream."release" WHERE roles -> 'zvonkoLink' IS NOT NULL
  `;
  if (rows.length === 0) return { linked: 0, read: 0, releasesWithNewLinks: 0, announced: 0 };
  const releases = await prisma.release.findMany({
    where: { id: { in: rows.map((row) => row.id) } },
    select: { id: true, date: true, startDate: true, roles: true }
  });

  // Within the week: announce even when nothing is read (links found on approval, release date came today).
  const inWindow = releases.filter((release) => {
    const state = readZvonkoLinkState(release.roles);
    return state && now.getTime() <= zvonkoRecheckUntil(state, releaseLiveDate(release)).getTime();
  });
  const toRead = inWindow.filter((release) => !hasAllPrimaryPlatformLinks(release.roles));

  const added = new Map<string, string[]>();
  await forEachLimited(toRead, READ_CONCURRENCY, async (release) => {
    try {
      const result = await importZvonkoLinks({ releaseId: release.id, now });
      added.set(release.id, result.ok ? result.added : []);
    } catch (error) {
      console.error("[zvonko-links] read failed for release", release.id, error);
    }
  });

  let announced = 0;
  for (const release of inWindow) {
    try {
      if (await announceReleaseLinks({ releaseId: release.id, added: added.get(release.id) ?? [], now })) announced += 1;
    } catch (error) {
      console.error("[zvonko-links] notice failed for release", release.id, error);
    }
  }
  const releasesWithNewLinks = Array.from(added.values()).filter((list) => list.length > 0).length;
  return { linked: releases.length, read: toRead.length, releasesWithNewLinks, announced };
}
