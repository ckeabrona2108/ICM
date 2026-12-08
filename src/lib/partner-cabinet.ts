/**
 * The partner's own page in the cabinet: its releases grouped by artist, with moderation status,
 * income (royalties after our commission) and streams for the last 30 days, plus the month's
 * progress toward the minimum of accepted releases.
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
  coverUrl: string | null;
  date: string;
  status: PartnerReleaseStatus;
  income: number;
  streams30d: number;
}

export interface PartnerCabinetArtist {
  name: string;
  releases: PartnerCabinetRelease[];
  income: number;
  streams30d: number;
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
  totals: { artists: number; releases: number; onModeration: number; income: number; streams30d: number };
  artists: PartnerCabinetArtist[];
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
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const [releases, income, streams, acceptedThisMonth] = await Promise.all([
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
    countAcceptedPartnerReleases(db, partner.userId, month)
  ]);

  const incomeByRelease = new Map(income.map((row) => [row.release_id, Number(row._sum.net_amount ?? 0)]));
  const streamsByRelease = new Map(streams.map((row) => [row.release_id, Number(row._sum.total_streams ?? 0)]));

  const artists = new Map<string, PartnerCabinetArtist>();
  for (const release of releases) {
    if (isReleaseHiddenFromCabinet(release.roles)) continue;
    const name = primaryArtistName(release.performer);
    const item: PartnerCabinetRelease = {
      id: release.id,
      title: release.title,
      coverUrl: normalizeReleaseCoverUrl(release.preview, release.id),
      date: release.date.toISOString().slice(0, 10),
      status: toStatus(String(release.status), release.roles),
      income: Math.round((incomeByRelease.get(release.id) ?? 0) * 100) / 100,
      streams30d: streamsByRelease.get(release.id) ?? 0
    };
    const artist = artists.get(name.toLowerCase()) ?? { name, releases: [], income: 0, streams30d: 0 };
    artist.releases.push(item);
    artist.income += item.income;
    artist.streams30d += item.streams30d;
    artists.set(name.toLowerCase(), artist);
  }

  const list = [...artists.values()].sort((a, b) => b.income - a.income || b.releases.length - a.releases.length);
  const allReleases = list.flatMap((artist) => artist.releases);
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
      releases: allReleases.length,
      onModeration: allReleases.filter((release) => release.status === "moderation").length,
      income: Math.round(list.reduce((sum, artist) => sum + artist.income, 0) * 100) / 100,
      streams30d: list.reduce((sum, artist) => sum + artist.streams30d, 0)
    },
    artists: list.map((artist) => ({ ...artist, income: Math.round(artist.income * 100) / 100 }))
  };
}
