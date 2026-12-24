/**
 * The partner's own page in the cabinet: a summary per artist (releases, streams for the last 30 days
 * against the 30 before, income after our commission), the label's top releases, and the month's
 * progress toward the minimum of accepted releases. The releases themselves live in «Ваша музыка».
 *
 * Only releases sent to moderation count, and only an accepted release makes an artist of the label:
 * drafts stay in «Ваша музыка».
 * Streams are the ones «Аналитика» shows, for the label and for each release.
 */
import type { PrismaClient } from "@prisma/client";

import {
  countAcceptedPartnerReleases,
  moscowMonth,
  PARTNER_MONTHLY_MINIMUM,
  readPartnerPlanPauses,
  shiftMonth,
  type PartnerAccount
} from "@/lib/partner-account";
import { getAnalyticsOverview } from "@/lib/analytics-query-service";
import { primaryArtistName } from "@/lib/partner-artist-name";
import { loadPartnerQueue, planDeadline, queueLine, type PlanDeadline } from "@/lib/partner-release-plan";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { normalizeReleaseCoverUrl } from "@/lib/release-cover";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";

export type PartnerReleaseStatus = "moderation" | "changes" | "approved";

export interface PartnerCabinetRelease {
  id: string;
  title: string;
  artist: string;
  coverUrl: string | null;
  date: string;
  status: PartnerReleaseStatus;
  income: number;
  streams30d: number;
  /** On moderation: "3-й в очереди · ответ ожидается завтра до 18:00". */
  queueLine: string | null;
}

export interface PartnerCabinetArtist {
  name: string;
  /** Cover of the artist's latest release that has one, used as the artist's picture. */
  coverUrl: string | null;
  releases: number;
  live: number;
  onModeration: number;
  income: number;
  /** Share of the label's income, 0–100. */
  incomeShare: number;
  streams30d: number;
  /** Streams in the last 7 report days and the 7 before them («кто растёт»). */
  week: number;
  prevWeek: number;
}

export interface PartnerGrowthRow {
  name: string;
  coverUrl: string | null;
  week: number;
  prevWeek: number;
  /** null: no streams the week before — a new name on the platforms. */
  changePercent: number | null;
}

const TOP_RELEASES = 10;
const GROWTH_MIN_STREAMS = 30;
const GROWTH_MIN_PERCENT = 15;

/**
 * Who of the label is growing and who is slipping, week against week. Ordered by the streams won
 * (or lost), not by the percent, so a jump from 3 to 30 streams does not top a real hit. Tiny
 * numbers are left out: under 30 streams a week the change says nothing.
 */
export function computeArtistGrowth(artists: Array<Pick<PartnerCabinetArtist, "name" | "coverUrl" | "week" | "prevWeek">>, limit = { rising: 5, falling: 3 }) {
  const rows: PartnerGrowthRow[] = artists
    .filter((artist) => Math.max(artist.week, artist.prevWeek) >= GROWTH_MIN_STREAMS)
    .map((artist) => ({
      name: artist.name,
      coverUrl: artist.coverUrl,
      week: artist.week,
      prevWeek: artist.prevWeek,
      changePercent: artist.prevWeek > 0 ? Math.round(((artist.week - artist.prevWeek) / artist.prevWeek) * 100) : null
    }));
  const rising = rows
    .filter((row) => (row.changePercent === null ? row.week >= GROWTH_MIN_STREAMS : row.changePercent >= GROWTH_MIN_PERCENT))
    .sort((a, b) => b.week - b.prevWeek - (a.week - a.prevWeek))
    .slice(0, limit.rising);
  const falling = rows
    .filter((row) => row.changePercent !== null && row.changePercent <= -GROWTH_MIN_PERCENT)
    .sort((a, b) => a.week - a.prevWeek - (b.week - b.prevWeek))
    .slice(0, limit.falling);
  return { rising, falling };
}

