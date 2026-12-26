import { Prisma, type PrismaClient } from "@prisma/client";

import { resolveReleaseUpc, toCabinetStatus } from "@/lib/cabinet-release-server";
import { plural } from "@/lib/release-delivery";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { getReleaseDeletionState } from "@/lib/release-deletion-state";

/**
 * What the assistant tells the artist on its own: a release that grows, a new playlist, a release that
 * waits for changes or comes out soon. Counted from our data, the model is not called for it.
 */
export type AssistantSignal = {
  id: string;
  kind: "changes" | "playlist" | "growth" | "upcoming" | "leader";
  releaseId: string | null;
  releaseTitle: string;
  title: string;
  text: string;
  href: string;
  /** The question sent when the artist wants advice on it. */
  prompt: string;
};

const SIGNALS_LIMIT = 4;
const DAY_MS = 86_400_000;
const GROWTH_MIN_STREAMS = 50;
const GROWTH_MIN_PERCENT = 20;
const UPCOMING_DAYS = 21;
const PLACEMENT_DAYS = 30;

const number = new Intl.NumberFormat("ru-RU");
const PLATFORM_NAMES: Record<string, string> = { VK: "VK Музыке", YANDEX: "Яндекс Музыке", APPLE: "Apple Music", SPOTIFY: "Spotify" };

export type SignalRelease = { id: string; title: string; status: string; startsAt: Date | null; note: string | null };
export type SignalStreams = { releaseId: string; current: number; previous: number };
export type SignalPlacement = { id: string; releaseId: string | null; trackTitle: string; playlistName: string; platform: string; position: string | null };

export function buildAssistantSignals(params: {
  releases: SignalRelease[];
  streams: SignalStreams[];
  placements: SignalPlacement[];
  now?: Date;
}): AssistantSignal[] {
  const now = params.now ?? new Date();
  const byId = new Map(params.releases.map((release) => [release.id, release]));
  const result: AssistantSignal[] = [];

  for (const release of params.releases.filter((item) => item.status === "changes_required").slice(0, 1)) {
    result.push({
      id: `changes:${release.id}`, kind: "changes", releaseId: release.id, releaseTitle: release.title,
      title: `«${release.title}» ждёт правок`,
      text: release.note ? release.note.slice(0, 140) : "Исправьте замечания и отправьте релиз снова.",
      href: `/dashboard/releases/${release.id}/edit`,
      prompt: `Что нужно исправить в релизе «${release.title}», чтобы его приняли?`
    });
  }

  for (const placement of params.placements.slice(0, 2)) {
    const chart = /чарт|топ|top|chart/iu.test(placement.playlistName);
    result.push({
      id: `playlist:${placement.id}`, kind: "playlist", releaseId: placement.releaseId, releaseTitle: placement.trackTitle,
      title: `«${placement.trackTitle}» ${chart ? "в чарте" : "в плейлисте"}`,
      text: `«${placement.playlistName}» в ${PLATFORM_NAMES[placement.platform] ?? placement.platform}${placement.position && /^\d+$/u.test(placement.position) ? `, ${placement.position} место` : ""}.`,
      href: "/dashboard/playlists",
      prompt: `Мой трек «${placement.trackTitle}» попал в «${placement.playlistName}». Как этим воспользоваться?`
    });
  }

  const growing = params.streams
    .filter((row) => row.previous > 0 && row.current >= GROWTH_MIN_STREAMS && byId.has(row.releaseId))
    .map((row) => ({ ...row, percent: Math.round(((row.current - row.previous) / row.previous) * 100) }))
    .filter((row) => row.percent >= GROWTH_MIN_PERCENT)
    .sort((a, b) => b.current - b.previous - (a.current - a.previous))[0];
  if (growing) {
    const release = byId.get(growing.releaseId)!;
    result.push({
      id: `growth:${release.id}`, kind: "growth", releaseId: release.id, releaseTitle: release.title,
      title: `«${release.title}» растёт: +${growing.percent}%`,
      text: `${number.format(growing.current)} ${plural(growing.current, "прослушивание", "прослушивания", "прослушиваний")} за 7 дней, неделей раньше было ${number.format(growing.previous)}.`,
      href: "/dashboard/statistics",
      prompt: `У релиза «${release.title}» растут прослушивания. Что сделать сейчас, чтобы закрепить рост?`
    });
  }

  const upcoming = params.releases
    .filter((release) => release.startsAt && ["approved", "moderation", "pending_verification", "distributed"].includes(release.status))
    .map((release) => ({ release, days: Math.ceil((release.startsAt!.getTime() - now.getTime()) / DAY_MS) }))
    .filter((item) => item.days > 0 && item.days <= UPCOMING_DAYS)
    .sort((a, b) => a.days - b.days)[0];
  if (upcoming) {
    const { release, days } = upcoming;
    result.push({
      id: `upcoming:${release.id}`, kind: "upcoming", releaseId: release.id, releaseTitle: release.title,
      title: `«${release.title}» выходит через ${days} ${plural(days, "день", "дня", "дней")}`,
      text: release.status === "approved" || release.status === "distributed" ? "Самое время готовить посты и ролики." : "Релиз ещё на проверке.",
      href: "/dashboard/releases?tab=upcoming",
      prompt: `Релиз «${release.title}» выходит через ${days} ${plural(days, "день", "дня", "дней")}. Составь короткий план подготовки по дням.`
    });
  }

  if (!growing) {
    const leader = params.streams.filter((row) => row.current >= GROWTH_MIN_STREAMS && byId.has(row.releaseId)).sort((a, b) => b.current - a.current)[0];
    if (leader) {
      const release = byId.get(leader.releaseId)!;
      result.push({
        id: `leader:${release.id}`, kind: "leader", releaseId: release.id, releaseTitle: release.title,
        title: `«${release.title}» слушают чаще всего`,
        text: `${number.format(leader.current)} ${plural(leader.current, "прослушивание", "прослушивания", "прослушиваний")} за последние 7 дней.`,
        href: "/dashboard/statistics",
        prompt: `Чаще всего у меня слушают «${release.title}». Как продвинуть его дальше?`
      });
    }
  }
  return result.slice(0, SIGNALS_LIMIT);
}

