import { randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { sqlTimestamp } from "@/lib/analytics-window";

/**
 * Whole rows of the distributor's report: track, country, platform, device, OS, age and gender together.
 * The other analytics tables keep these apart, so only this one can answer with several listener columns.
 */
export type AnalyticsDetailRow = {
  user_id: string;
  release_id: string;
  upc: string;
  isrc: string;
  track_name: string | null;
  report_date: Date;
  period_days: number;
  country: string;
  platform: string;
  device: string;
  os: string;
  age: string;
  gender: string;
  streams: number;
  pay_streams: number;
};

const INSERT_CHUNK = 5000;
const DAY_MS = 86_400_000;

async function ensureAnalyticsDetailTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS "icecream"."analytics_detail_snapshots" (
      "id" UUID NOT NULL PRIMARY KEY,
      "user_id" UUID NOT NULL,
      "release_id" UUID NOT NULL REFERENCES "icecream"."release"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      "upc" TEXT NOT NULL,
      "isrc" VARCHAR(16) NOT NULL,
      "track_name" TEXT,
      "report_date" TIMESTAMP(3) NOT NULL,
      "period_days" INTEGER NOT NULL,
      "country" TEXT NOT NULL,
      "platform" TEXT NOT NULL,
      "device" VARCHAR(64) NOT NULL,
      "os" VARCHAR(64) NOT NULL,
      "age" VARCHAR(64) NOT NULL,
      "gender" VARCHAR(64) NOT NULL,
      "streams" INTEGER NOT NULL,
      "pay_streams" INTEGER NOT NULL
    )
  `;
  await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "analytics_detail_snapshots_release_idx" ON "icecream"."analytics_detail_snapshots"("release_id", "period_days", "report_date")`;
  await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "analytics_detail_snapshots_upc_idx" ON "icecream"."analytics_detail_snapshots"("upc", "period_days", "report_date")`;
  await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "analytics_detail_snapshots_date_idx" ON "icecream"."analytics_detail_snapshots"("report_date")`;
}

/** Drops the whole rows of these days; fails when nothing has been stored yet, which the caller may ignore. */
export async function clearAnalyticsDetail(prisma: PrismaClient, reportDates: Date[]): Promise<void> {
  if (reportDates.length === 0) return;
  await prisma.$executeRaw(Prisma.sql`
    DELETE FROM "icecream"."analytics_detail_snapshots" WHERE "report_date" IN (${Prisma.join(reportDates.map(sqlTimestamp))})
  `);
}

/**
 * Replaces the days of the report. Rows may be empty: a file without all the columns must not leave
 * the previous details next to its new numbers. Days that fell out of the period are dropped.
 */
export async function replaceAnalyticsDetail(
  prisma: PrismaClient,
  params: { rows: AnalyticsDetailRow[]; reportDates: Date[]; periodDays: number; timeoutMs: number }
): Promise<number> {
  const { rows, reportDates, periodDays } = params;
  if (reportDates.length === 0) return 0;
  await ensureAnalyticsDetailTable(prisma);
  const newest = reportDates.reduce((max, date) => Math.max(max, date.getTime()), 0);
  const oldest = new Date(newest - (periodDays + 7) * DAY_MS);

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "icecream"."analytics_detail_snapshots"
        WHERE "report_date" IN (${Prisma.join(reportDates.map(sqlTimestamp))})
           OR ("period_days" = ${periodDays} AND "report_date" < ${sqlTimestamp(oldest)})
      `);
      for (let index = 0; index < rows.length; index += INSERT_CHUNK) {
        const chunk = rows.slice(index, index + INSERT_CHUNK);
        const text = (read: (row: AnalyticsDetailRow) => string | null) => chunk.map(read);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "icecream"."analytics_detail_snapshots"
            ("id", "user_id", "release_id", "upc", "isrc", "track_name", "report_date", "period_days",
             "country", "platform", "device", "os", "age", "gender", "streams", "pay_streams")
          SELECT id::uuid, user_id::uuid, release_id::uuid, upc, isrc, track_name, day::timestamp(3), ${periodDays}::int,
                 country, platform, device, os, age, gender, streams, pay_streams
          FROM unnest(
            ${chunk.map(() => randomUUID())}::text[], ${text((row) => row.user_id)}::text[], ${text((row) => row.release_id)}::text[],
            ${text((row) => row.upc)}::text[], ${text((row) => row.isrc)}::text[], ${text((row) => row.track_name)}::text[],
            ${text((row) => row.report_date.toISOString().slice(0, 23).replace("T", " "))}::text[],
            ${text((row) => row.country)}::text[], ${text((row) => row.platform)}::text[], ${text((row) => row.device)}::text[],
            ${text((row) => row.os)}::text[], ${text((row) => row.age)}::text[], ${text((row) => row.gender)}::text[],
            ${chunk.map((row) => row.streams)}::int[], ${chunk.map((row) => row.pay_streams)}::int[]
          ) AS t(id, user_id, release_id, upc, isrc, track_name, day, country, platform, device, os, age, gender, streams, pay_streams)
        `);
      }
    },
    { maxWait: 10_000, timeout: params.timeoutMs }
  );
  return rows.length;
}
