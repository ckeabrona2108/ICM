import { num, optional, type LegacyDb } from "./db";
import { isOriginalLegacyRelease } from "./publication";
import { cumulativeMetric } from "./series";
import type { MetricValue } from "./types";

/**
 * Distribution ownership is release.userId, including partner uploads. A project, referral,
 * credit or release claim by a customer gives the studio no rights over the customer's report.
 */
export async function collectCatalogStreams(db: LegacyDb, userId: string): Promise<MetricValue | null> {
  const candidates = await db.$queryRaw<Array<{ id: string; roles: unknown }>>`
    SELECT id::text, roles FROM icecream.release
    WHERE "userId" = ${userId}::uuid AND status = 'approved' AND confirmed AND "startDate" <= now()`;
  const ids = candidates.filter(isOriginalLegacyRelease).map(({ id }) => id);
  if (!ids.length) return cumulativeMetric([]);

  // DSP snapshots are written by the analytics importer. Collapse period variants and re-submissions
  // by UPC. One report day under investigation suppresses every variant, even after re-import.
  const days = await optional(() => db.$queryRaw<Array<{ day: Date; streams: bigint }>>`
    WITH cells AS (
      SELECT COALESCE(NULLIF(btrim(r.upc), ''), NULLIF(btrim(s.upc), ''), r.id::text) AS recording,
        s.report_date::date AS day, upper(btrim(s.country)), lower(btrim(COALESCE(s.platform, ''))),
        MAX(s.streams) AS streams, bool_or(x.release_id IS NOT NULL) AS excluded
      FROM icecream.analytics_report_snapshots s
      JOIN icecream.release r ON r.id = s.release_id AND r."userId" = s.user_id
      LEFT JOIN icecream.legacy_catalog_exclusions x ON x.release_id = s.release_id AND x.report_day = s.report_date::date
      WHERE s.user_id = ${userId}::uuid AND s.release_id = ANY(${ids}::uuid[])
        AND s.report_date::date BETWEEN r."startDate"::date AND CURRENT_DATE
      GROUP BY 1, 2, 3, 4
    )
    SELECT day, SUM(streams)::bigint AS streams FROM cells WHERE NOT excluded GROUP BY day ORDER BY day`);
  if (!days) return null;
  return cumulativeMetric(days.map(({ day, streams }) => ({ at: new Date(day), amount: num(streams) })));
}