/** Streams per release over the last week of data and over the week before it. */
async function loadWeeklyStreams(prisma: PrismaClient, userId: string): Promise<SignalStreams[]> {
  const rows = await prisma.$queryRaw<Array<{ release_id: string; current: bigint | null; previous: bigint | null }>>(Prisma.sql`
    WITH latest AS (
      SELECT MAX("report_date")::date AS day FROM "icecream"."analytics_report_snapshots"
      WHERE "user_id" = CAST(${userId} AS uuid) AND "period_days" = 30
    )
    SELECT s."release_id",
           SUM(s."streams") FILTER (WHERE s."report_date"::date > latest.day - 7) AS "current",
           SUM(s."streams") FILTER (WHERE s."report_date"::date <= latest.day - 7) AS "previous"
    FROM "icecream"."analytics_report_snapshots" s, latest
    WHERE s."user_id" = CAST(${userId} AS uuid) AND s."period_days" = 30 AND s."report_date"::date > latest.day - 14
    GROUP BY s."release_id"
  `);
  return rows.map((row) => ({ releaseId: row.release_id, current: Number(row.current ?? 0), previous: Number(row.previous ?? 0) }));
}

export async function getAssistantSignals(prisma: PrismaClient, userId: string, now: Date = new Date()): Promise<AssistantSignal[]> {
  const [releases, streams, placements] = await Promise.all([
    prisma.release.findMany({
      where: { userId },
      select: { id: true, title: true, status: true, confirmed: true, roles: true, upc: true, date: true, startDate: true, rejectReason: true, moderatorComment: true },
      orderBy: { date: "desc" }
    }),
    loadWeeklyStreams(prisma, userId).catch(() => []),
    prisma.$queryRaw<SignalPlacement[]>(Prisma.sql`
      SELECT "id", "releaseId", COALESCE(NULLIF("trackTitle", ''), 'Без названия') AS "trackTitle", "playlistName", "platform", "position"
      FROM "icecream"."playlist_placements"
      WHERE "userId" = CAST(${userId} AS uuid) AND "createdAt" >= ${new Date(now.getTime() - PLACEMENT_DAYS * DAY_MS)}
      ORDER BY "createdAt" DESC LIMIT 2
    `).catch(() => [])
  ]);
  return buildAssistantSignals({
    now,
    streams,
    placements,
    releases: releases
      .filter((release) => getReleaseDeletionState(release.roles)?.status !== "deleted" && !isReleaseHiddenFromCabinet(release.roles))
      .map((release) => ({
        id: release.id,
        title: release.title?.trim() || "Без названия",
        status: toCabinetStatus(release.status, release.confirmed, release.roles, resolveReleaseUpc({ upc: release.upc, roles: release.roles })),
        startsAt: release.startDate ?? release.date,
        note: release.moderatorComment?.trim() || release.rejectReason?.trim() || null
      }))
  });
}
