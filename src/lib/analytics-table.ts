import { Prisma, type PrismaClient } from "@prisma/client";

import type { AnalyticsTableApiResponse, AnalyticsTableRowResponse } from "@/lib/api/contracts";
import { audienceDisplayValue, audienceValueLabel, type AudienceDimension } from "@/lib/analytics-audience";
import { normalizeAnalyticsPeriodDays } from "@/lib/analytics-period";
import { analyticsCountryKey, analyticsCountryVariants } from "@/lib/analytics-country";
import { latestAnalyticsReportDate, sqlTimestamp } from "@/lib/analytics-window";
import { normalizeAnalyticsUpc } from "@/lib/analytics-upc";
import { normalizeAnalyticsPlatform } from "@/lib/analytics-platform";
import { listAnalyticsAccessibleReleaseIds } from "@/lib/analytics-query-service";
import {
  isAudienceBreakdown,
  sanitizeBreakdowns,
  type AnalyticsBreakdown,
  type AnalyticsTableContent
} from "@/lib/analytics-table-columns";

/** Rows sent to the browser; the biggest ones come first, so the tail that is cut is the smallest. */
export const ANALYTICS_TABLE_LIMIT = 1000;

type Source = "report" | "track" | "audience";

const SOURCE_TABLES: Record<Source, Prisma.Sql> = {
  report: Prisma.sql`"icecream"."analytics_report_snapshots"`,
  track: Prisma.sql`"icecream"."analytics_track_snapshots"`,
  audience: Prisma.sql`"icecream"."analytics_audience_snapshots"`
};

type GroupRow = {
  release_id: string | null;
  isrc: string | null;
  track_name: string | null;
  country: string | null;
  platform: string | null;
  day: string | null;
  value: string | null;
  streams: bigint | number | null;
  pay_streams: bigint | number | null;
  total_rows: bigint | number | null;
};

function toDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function uuidList(ids: string[]): Prisma.Sql {
  return Prisma.join(ids.map((id) => Prisma.sql`CAST(${id} AS uuid)`));
}

/**
 * The table under the analytics: releases, tracks or plain totals, split by the chosen columns
 * (country, platform, date, or one listener column). Countries and platforms are stored together for
 * a release; listener columns are stored one by one; a track is stored per platform and day.
 */
