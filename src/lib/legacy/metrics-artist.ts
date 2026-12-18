/**
 * Artist facts: a handful of aggregated queries per artist (no N+1), then pure derivation.
 * A metric missing from the facts means "source unavailable" — the engine shows it as unknown, never 0.
 */
import { Prisma } from "@prisma/client";

import { collectCatalogStreams } from "./catalog-streams";
import { OWN_LABEL } from "./unlocks";
import { asDate, asRecord, num, optional, type LegacyDb } from "./db";
import { countVerifiedPlatforms, isOriginalLegacyRelease, releasePublicationJoin } from "./publication";
import { normalizeCountry, regionOf, type Region } from "./regions";
import {
  bestPeriodMetric,
  completedMonths,
  completedWeeks,
  countMetric,
  cumulativeMetric,
  flagMetric,
  growthStreakMetric,
  maxGapMetric,
  maxInMonthMetric,
  monthEnd,
  monthGrowthMetric,
  quarterStreakMetric,
  streakMetric,
  tenureMetric,
  weekRecordMetric,
  type DayPoint
} from "./series";
import type { Facts, MetricValue } from "./types";

export interface ArtistReleaseRow {
  id: string;
  title: string;
  type: "single" | "ep" | "album";
  upc: string | null;
  status: string;
  confirmed: boolean;
  publicationVerified: boolean;
  startDate: Date;
  feat: string | null;
  performer: string | null;
  roles: unknown;
  moderationStartedAt: Date | null;
  moderationReturnedAt: Date | null;
  trackCount: number;
}

export interface ArtistTrackRow {
  id: string;
  title?: string;
  releaseId: string;
  isrc: string | null;
  hasText: boolean;
  hasTtml: boolean;
  persons: Array<{ name: string; role: string }>;
}

export interface ArtistRaw {
  catalogStreams?: MetricValue | null;
  user: { emailVerified: Date | null; hasAvatar: boolean; hasCountry: boolean; hasLink: boolean } | null;
  releases: ArtistReleaseRow[];
  tracks: ArtistTrackRow[];
  streamDays: DayPoint[] | null;
  releaseStreams?: Array<{ releaseId: string; streams: number }> | null;
  countryStreams: Array<{ country: string; streams: number }> | null;
  trackMonths: Array<{ isrc: string; releaseId: string; month: string; streams: number }> | null;
  royaltyDays: Array<{ day: Date; amount: number }> | null;
  paidPayouts: Date[] | null;
  smartLinkReleaseIds: string[] | null;
  smartLinkVisitors: number | null;
  telegramLinkedAt: Date | null | undefined;
  pitches: Date[] | null;
  placements: Date[] | null;
  /** Each playlist the artist got into, first time: placements are added by ICECREAMMUSIC editors. */
  editorialPlaylists: Date[] | null;
  platformMatches: Array<{ releaseId: string; count: number }> | null;
  clientProjects: Array<{ partnerId: string; completedAt: Date | null; releaseId: string | null }> | null;
  events: Map<string, Date[]>;
}

const PERFORMER_ROLES = new Set(["исполнитель", "feat.", "feat", "соисполнитель"]);

function timelineOf(roles: unknown): Record<string, Date | null> {
  const timeline = asRecord(asRecord(roles)?.timeline) ?? {};
  return {
    createdAt: asDate(timeline.createdAt),
    submittedAt: asDate(timeline.submittedAt),
    approvedAt: asDate(timeline.approvedAt),
    rejectedAt: asDate(timeline.rejectedAt),
    changesRequestedAt: asDate(timeline.changesRequestedAt)
  };
}

const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/gu, " ");

/**
 * The artist's own names: the first name in the performer field of each release (the main artist,
 * aliases included), plus, from 3 releases on, a name that stands on more than half of them. A guest written in
 * the performer field («Алекс Вейв, Гость») is not an own name, so the track counts as a collaboration.
 */
export function artistOwnNames(performers: Array<string | null>): Set<string> {
  const own = new Set<string>();
  const seen = new Map<string, number>();
  for (const performer of performers) {
    const names = [...new Set(splitNames(performer).map(norm))];
    if (names[0]) own.add(names[0]);
    for (const name of names) seen.set(name, (seen.get(name) ?? 0) + 1);
  }
  // A permanent duo shows up on almost every release; with few releases a guest could look the same.
  if (performers.length >= 3) for (const [name, count] of seen) if (count * 2 > performers.length) own.add(name);
  return own;
}

