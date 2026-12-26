import { Prisma, type PrismaClient } from "@prisma/client";

/**
 * report_date is stored without a time zone. A Date passed to raw SQL is compared in the time zone of
 * the database session, so the value goes in as plain text and always means the same moment.
 */
export function sqlTimestamp(date: Date): Prisma.Sql {
  return Prisma.sql`CAST(CAST(${date.toISOString().slice(0, 23).replace("T", " ")} AS text) AS timestamp(3))`;
}

/** The last day of the newest report loaded for the period, the same for every artist. */
export async function latestAnalyticsReportDate(prisma: PrismaClient, days: number): Promise<Date | null> {
  try {
    const latest = await prisma.analytics_report_snapshots.aggregate({
      where: { period_days: days },
      _max: { report_date: true }
    });
    return latest?._max?.report_date ?? null;
  } catch {
    return null;
  }
}
