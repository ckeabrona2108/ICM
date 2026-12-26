import { Prisma, type PrismaClient } from "@prisma/client";

import type { AnalyticsContext } from "@/lib/analytics-ai-service";
import { normalizeAnalyticsPeriodDays } from "@/lib/analytics-period";
import { normalizeAnalyticsPlatform } from "@/lib/analytics-platform";
import { sqlTimestamp } from "@/lib/analytics-window";
import { countryLabel } from "@/lib/countries";
import { getAnalyticsAudience, getAnalyticsOverview, listAnalyticsAccessibleReleaseIds } from "@/lib/analytics-query-service";

type Row = { name: string | null; streams: number; pay: number; later: number; earlier: number };

/** Below this many plays in the first half a percent says nothing: 1 play → 3 plays is «+200%». */
const MIN_BASE = 20;

function change(row: { later: number; earlier: number }): number | null {
  if (row.earlier < MIN_BASE) return null;
  return Math.round(((row.later - row.earlier) / row.earlier) * 100);
}

function trend(row: Row): "up" | "down" | "flat" | "new" {
  if (row.earlier === 0 && row.later > 0) return "new";
  const percent = change(row);
  if (percent === null || percent === 0) return "flat";
  return percent > 0 ? "up" : "down";
}

function sum(rows: Row[]): Row {
  return rows.reduce(
    (total, row) => ({
      name: null,
      streams: total.streams + row.streams,
      pay: total.pay + row.pay,
      later: total.later + row.later,
      earlier: total.earlier + row.earlier
    }),
    { name: null, streams: 0, pay: 0, later: 0, earlier: 0 }
  );
}

/**
 * What the AI review sees: the artist's own totals for the chosen period, the same numbers as on the
 * analytics page. Changes compare the second half of the period with the first one.
 */