function splitNames(value: string | null): string[] {
  return (value ?? "")
    .split(/[,;&]|\sfeat\.?\s|\sx\s|\s×\s/iu)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function isReleased(release: ArtistReleaseRow, now: Date): boolean {
  return release.status === "approved" && release.confirmed && release.publicationVerified
    && release.startDate.getTime() <= now.getTime() && isOriginalLegacyRelease(release);
}

/** Released releases, one per UPC (a resubmitted copy is the same release, an update is not a new one). */
export function uniqueReleased(releases: ArtistReleaseRow[], now: Date): ArtistReleaseRow[] {
  const byKey = new Map<string, ArtistReleaseRow>();
  for (const release of releases) {
    if (!isReleased(release, now)) continue;
    const key = release.upc?.trim() ? `upc:${release.upc.trim()}` : `id:${release.id}`;
    const existing = byKey.get(key);
    if (!existing || release.startDate < existing.startDate) byKey.set(key, release);
  }
  return [...byKey.values()].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
}

/** Count whose dates are known only for some items: the first date is trusted only if every item has one. */
function datedCount(dates: Array<Date | null>): MetricValue {
  const known = dates.filter(Boolean) as Date[];
  if (known.length === dates.length) return countMetric(known);
  return { value: dates.length, reachedAt: () => null };
}

export function buildArtistFacts(raw: ArtistRaw, now: Date): Facts {
  const facts: Facts = new Map();
  const set = (key: string, value: MetricValue | null | undefined) => {
    if (value) facts.set(key, value);
  };

  set(OWN_LABEL.metric, raw.catalogStreams);

  // --- account and profile
  if (raw.user) {
    set("account.exists", flagMetric(true, null));
    set("profile.complete", flagMetric(raw.user.hasAvatar && raw.user.hasCountry && raw.user.hasLink));
  }

  // --- releases
  const all = raw.releases.filter(isOriginalLegacyRelease);
  const released = uniqueReleased(raw.releases, now);
  const releasedIds = new Set(released.map((release) => release.id));
  const releasedDates = released.map((release) => release.startDate);
  const timelines = new Map(all.map((release) => [release.id, timelineOf(release.roles)]));

  const createdDates = all.map((release) => timelines.get(release.id)?.createdAt ?? null);
  set("releases.any", datedCount(createdDates));

  const submitted = all.filter((release) => {
    const timeline = timelines.get(release.id)!;
    return Boolean(timeline.submittedAt || release.moderationStartedAt || release.status === "approved" || release.status === "rejected");
  });
  set("releases.submitted", datedCount(submitted.map((release) => timelines.get(release.id)!.submittedAt ?? release.moderationStartedAt)));
  const approved = all.filter((release) => release.status === "approved" && release.confirmed);
  set("releases.approved", datedCount(approved.map((release) => timelines.get(release.id)!.approvedAt)));
  set("releases.released", countMetric(releasedDates));
  set("released.singles", countMetric(released.filter((release) => release.type === "single").map((release) => release.startDate)));
  set("released.eps", countMetric(released.filter((release) => release.type === "ep").map((release) => release.startDate)));
  set("released.albums", countMetric(released.filter((release) => release.type === "album").map((release) => release.startDate)));
  set("released.max_in_month", maxInMonthMetric(releasedDates));
  set("released.max_album_tracks", bestPeriodMetric(released.filter((release) => release.type === "album").map((release) => ({ end: release.startDate, value: release.trackCount }))));
  set("releases.max_gap_days", maxGapMetric(releasedDates));
  set("releases.quarter_streak", quarterStreakMetric(releasedDates));
  const jan1 = released.filter((release) => release.startDate.getUTCMonth() === 0 && release.startDate.getUTCDate() === 1);
  set("releases.jan1", countMetric(jan1.map((release) => release.startDate)));

  // Released without being sent back: no return stamp and no changes/rejection in its timeline.
  const cleanFlags = released.map((release) => {
    const timeline = timelines.get(release.id)!;
    return { at: release.startDate, ok: !release.moderationReturnedAt && !timeline.changesRequestedAt && !timeline.rejectedAt };
  });
  set("releases.clean", countMetric(cleanFlags.filter((flag) => flag.ok).map((flag) => flag.at)));
  set("releases.clean_streak", streakMetric(cleanFlags));

  // --- tracks of released releases
  const releaseById = new Map(released.map((release) => [release.id, release]));
  const releasedTracks = raw.tracks.filter((track) => releasedIds.has(track.releaseId));
  const uniqueTrackKeys = new Map<string, Date>();
  for (const track of releasedTracks) {
    const key = track.isrc?.trim() ? `isrc:${track.isrc.trim().toUpperCase()}` : `id:${track.id}`;
    const at = releaseById.get(track.releaseId)!.startDate;
    if (!uniqueTrackKeys.has(key) || uniqueTrackKeys.get(key)! > at) uniqueTrackKeys.set(key, at);
  }
  set("tracks.unique_released", countMetric([...uniqueTrackKeys.values()]));
  // Lyrics count on any of the artist's tracks that went to moderation (text attached to the release).
  const submittedIds = new Set(submitted.map((release) => release.id));
  const lyricTracks = raw.tracks.filter((track) => submittedIds.has(track.releaseId));
  set("lyrics.tracks", { value: lyricTracks.filter((track) => track.hasText || track.hasTtml).length, reachedAt: () => null });
  set("ttml.tracks", { value: new Set(lyricTracks.filter((track) => track.hasTtml).map((track) => track.isrc ?? track.id)).size, reachedAt: () => null });

  // --- collaborations (performer names on released tracks; the artist's own names are not collaborators)
  const ownNames = artistOwnNames(released.map((release) => release.performer));
  const collabDates: Date[] = [];
  const collaborators = new Map<string, Date>();
  let maxPerformers = 0;
  let maxPerformersAt: Date | null = null;
  for (const track of releasedTracks) {
    const release = releaseById.get(track.releaseId)!;
    const names = new Set<string>();
    for (const person of track.persons) if (PERFORMER_ROLES.has(norm(person.role)) && person.name.trim()) names.add(norm(person.name));
    for (const name of splitNames(release.performer)) names.add(norm(name));
    for (const name of splitNames(release.feat)) names.add(norm(name));
    if (names.size > maxPerformers) {
      maxPerformers = names.size;
      maxPerformersAt = release.startDate;
    }
    const others = [...names].filter((name) => !ownNames.has(name));
    if (others.length > 0) {
      collabDates.push(release.startDate);
      for (const name of others) if (!collaborators.has(name) || collaborators.get(name)! > release.startDate) collaborators.set(name, release.startDate);
    }
  }
  set("collab.tracks", countMetric(collabDates));
  set("collab.artists", countMetric([...collaborators.values()]));
  set("collab.max_performers", { value: maxPerformers, reachedAt: () => maxPerformersAt });

  // --- streams
  if (raw.streamDays) {
    const days = raw.streamDays;
    set("streams.total", cumulativeMetric(days.map((point) => ({ at: point.day, amount: point.streams }))));
    const months = completedMonths(days, now);
    const weeks = completedWeeks(days, now);
    set("streams.best_month", bestPeriodMetric(months.map((month) => ({ end: monthEnd(month.key), value: month.streams }))));
    set("streams.best_week", bestPeriodMetric(weeks.map((week) => ({ end: week.end, value: week.streams }))));
    set("growth.month25", monthGrowthMetric(months, 1.25, 500));
    set("growth.month_x2", monthGrowthMetric(months, 2, 1000));
    set("growth.month_x3", monthGrowthMetric(months, 3, 1000));
    set("growth.streak500", growthStreakMetric(months, 500));
    set("growth.streak1000", growthStreakMetric(months, 1000));
    set("growth.week_record", weekRecordMetric(weeks, 1000));
  }

  if (raw.trackMonths) {
    const totals = new Map<string, number>();
    const currentMonth = now.toISOString().slice(0, 7);
    let oldMonthMax = 0;
    let oldMonthAt: Array<{ end: Date; value: number }> = [];
    for (const row of raw.trackMonths) {
      totals.set(row.isrc, (totals.get(row.isrc) ?? 0) + row.streams);
      const release = releaseById.get(row.releaseId);
      if (!release || row.month >= currentMonth) continue;
      const monthStart = new Date(`${row.month}-01T00:00:00Z`);
      if (monthStart.getTime() - release.startDate.getTime() >= 180 * 86_400_000) {
        oldMonthMax = Math.max(oldMonthMax, row.streams);
        oldMonthAt.push({ end: monthEnd(row.month), value: row.streams });
      }
    }
    oldMonthAt = oldMonthAt.sort((a, b) => a.end.getTime() - b.end.getTime());
    const values = [...totals.values()];
    set("streams.track_max", { value: Math.max(0, ...values), reachedAt: () => null });
    set("tracks.over_100k", { value: values.filter((value) => value >= 100_000).length, reachedAt: () => null });
    set("tracks.old_month_max", { value: oldMonthMax, reachedAt: (target) => oldMonthAt.find((item) => item.value >= target)?.end ?? null });
  }

  // --- geography
  if (raw.countryStreams) {
    const byCountry = new Map<string, number>();
    for (const row of raw.countryStreams) {
      const code = normalizeCountry(row.country);
      if (code) byCountry.set(code, (byCountry.get(code) ?? 0) + row.streams);
    }
    const byRegion = new Map<Region, number>();
    for (const [code, streams] of byCountry) {
      const region = regionOf(code);
      if (region) byRegion.set(region, (byRegion.get(region) ?? 0) + streams);
    }
    const over100 = [...byCountry.entries()].filter(([, streams]) => streams >= 100);
    const plain = (value: number): MetricValue => ({ value, reachedAt: () => null });
    set("geo.max_country", plain(Math.max(0, ...byCountry.values())));
    set("geo.countries100", plain(over100.length));
    set("geo.europe100", plain(over100.filter(([code]) => regionOf(code) === "EUROPE").length));
    set("geo.americas", plain((byRegion.get("NORTH_AMERICA") ?? 0) + (byRegion.get("SOUTH_AMERICA") ?? 0)));
    set("geo.asia", plain(byRegion.get("ASIA") ?? 0));
    set("geo.regions1000", plain([...byRegion.values()].filter((streams) => streams >= 1000).length));
  }

  // --- money (private)
  if (raw.royaltyDays) set("finance.royalty_rub", cumulativeMetric(raw.royaltyDays.map((row) => ({ at: row.day, amount: row.amount }))));
  if (raw.paidPayouts) set("payouts.paid", countMetric(raw.paidPayouts));

  // --- promotion
  if (raw.smartLinkReleaseIds) {
    const own = raw.smartLinkReleaseIds.filter((id) => all.some((release) => release.id === id));
    set("smartlinks.count", { value: own.length, reachedAt: () => null });
    set("smartlinks.releases", { value: new Set(own).size, reachedAt: () => null });
  }
  if (raw.smartLinkVisitors !== null) set("smartlinks.visitors", { value: raw.smartLinkVisitors, reachedAt: () => null });
  if (raw.telegramLinkedAt !== undefined) set("telegram.linked", flagMetric(Boolean(raw.telegramLinkedAt), raw.telegramLinkedAt ?? null));
  if (raw.pitches) set("promo.pitches", countMetric(raw.pitches));
  if (raw.placements) set("playlists.placements", countMetric(raw.placements));
  if (raw.editorialPlaylists) set("playlists.editorial", countMetric(raw.editorialPlaylists));
  set("snippets.count", countMetric(raw.events.get("snippet_made") ?? []));
  if (raw.platformMatches) {
    const counts = raw.platformMatches.filter((row) => releasedIds.has(row.releaseId)).map((row) => row.count);
    set("release.platforms_max", { value: Math.max(0, ...counts), reachedAt: () => null });
  }

  // --- partner projects as a client
  if (raw.clientProjects) {
    const completed = raw.clientProjects.filter((project) => project.completedAt);
    set("projects.completed_as_client", countMetric(completed.map((project) => project.completedAt!)));
    const partners = new Map<string, Date>();
    for (const project of completed) if (!partners.has(project.partnerId) || partners.get(project.partnerId)! > project.completedAt!) partners.set(project.partnerId, project.completedAt!);
    set("projects.partners", countMetric([...partners.values()]));
    const fromProject = completed.filter((project) => project.releaseId && releasedIds.has(project.releaseId));
    set("releases.from_project", countMetric(fromProject.map((project) => releaseById.get(project.releaseId!)!.startDate)));
  }

  // --- events recorded by Legacy itself (forward only)
  for (const key of ["release_check_passed", "easter_egg"]) set(`event.${key}`, countMetric(raw.events.get(key) ?? []));
  set("presence.ghost", countMetric(raw.events.get("ghost_return") ?? []));

  // --- tenure: from the earliest confirmed date (never before the real sign-up)
  const evidence = [
    raw.user?.emailVerified ?? null,
    ...all.map((release) => timelines.get(release.id)?.createdAt ?? null),
    releasedDates[0] ?? null
  ].filter(Boolean) as Date[];
  const start = evidence.length ? new Date(Math.min(...evidence.map((date) => date.getTime()))) : null;
  set("tenure.days", tenureMetric(start, now));

  return facts;
}

export function tenureStart(raw: ArtistRaw): Date | null {
  const dates = [raw.user?.emailVerified ?? null, ...raw.releases.map((release) => timelineOf(release.roles).createdAt)].filter(Boolean) as Date[];
  return dates.length ? new Date(Math.min(...dates.map((date) => date.getTime()))) : null;
}

/** Reads everything one artist's facts need: ~14 aggregated queries, independent of catalog size. */
export async function collectArtistRaw(db: LegacyDb, userId: string): Promise<ArtistRaw> {
  const [user] = await db.$queryRaw<Array<{ emailVerified: Date | null; avatar: string | null; country: string | null; telegram: string | null; vk: string | null; personalSiteUrl: string | null }>>`
    SELECT "emailVerified", avatar, country, telegram, vk, "personalSiteUrl" FROM icecream."user" WHERE id = ${userId}::uuid`;

  const releases = await db.$queryRaw<Array<ArtistReleaseRow & { platforms: string[] | null }>>`
    SELECT r.id::text, r.title, r.type::text AS type, r.upc, r.status::text AS status, r.confirmed, r."startDate", r.feat, r.performer,
           r.roles, r."moderationStartedAt", r."moderationReturnedAt",
           COALESCE(publication.verified, false) AS "publicationVerified", publication.platforms,
           (SELECT COUNT(*) FROM icecream.track t WHERE t."releaseId" = r.id) AS "trackCount"
    FROM icecream.release r ${releasePublicationJoin} WHERE r."userId" = ${userId}::uuid`;

  const tracks = await db.$queryRaw<Array<{ id: string; title: string; releaseId: string; isrc: string | null; hasText: boolean; hasTtml: boolean; persons: unknown }>>`
    SELECT t.id::text, t.title, t."releaseId"::text AS "releaseId", t.isrc,
           (COALESCE(length(btrim(t.text)), 0) > 0) AS "hasText",
           (COALESCE(t.text_sync, '') ILIKE '%<tt%') AS "hasTtml",
           t.roles -> 'trackPersons' AS persons
    FROM icecream.track t JOIN icecream.release r ON r.id = t."releaseId" WHERE r."userId" = ${userId}::uuid`;

  // One row per release/day/country/platform: the period variants of the same day are not added up.
  const streamDays = await optional(() => db.$queryRaw<Array<{ day: Date; streams: bigint }>>`
    WITH d AS (
      SELECT release_id, date_trunc('day', report_date) AS day, country, COALESCE(platform, '') AS platform, MAX(streams) AS streams
      FROM icecream.analytics_report_snapshots WHERE user_id = ${userId}::uuid GROUP BY 1, 2, 3, 4)
    SELECT day, SUM(streams)::bigint AS streams FROM d GROUP BY day ORDER BY day`);
  const releaseStreams = await optional(() => db.$queryRaw<Array<{ releaseId: string; streams: bigint }>>`
    WITH d AS (
      SELECT release_id, date_trunc('day', report_date) AS day, country, COALESCE(platform, '') AS platform, MAX(streams) AS streams
      FROM icecream.analytics_report_snapshots WHERE user_id = ${userId}::uuid GROUP BY 1, 2, 3, 4)
    SELECT release_id::text AS "releaseId", SUM(streams)::bigint AS streams FROM d GROUP BY release_id`);
  const countryStreams = await optional(() => db.$queryRaw<Array<{ country: string; streams: bigint }>>`
    WITH d AS (
      SELECT release_id, date_trunc('day', report_date) AS day, country, COALESCE(platform, '') AS platform, MAX(streams) AS streams
      FROM icecream.analytics_report_snapshots WHERE user_id = ${userId}::uuid GROUP BY 1, 2, 3, 4)
    SELECT country, SUM(streams)::bigint AS streams FROM d GROUP BY country`);
  const trackMonths = await optional(() => db.$queryRaw<Array<{ isrc: string; releaseId: string; month: string; streams: bigint }>>`
    WITH d AS (
      SELECT upper(isrc) AS isrc, release_id, date_trunc('day', report_date) AS day, platform, MAX(streams) AS streams
      FROM icecream.analytics_track_snapshots WHERE user_id = ${userId}::uuid GROUP BY 1, 2, 3, 4)
    SELECT isrc, MIN(release_id::text) AS "releaseId", to_char(day, 'YYYY-MM') AS month, SUM(streams)::bigint AS streams
    FROM d GROUP BY isrc, to_char(day, 'YYYY-MM')`);

  const royaltyDays = await optional(() => db.$queryRaw<Array<{ day: Date; amount: unknown }>>`
    SELECT date_trunc('day', created_at) AS day, SUM(net_amount) AS amount
    FROM icecream.royalty_transactions
    WHERE user_id = ${userId}::uuid AND reversed_at IS NULL AND upper(currency) = 'RUB'
    GROUP BY 1 ORDER BY 1`);

  // Each payout table on its own: the production base has only "payouts", and one missing table
  // must not hide the paid payouts in the other.
  const payoutsNow = await optional(() => db.$queryRaw<Array<{ at: Date }>>`
    SELECT COALESCE("paidAt", "updatedAt", "createdAt") AS at FROM icecream.payouts WHERE "userId" = ${userId}::uuid AND status = 'PAID'`);
  const payoutsOld = await optional(() => db.$queryRaw<Array<{ at: Date }>>`
    SELECT COALESCE("paidAt", "updatedAt") AS at FROM icecream."payoutRequest" WHERE "userId" = ${userId}::uuid AND status = 'PAID'`);
  const paidPayouts = payoutsNow || payoutsOld ? [...(payoutsNow ?? []), ...(payoutsOld ?? [])] : null;

  const smartLinks = await optional(() => db.$queryRaw<Array<{ releaseId: string }>>`
    SELECT pl."releaseId"::text AS "releaseId" FROM icecream.promo_links pl
    JOIN icecream.release r ON r.id = pl."releaseId" WHERE r."userId" = ${userId}::uuid`);
  const [visitors] = (await optional(() => db.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(DISTINCT (e.release_id, e.visitor_hash)) AS count FROM icecream.smart_link_events e
    JOIN icecream.release r ON r.id = e.release_id WHERE r."userId" = ${userId}::uuid AND e.type = 'view'`)) ?? [];

  const telegramAccounts = await optional(() => db.$queryRaw<Array<{ created_at: Date }>>`
    SELECT created_at FROM icecream.oauth_accounts WHERE user_id = ${userId}::uuid AND provider = 'telegram'`);
  const pitches = await optional(() => db.$queryRaw<Array<{ at: Date }>>`
    SELECT created_at AS at FROM icecream.promo_submissions WHERE user_id = ${userId}::uuid`);
  const placements = await optional(() => db.$queryRaw<Array<{ at: Date }>>`
    SELECT "createdAt" AS at FROM icecream.playlist_placements WHERE "userId" = ${userId}::uuid`);
  // One per playlist (the same playlist with another track is not a new one), dated by the first placement.
  const editorial = await optional(() => db.$queryRaw<Array<{ at: Date }>>`
    SELECT MIN("createdAt") AS at FROM icecream.playlist_placements
    WHERE "userId" = ${userId}::uuid AND "playlistUrl" <> '' GROUP BY lower("playlistUrl")`);
  // A project counts as completed only when the client (this artist) approved the final master.
  const clientProjects = await optional(() => db.$queryRaw<Array<{ partnerId: string; completedAt: Date | null; releaseId: string | null }>>`
    SELECT p.partner_id::text AS "partnerId", p.release_id::text AS "releaseId",
           CASE WHEN p.status = 'completed' THEN (
             SELECT MIN(rv.created_at) FROM icecream.partner_project_reviews rv
             WHERE rv.project_id = p.id AND rv.actor_id = p.client_user_id AND rv.decision = 'approve'
               AND rv.file_id = p.approved_file_id) END AS "completedAt"
    FROM icecream.partner_projects p
    WHERE p.client_user_id = ${userId}::uuid AND p.partner_user_id <> p.client_user_id`);

  const events = await readOwnerEvents(db, "ARTIST", userId);

  return {
    user: user
      ? {
          emailVerified: user.emailVerified,
          hasAvatar: Boolean(user.avatar?.trim()),
          hasCountry: Boolean(user.country?.trim()),
          hasLink: Boolean(user.telegram?.trim() || user.vk?.trim() || user.personalSiteUrl?.trim())
        }
      : null,
    releases: releases.map((row) => ({ ...row, trackCount: num(row.trackCount), startDate: new Date(row.startDate) })),
    tracks: tracks.map((row) => ({
      id: row.id,
      title: row.title,
      releaseId: row.releaseId,
      isrc: row.isrc,
      hasText: row.hasText,
      hasTtml: row.hasTtml,
      persons: Array.isArray(row.persons)
        ? row.persons.flatMap((person) => {
            const record = asRecord(person);
            const name = typeof record?.name === "string" ? record.name : "";
            const role = typeof record?.role === "string" ? record.role : "";
            return name && role ? [{ name, role }] : [];
          })
        : []
    })),
    catalogStreams: await collectCatalogStreams(db, userId),
    streamDays: streamDays?.map((row) => ({ day: new Date(row.day), streams: num(row.streams) })) ?? null,
    releaseStreams: releaseStreams?.map((row) => ({ releaseId: row.releaseId, streams: num(row.streams) })) ?? null,
    countryStreams: countryStreams?.map((row) => ({ country: row.country, streams: num(row.streams) })) ?? null,
    trackMonths: trackMonths?.map((row) => ({ ...row, streams: num(row.streams) })) ?? null,
    royaltyDays: royaltyDays?.map((row) => ({ day: new Date(row.day), amount: num(row.amount) })) ?? null,
    paidPayouts: paidPayouts?.map((row) => new Date(row.at)) ?? null,
    smartLinkReleaseIds: smartLinks?.map((row) => row.releaseId) ?? null,
    smartLinkVisitors: visitors ? num(visitors.count) : smartLinks ? 0 : null,
    telegramLinkedAt: telegramAccounts?.[0]?.created_at ?? (telegramAccounts ? null : undefined),
    pitches: pitches?.map((row) => new Date(row.at)) ?? null,
    placements: placements?.map((row) => new Date(row.at)) ?? null,
    editorialPlaylists: editorial?.map((row) => new Date(row.at)) ?? null,
    platformMatches: releases.map((row) => ({ releaseId: row.id, count: countVerifiedPlatforms(row.platforms ?? []) })),
    clientProjects: clientProjects?.map((row) => ({ ...row, completedAt: asDate(row.completedAt) })) ?? null,
    events
  };
}

export async function readOwnerEvents(db: LegacyDb, ownerType: "ARTIST" | "PARTNER", ownerId: string): Promise<Map<string, Date[]>> {
  const rows = (await optional(() => db.$queryRaw<Array<{ event_key: string; occurred_at: Date }>>(Prisma.sql`
    SELECT event_key, occurred_at FROM icecream.legacy_events WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid`))) ?? [];
  const map = new Map<string, Date[]>();
  for (const row of rows) map.set(row.event_key, [...(map.get(row.event_key) ?? []), new Date(row.occurred_at)]);
  return map;
}