export interface PartnerCabinetView {
  brandName: string;
  host: string;
  tier: PartnerAccount["tier"];
  month: string;
  acceptedThisMonth: number;
  minimum: number;
  /** Warned for last month: this month decides whether the partner cabinet stays. */
  warnedForPreviousMonth: boolean;
  /** The admin paused the minimum for this month (holidays): it is not counted. */
  planPaused: boolean;
  /** The next paused month after this one, if the admin set one: "2027-01". */
  nextPausedMonth: string | null;
  /** Last day to send a release so it is accepted this month. */
  deadline: PlanDeadline;
  totals: {
    artists: number;
    releases: number;
    live: number;
    onModeration: number;
    changes: number;
    income: number;
    streams30d: number;
    /** Same figure as «Аналитика» and the artist overview show. */
    streamsChangePercent: number | null;
  };
  artists: PartnerCabinetArtist[];
  /** Every release sent to moderation, newest first. */
  releases: PartnerCabinetRelease[];
  topReleases: PartnerCabinetRelease[];
  /** Streams per report day, as on the «Аналитика» chart. */
  daily: Array<{ date: string; streams: number }>;
  growth: { rising: PartnerGrowthRow[]; falling: PartnerGrowthRow[] };
}

/** null for a draft: it was never sent and does not count anywhere on the partner page. */
function toStatus(status: string, roles: unknown): PartnerReleaseStatus | null {
  const lifecycle = getReleaseLifecycleStatus(status, roles);
  if (lifecycle === "approved" || lifecycle === "dsp_confirmed") return "approved";
  if (lifecycle === "moderation" || lifecycle === "pending_verification") return "moderation";
  if (lifecycle === "changes_required") return "changes";
  return null;
}

export { primaryArtistName } from "@/lib/partner-artist-name";

/**
 * Streams per released release for the last 30 days, exactly as «Аналитика» counts them for that
 * release (the stored reports mix several period variants, so they are not summed by hand).
 */
async function loadReleaseStreams(db: PrismaClient, userId: string, releaseIds: string[]) {
  const current = new Map<string, { total: number; week: number; prevWeek: number }>();
  const LIMIT = 80;
  await Promise.all(
    releaseIds.slice(0, LIMIT).map(async (releaseId) => {
      const overview = await getAnalyticsOverview(db, { user_id: userId, release_id: releaseId, days: 30 }).catch(() => null);
      if (!overview?.totalStreams) return;
      const days = [...(overview.chart ?? [])].sort((a, b) => a.date.localeCompare(b.date)).map((point) => point.streams);
      const sum = (values: number[]) => values.reduce((total, value) => total + (Number(value) || 0), 0);
      current.set(releaseId, { total: overview.totalStreams, week: sum(days.slice(-7)), prevWeek: sum(days.slice(-14, -7)) });
    })
  );
  return current;
}