export async function getAnalyticsTable(
  prisma: PrismaClient,
  params: {
    user_id: string;
    content: AnalyticsTableContent;
    breakdowns: AnalyticsBreakdown[];
    release_id?: string;
    platform?: string;
    country?: string;
    upc?: string;
    days?: number;
  }
): Promise<AnalyticsTableApiResponse> {
  const days = normalizeAnalyticsPeriodDays(params.days);
  const platform = params.platform?.trim() ? normalizeAnalyticsPlatform(params.platform) : null;
  const country = analyticsCountryVariants(params.country);
  const breakdowns = sanitizeBreakdowns(params.content, params.breakdowns, { platform: Boolean(platform), country: Boolean(country) });
  const empty: AnalyticsTableApiResponse = { breakdowns, rows: [], total_rows: 0, from: null, to: null };

  const accessibleIds = await listAnalyticsAccessibleReleaseIds(prisma, {
    user_id: params.user_id,
    ...(params.release_id ? { release_id: params.release_id } : {})
  });
  if (accessibleIds.length === 0) return empty;
  const upc = normalizeAnalyticsUpc(params.upc) || null;
  const releases = (
    await prisma.release.findMany({
      where: { id: { in: accessibleIds }, userId: params.user_id },
      select: { id: true, title: true, upc: true, performer: true, user: { select: { name: true } } }
    })
  ).filter((release) => !upc || normalizeAnalyticsUpc(release.upc ?? undefined) === upc);
  const releaseIds = releases.map((release) => release.id);
  if (releaseIds.length === 0) return empty;

  const owned = Prisma.sql`"user_id" = CAST(${params.user_id} AS uuid) AND "release_id" IN (${uuidList(releaseIds)}) AND "period_days" = ${days}`;
  // The same period as the numbers at the top of the page: back from the latest day of the report.
  const latestDay = async (scope: Prisma.Sql) => (await prisma.$queryRaw<Array<{ day: Date | null }>>(Prisma.sql`
    SELECT MAX("report_date") AS day FROM ${SOURCE_TABLES.report} WHERE ${scope}
      ${platform ? Prisma.sql`AND "platform" = ${platform}` : Prisma.empty}
      ${country ? Prisma.sql`AND "country" IN (${Prisma.join(country)})` : Prisma.empty}
  `))[0]?.day ?? null;

  let reportScope = owned;
  let reportReleaseId = Prisma.sql`"release_id"`;
  let latest = await latestDay(owned);
  if (!latest) {
    // A joint release can live in two accounts with one UPC while the report is tied to one of them.
    const upcs = releases.map((release) => normalizeAnalyticsUpc(release.upc ?? undefined)).filter((value): value is string => Boolean(value));
    if (upcs.length === 0) return empty;
    reportScope = Prisma.sql`"upc" IN (${Prisma.join(upcs)}) AND "period_days" = ${days}`;
    reportReleaseId = Prisma.sql`"upc"`;
    latest = await latestDay(reportScope);
  }
  if (!latest) return empty;
  const reportLatest = await latestAnalyticsReportDate(prisma, days);
  if (reportLatest && reportLatest > latest) latest = reportLatest;
  const end = new Date(`${toDay(latest)}T00:00:00.000Z`);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - days + 1);
  end.setUTCDate(end.getUTCDate() + 1);

  const audience = breakdowns.find(isAudienceBreakdown) as AudienceDimension | undefined;
  const source: Source = audience ? "audience" : params.content === "track" ? "track" : "report";
  const byRelease = params.content !== "total";

  const read = (from: Source, by: { release: boolean; track: boolean; country: boolean; platform: boolean; date: boolean; value: boolean }) => {
    const column = (on: boolean, expression: Prisma.Sql) => (on ? expression : Prisma.sql`NULL::text`);
    const releaseId = from === "report" ? reportReleaseId : Prisma.sql`"release_id"`;
    const groups = [
      ...(by.release ? [releaseId] : []),
      ...(by.track ? [Prisma.sql`"isrc"`] : []),
      ...(by.country ? [Prisma.sql`"country"`] : []),
      ...(by.platform ? [Prisma.sql`"platform"`] : []),
      ...(by.date ? [Prisma.sql`"report_date"::date`] : []),
      ...(by.value ? [Prisma.sql`"value"`] : [])
    ];
    return prisma.$queryRaw<GroupRow[]>(Prisma.sql`
      SELECT ${column(by.release, Prisma.sql`${releaseId}::text`)} AS release_id,
             ${column(by.track, Prisma.sql`"isrc"`)} AS isrc,
             ${column(by.track, Prisma.sql`MAX("track_name")`)} AS track_name,
             ${column(by.country, Prisma.sql`"country"`)} AS country,
             ${column(by.platform, Prisma.sql`"platform"`)} AS platform,
             ${column(by.date, Prisma.sql`"report_date"::date::text`)} AS day,
             ${column(by.value, Prisma.sql`"value"`)} AS value,
             SUM("streams") AS streams, SUM("pay_streams") AS pay_streams, COUNT(*) OVER () AS total_rows
      FROM ${SOURCE_TABLES[from]}
      WHERE ${from === "report" ? reportScope : owned} AND "report_date" >= ${sqlTimestamp(start)} AND "report_date" < ${sqlTimestamp(end)}
        ${platform && from !== "audience" ? Prisma.sql`AND "platform" = ${platform}` : Prisma.empty}
        ${country && from === "report" ? Prisma.sql`AND "country" IN (${Prisma.join(country)})` : Prisma.empty}
        ${from === "audience" ? Prisma.sql`AND "dimension" = ${audience ?? ""}` : Prisma.empty}
      ${groups.length > 0 ? Prisma.sql`GROUP BY ${Prisma.join(groups)}` : Prisma.empty}
      HAVING SUM("streams") > 0 OR SUM("pay_streams") > 0
      ORDER BY SUM("streams") DESC
      LIMIT ${ANALYTICS_TABLE_LIMIT}
    `);
  };

  const none = { release: false, track: false, country: false, platform: false, date: false, value: false };
  const optional = <T,>(query: Promise<T[]>) =>
    query.catch((error: unknown) => {
      // The listener and track tables may be missing on an older database.
      if (/does not exist|42P01/u.test(error instanceof Error ? error.message : String(error))) return [] as T[];
      throw error;
    });

  const [groups, covered, totals, tracks] = await Promise.all([
    optional(read(source, {
      release: byRelease,
      track: params.content === "track",
      country: breakdowns.includes("country"),
      platform: breakdowns.includes("platform"),
      date: breakdowns.includes("date"),
      value: Boolean(audience)
    })),
    source === "report" ? Promise.resolve([] as GroupRow[]) : optional(read(source, { ...none, release: true })),
    source === "report" ? Promise.resolve([] as GroupRow[]) : read("report", { ...none, release: true }),
    params.content === "track"
      ? prisma.track.findMany({ where: { releaseId: { in: releaseIds } }, select: { title: true, isrc: true, releaseId: true } })
      : Promise.resolve([] as Array<{ title: string; isrc: string | null; releaseId: string }>)
  ]);

  const byId = new Map(releases.flatMap((release) => [
    [release.id, release] as const,
    ...(release.upc ? [[normalizeAnalyticsUpc(release.upc), release] as const] : [])
  ]));
  const trackTitles = new Map(tracks.map((track) => [`${track.releaseId}:${(track.isrc ?? "").toUpperCase()}`, track.title]));

  const rows = new Map<string, AnalyticsTableRowResponse>();
  const add = (group: GroupRow, missing: boolean) => {
    const release = group.release_id ? byId.get(group.release_id) : undefined;
    const value = audience ? (missing ? "none" : audienceDisplayValue(audience, group.value ?? "unknown")) : null;
    const isrc = group.isrc && !group.isrc.startsWith("#") ? group.isrc : null;
    const country = group.country ? analyticsCountryKey(group.country) : null;
    const key = [group.release_id, group.isrc, country, group.platform, group.day, value, missing ? "missing" : ""].join("|");
    const known = rows.get(key);
    if (known) {
      known.streams += Number(group.streams ?? 0);
      known.pay_streams += Number(group.pay_streams ?? 0);
      return;
    }
    rows.set(key, {
      key,
      release_id: byRelease ? release?.id ?? null : null,
      title: !byRelease
        ? null
        : params.content === "track"
          ? trackTitles.get(`${group.release_id}:${(isrc ?? "").toUpperCase()}`) ?? group.track_name ?? release?.title ?? "Без названия"
          : release?.title ?? "Без названия",
      release_title: release?.title ?? null,
      artist: release ? release.performer?.trim() || release.user.name : null,
      upc: release?.upc ?? null,
      isrc,
      country,
      platform: group.platform,
      date: group.day,
      audience: audience ? (missing ? null : audienceValueLabel(audience, value ?? "unknown")) : null,
      streams: Number(group.streams ?? 0),
      pay_streams: Number(group.pay_streams ?? 0)
    });
  };

  groups.forEach((group) => add(group, false));
  // A release whose report came without this breakdown keeps its plays in the table instead of vanishing.
  const known = new Set(covered.map((row) => row.release_id));
  const missing = totals.filter((row) => !known.has(row.release_id));
  if (byRelease) {
    missing.forEach((row) => add(row, true));
  } else if (missing.length > 0) {
    add(
      {
        ...missing[0],
        release_id: null,
        streams: missing.reduce((sum, row) => sum + Number(row.streams ?? 0), 0),
        pay_streams: missing.reduce((sum, row) => sum + Number(row.pay_streams ?? 0), 0)
      },
      true
    );
  }

  const list = [...rows.values()].sort((a, b) => b.streams - a.streams);
  const fromDatabase = Number(groups[0]?.total_rows ?? 0);
  end.setUTCDate(end.getUTCDate() - 1);
  return {
    breakdowns,
    rows: list,
    total_rows: fromDatabase > ANALYTICS_TABLE_LIMIT ? fromDatabase : list.length,
    from: toDay(start),
    to: toDay(end)
  };
}
