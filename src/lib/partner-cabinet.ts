/**
 * The partner's own page in the cabinet: a summary per artist (releases, streams for the last 30 days
 * against the 30 before, income after our commission), the label's top releases, and the month's
 * progress toward the minimum of accepted releases. The releases themselves live in «Ваша музыка».
 */
import type { PrismaClient } from "@prisma/client";

import {
  countAcceptedPartnerReleases,
  moscowMonth,
  PARTNER_MONTHLY_MINIMUM,
  shiftMonth,
  type PartnerAccount
} from "@/lib/partner-account";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { normalizeReleaseCoverUrl } from "@/lib/release-cover";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";

export type PartnerReleaseStatus = "draft" | "moderation" | "changes" | "approved";

export interface PartnerCabinetRelease {
  id: string;
  title: string;
  artist: string;
  coverUrl: string | null;
  date: string;
  status: PartnerReleaseStatus;
  income: number;
  streams30d: number;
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
  streamsPrev30d: number;
}

const TOP_RELEASES = 10;

export interface PartnerCabinetView {
  brandName: string;
  host: string;
  tier: PartnerAccount["tier"];
  month: string;
  acceptedThisMonth: number;
  minimum: number;
  /** Warned for last month: this month decides whether the partner cabinet stays. */
  warnedForPreviousMonth: boolean;
  totals: {
    artists: number;
    releases: number;
    live: number;
    onModeration: number;
    income: number;
    streams30d: number;
    streamsPrev30d: number;
  };
  artists: PartnerCabinetArtist[];
  topReleases: PartnerCabinetRelease[];
  /** Streams per day for the last 30 days, oldest first, days without data as 0. */
  daily: Array<{ date: string; streams: number }>;
}

function toStatus(status: string, roles: unknown): PartnerReleaseStatus {
  const lifecycle = getReleaseLifecycleStatus(status, roles);
  if (lifecycle === "approved" || lifecycle === "dsp_confirmed") return "approved";
  if (lifecycle === "moderation" || lifecycle === "pending_verification") return "moderation";
  if (lifecycle === "changes_required") return "changes";
  return "draft";
}

/** "Вася, Петя feat. Маша" → "Вася": releases are grouped by their first main artist. */
export function primaryArtistName(performer: string | null | undefined): string {
  const text = String(performer ?? "").trim();
  if (!text) return "Без артиста";
  return text.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/iu)[0]?.trim() || text;
}

export async function loadPartnerCabinet(
  db: PrismaClient,
  partner: PartnerAccount,
  now: Date = new Date()
): Promise<PartnerCabinetView> {
  const month = moscowMonth(now);
  const DAY = 24 * 60 * 60 * 1000;
  const since = new Date(now.getTime() - 30 * DAY);
  const prevSince = new Date(now.getTime() - 60 * DAY);
  const [releases, income, streams, prevStreams, acceptedThisMonth, dailyRows] = await Promise.all([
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
    db.analytics_daily_summaries.groupBy({
      by: ["release_id"],
      where: { user_id: partner.userId, report_date: { gte: since }, release_id: { not: null } },
      _sum: { total_streams: true }
    }),
    db.analytics_daily_summaries.groupBy({
      by: ["release_id"],
      where: { user_id: partner.userId, report_date: { gte: prevSince, lt: since }, release_id: { not: null } },
      _sum: { total_streams: true }
    }),
    countAcceptedPartnerReleases(db, partner.userId, month),
    db.analytics_daily_summaries.groupBy({
      by: ["report_date"],
      where: { user_id: partner.userId, report_date: { gte: since } },
      _sum: { total_streams: true }
    })
  ]);

  const dailyByDate = new Map(
    dailyRows.map((row) => [new Date(row.report_date).toISOString().slice(0, 10), Number(row._sum.total_streams ?? 0)])
  );
  const daily: PartnerCabinetView["daily"] = [];
  for (let offset = 29; offset >= 0; offset -= 1) {
    const date = new Date(now.getTime() - offset * DAY).toISOString().slice(0, 10);
    daily.push({ date, streams: dailyByDate.get(date) ?? 0 });
  }

  const incomeByRelease = new Map(income.map((row) => [row.release_id, Number(row._sum.net_amount ?? 0)]));
  const streamsByRelease = new Map(streams.map((row) => [row.release_id, Number(row._sum.total_streams ?? 0)]));
  const prevStreamsByRelease = new Map(prevStreams.map((row) => [row.release_id, Number(row._sum.total_streams ?? 0)]));
  const round = (value: number) => Math.round(value * 100) / 100;

  const items: PartnerCabinetRelease[] = [];
  const artists = new Map<string, PartnerCabinetArtist>();
  for (const release of releases) {
    if (isReleaseHiddenFromCabinet(release.roles)) continue;
    const name = primaryArtistName(release.performer);
    const item: PartnerCabinetRelease = {
      id: release.id,
      title: release.title,
      artist: name,
      coverUrl: normalizeReleaseCoverUrl(release.preview, release.id),
      date: release.date.toISOString().slice(0, 10),
      status: toStatus(String(release.status), release.roles),
      income: round(incomeByRelease.get(release.id) ?? 0),
      streams30d: streamsByRelease.get(release.id) ?? 0
    };
    items.push(item);
    const artist = artists.get(name.toLowerCase()) ?? {
      name,
      coverUrl: null,
      releases: 0,
      live: 0,
      onModeration: 0,
      income: 0,
      incomeShare: 0,
      streams30d: 0,
      streamsPrev30d: 0
    };
    artist.releases += 1;
    if (!artist.coverUrl && item.coverUrl) artist.coverUrl = item.coverUrl;
    if (item.status === "approved") artist.live += 1;
    if (item.status === "moderation") artist.onModeration += 1;
    artist.income += item.income;
    artist.streams30d += item.streams30d;
    artist.streamsPrev30d += prevStreamsByRelease.get(release.id) ?? 0;
    artists.set(name.toLowerCase(), artist);
  }

  const totalIncome = round([...artists.values()].reduce((sum, artist) => sum + artist.income, 0));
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
    totals: {
      artists: list.length,
      releases: items.length,
      live: items.filter((item) => item.status === "approved").length,
      onModeration: items.filter((item) => item.status === "moderation").length,
      income: totalIncome,
      streams30d: list.reduce((sum, artist) => sum + artist.streams30d, 0),
      streamsPrev30d: list.reduce((sum, artist) => sum + artist.streamsPrev30d, 0)
    },
    artists: list,
    topReleases,
    daily
  };
}