export async function loadPartnerCabinet(
  db: PrismaClient,
  partner: PartnerAccount,
  now: Date = new Date()
): Promise<PartnerCabinetView> {
  const month = moscowMonth(now);
  const [releases, income, acceptedThisMonth, overview, pauses, queue] = await Promise.all([
    db.release.findMany({
      where: { userId: partner.userId },
      select: { id: true, title: true, performer: true, status: true, date: true, roles: true, preview: true },
      orderBy: { date: "desc" }
    }),
    db.royalty_transactions.groupBy({
      by: ["release_id"],
      where: { user_id: partner.userId, reversed_at: null, release_id: { not: null } },
      _sum: { net_amount: true }
    }),
    countAcceptedPartnerReleases(db, partner.userId, month),
    getAnalyticsOverview(db, { user_id: partner.userId, days: 30 }).catch((error) => {
      console.error("[partner-cabinet] analytics overview unavailable", error);
      return null;
    }),
    readPartnerPlanPauses(db),
    loadPartnerQueue(db, now).catch((error) => {
      console.error("[partner-cabinet] moderation queue unavailable", error);
      return new Map<string, never>();
    })
  ]);

  const incomeByRelease = new Map(income.map((row) => [row.release_id, Number(row._sum.net_amount ?? 0)]));
  const approvedIds = releases
    .filter((release) => !isReleaseHiddenFromCabinet(release.roles) && toStatus(String(release.status), release.roles) === "approved")
    .map((release) => release.id);
  const streamsByRelease = await loadReleaseStreams(db, partner.userId, approvedIds);
  const round = (value: number) => Math.round(value * 100) / 100;

  const items: PartnerCabinetRelease[] = [];
  const artists = new Map<string, PartnerCabinetArtist>();
  for (const release of releases) {
    if (isReleaseHiddenFromCabinet(release.roles)) continue;
    const status = toStatus(String(release.status), release.roles);
    if (!status) continue;
    const name = primaryArtistName(release.performer);
    const item: PartnerCabinetRelease = {
      id: release.id,
      title: release.title,
      artist: name,
      coverUrl: normalizeReleaseCoverUrl(release.preview, release.id),
      date: release.date.toISOString().slice(0, 10),
      status,
      income: round(incomeByRelease.get(release.id) ?? 0),
      streams30d: streamsByRelease.get(release.id)?.total ?? 0,
      queueLine: status === "moderation" && queue.get(release.id) ? queueLine(queue.get(release.id)!, now) : null
    };
    items.push(item);
  }

  // An artist of the label is someone with a release accepted by moderation; its picture is the
  // cover of that artist's latest accepted release (releases come newest first).
  for (const item of items) {
    if (item.status !== "approved") continue;
    const key = item.artist.toLowerCase();
    const artist = artists.get(key) ?? {
      name: item.artist,
      coverUrl: null,
      releases: 0,
      live: 0,
      onModeration: 0,
      income: 0,
      incomeShare: 0,
      streams30d: 0,
      week: 0,
      prevWeek: 0
    };
    artist.releases += 1;
    artist.week += streamsByRelease.get(item.id)?.week ?? 0;
    artist.prevWeek += streamsByRelease.get(item.id)?.prevWeek ?? 0;
    artist.live += 1;
    if (!artist.coverUrl && item.coverUrl) artist.coverUrl = item.coverUrl;
    artist.income += item.income;
    artist.streams30d += item.streams30d;
    artists.set(key, artist);
  }
  // Releases of those artists that are still on the way are only noted next to them.
  for (const item of items) {
    if (item.status === "approved") continue;
    const artist = artists.get(item.artist.toLowerCase());
    if (artist && item.status === "moderation") artist.onModeration += 1;
  }

  const totalIncome = round(items.reduce((sum, item) => sum + item.income, 0));
  const list = [...artists.values()]
    .map((artist) => ({
      ...artist,
      income: round(artist.income),
      incomeShare: totalIncome > 0 ? Math.round((artist.income / totalIncome) * 1000) / 10 : 0
    }))
    .sort((a, b) => b.streams30d - a.streams30d || b.income - a.income || b.releases - a.releases);
  const topReleases = items
    .filter((item) => item.status === "approved" && (item.streams30d > 0 || item.income > 0))
    .sort((a, b) => b.streams30d - a.streams30d || b.income - a.income)
    .slice(0, TOP_RELEASES);

  return {
    brandName: partner.brandName,
    host: `${partner.slug}.icecreammusic.net`,
    tier: partner.tier,
    month,
    acceptedThisMonth,
    minimum: PARTNER_MONTHLY_MINIMUM,
    warnedForPreviousMonth: partner.warnedMonth === shiftMonth(month, -1),
    planPaused: pauses.includes(month),
    nextPausedMonth: pauses.find((item) => item > month) ?? null,
    deadline: planDeadline(month, now),
    totals: {
      artists: list.length,
      releases: items.length,
      live: items.filter((item) => item.status === "approved").length,
      onModeration: items.filter((item) => item.status === "moderation").length,
      changes: items.filter((item) => item.status === "changes").length,
      income: totalIncome,
      streams30d: overview?.totalStreams ?? list.reduce((sum, artist) => sum + artist.streams30d, 0),
      streamsChangePercent: overview?.streamsChangePercent ?? null
    },
    artists: list,
    releases: items,
    topReleases,
    daily: (overview?.chart ?? []).map((point) => ({ date: point.date, streams: point.streams })),
    growth: computeArtistGrowth(list)
  };
}