export async function buildAnalyticsAiContext(
  prisma: PrismaClient,
  params: { user_id: string; release_id?: string; platform?: string; period_days?: number }
): Promise<AnalyticsContext> {
  const days = normalizeAnalyticsPeriodDays(params.period_days);
  const platform = params.platform?.trim() ? normalizeAnalyticsPlatform(params.platform) : null;
  const [overview, releaseIds] = await Promise.all([
    getAnalyticsOverview(prisma, { user_id: params.user_id, release_id: params.release_id, platform: params.platform, days }),
    listAnalyticsAccessibleReleaseIds(prisma, { user_id: params.user_id, ...(params.release_id ? { release_id: params.release_id } : {}) })
  ]);

  const context: AnalyticsContext = {
    user_id: params.user_id,
    artist_id: null,
    selected_release_id: params.release_id ?? null,
    period_days: days,
    latest_report_date: overview.latestReportDate,
    overview: {
      total_streams: overview.totalStreams,
      total_pay_streams: overview.totalPayStreams,
      streams_change_percent: null,
      pay_streams_change_percent: null,
      top_country: null,
      countries_count: 0,
      releases_count: 0
    },
    top_releases: [],
    top_tracks: [],
    top_countries: [],
    top_platforms: [],
    genre_performance: [],
    previous_releases_comparison: [],
    audience: { age: [], gender: [], device: [], os: [] },
    chart: overview.chart.map((point) => ({ date: point.date, streams: point.streams, pay_streams: point.pay_streams }))
  };
  if (!overview.latestReportDate || releaseIds.length === 0) return context;

  const end = new Date(`${overview.latestReportDate}T00:00:00.000Z`);
  const shift = (from: Date, amount: number) => new Date(from.getTime() + amount * 86_400_000);
  const after = shift(end, 1);
  const start = shift(after, -days);
  const half = Math.floor(days / 2);
  const read = async (table: "analytics_report_snapshots" | "analytics_track_snapshots", column: Prisma.Sql): Promise<Row[]> => {
    const rows = await prisma.$queryRaw<Array<Record<"streams" | "pay" | "later" | "earlier", bigint | null> & { name: string | null }>>(Prisma.sql`
      SELECT ${column} AS name, SUM("streams") AS streams, SUM("pay_streams") AS pay,
             SUM("streams") FILTER (WHERE "report_date" >= ${sqlTimestamp(shift(after, -half))}) AS later,
             SUM("streams") FILTER (WHERE "report_date" < ${sqlTimestamp(shift(start, half))}) AS earlier
      FROM "icecream".${Prisma.raw(`"${table}"`)}
      WHERE "user_id" = CAST(${params.user_id} AS uuid)
        AND "release_id" IN (${Prisma.join(releaseIds.map((id) => Prisma.sql`CAST(${id} AS uuid)`))})
        AND "period_days" = ${days} AND "report_date" >= ${sqlTimestamp(start)} AND "report_date" < ${sqlTimestamp(after)}
        ${platform ? Prisma.sql`AND "platform" = ${platform}` : Prisma.empty}
      GROUP BY 1 HAVING SUM("streams") > 0
      ORDER BY SUM("streams") DESC LIMIT 200
    `);
    return rows.map((row) => ({
      name: row.name,
      streams: Number(row.streams ?? 0),
      pay: Number(row.pay ?? 0),
      later: Number(row.later ?? 0),
      earlier: Number(row.earlier ?? 0)
    }));
  };

  const [byRelease, byCountry, byPlatform, byTrack, audience, releases] = await Promise.all([
    read("analytics_report_snapshots", Prisma.sql`"release_id"::text`),
    read("analytics_report_snapshots", Prisma.sql`"country"`),
    read("analytics_report_snapshots", Prisma.sql`"platform"`),
    // Tracks and listeners come from a fuller export; the review works without them.
    read("analytics_track_snapshots", Prisma.sql`"release_id"::text || ':' || "isrc"`).catch(() => [] as Row[]),
    getAnalyticsAudience(prisma, { user_id: params.user_id, release_id: params.release_id, platform: params.platform, days }).catch(() => null),
    prisma.release.findMany({
      where: { id: { in: releaseIds }, userId: params.user_id },
      select: { id: true, title: true, genre: true, upc: true, date: true, startDate: true, performer: true, user: { select: { name: true } } }
    })
  ]);

  const byId = new Map(releases.map((release) => [release.id, release]));
  const total = sum(byRelease);
  const trackTitles = new Map((audience?.tracks ?? []).map((track) => [track.key, track]));
  const genres = new Map<string, Row[]>();
  for (const row of byRelease) {
    const genre = byId.get(row.name ?? "")?.genre?.trim() || "Не указан";
    genres.set(genre, [...(genres.get(genre) ?? []), row]);
  }

  return {
    ...context,
    overview: {
      ...context.overview,
      streams_change_percent: change(total),
      top_country: byCountry[0]?.name ? countryLabel(byCountry[0].name) : null,
      countries_count: byCountry.length,
      releases_count: byRelease.length
    },
    top_releases: byRelease.slice(0, 8).map((row) => {
      const release = byId.get(row.name ?? "");
      return {
        release_id: row.name ?? "",
        title: release?.title ?? "Без названия",
        artist: release?.performer?.trim() || release?.user.name || "",
        upc: release?.upc ?? "",
        genre: release?.genre ?? null,
        streams: row.streams,
        pay_streams: row.pay,
        change_percent: change(row),
        trend: trend(row)
      };
    }),
    top_tracks: byTrack.slice(0, 10).map((row) => {
      const track = trackTitles.get(row.name ?? "");
      return {
        track: track?.title ?? "Без названия",
        release: track?.release_title ?? "",
        streams: row.streams,
        pay_streams: row.pay,
        change_percent: change(row)
      };
    }),
    top_countries: byCountry.slice(0, 12).map((row) => ({
      country: countryLabel(row.name ?? ""),
      streams: row.streams,
      pay_streams: row.pay,
      change_percent: change(row)
    })),
    top_platforms: byPlatform.slice(0, 8).map((row) => ({
      platform: row.name ?? "Не указана",
      streams: row.streams,
      pay_streams: row.pay,
      share_percent: total.streams > 0 ? Math.round((row.streams / total.streams) * 1000) / 10 : 0,
      change_percent: change(row)
    })),
    genre_performance: [...genres.entries()]
      .map(([genre, rows]) => ({ genre, ...sum(rows) }))
      .sort((a, b) => b.streams - a.streams)
      .slice(0, 8)
      .map((row) => ({ genre: row.genre, streams: row.streams, pay_streams: row.pay, avg_change_percent: change(row) })),
    previous_releases_comparison: byRelease
      .flatMap((row) => {
        const release = byId.get(row.name ?? "");
        const date = release?.startDate ?? release?.date;
        return release && date ? [{ release_id: release.id, title: release.title, release_date: date.toISOString().slice(0, 10), streams: row.streams, pay_streams: row.pay }] : [];
      })
      .sort((a, b) => b.release_date.localeCompare(a.release_date))
      .slice(0, 7),
    audience: audience
      ? {
          age: audience.audience.age.map(({ label, streams }) => ({ label, streams })),
          gender: audience.audience.gender.map(({ label, streams }) => ({ label, streams })),
          device: audience.audience.device.map(({ label, streams }) => ({ label, streams })),
          os: audience.audience.os.map(({ label, streams }) => ({ label, streams }))
        }
      : context.audience
  };
}
