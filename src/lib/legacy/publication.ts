import { Prisma } from "@prisma/client";

import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { getReleaseResubmission, readReleaseCopySourceId } from "@/lib/release-resubmission";
import { SMART_LINK_PLATFORM_CATALOG } from "@/lib/smart-link-platforms";

interface ReleaseIdentity {
  id: string;
  roles: unknown;
}

export function isOriginalLegacyRelease(release: ReleaseIdentity): boolean {
  const source = readReleaseCopySourceId(release.roles) ?? getReleaseResubmission(release.roles)?.sourceReleaseId;
  return (!source || source === release.id) && !isReleaseHiddenFromCabinet(release.roles);
}

// The lateral query uses the candidate release alias r and returns one row even with no evidence.
// Health checks and positive DSP reports prove publication. An approval, launch date or DSP delivery does not.
export const releasePublicationJoin = Prisma.sql`
  LEFT JOIN LATERAL (
    SELECT count(*) > 0 AS verified, array_agg(DISTINCT platform) FILTER (WHERE platform IS NOT NULL) AS platforms
    FROM (
      SELECT m.platform FROM icecream.release_platform_matches m
      WHERE m.release_id = r.id AND m.status = 'ok' AND m.checked_at IS NOT NULL AND m.last_url IS NOT NULL
      UNION ALL
      SELECT s.platform FROM icecream.analytics_report_snapshots s
      WHERE s.release_id = r.id AND s.user_id = r."userId" AND s.streams > 0
        AND s.report_date::date BETWEEN r."startDate"::date AND CURRENT_DATE
    ) source
  ) publication ON r.status = 'approved' AND r.confirmed AND r."startDate" <= now()
`;

const platformKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const platformsByName = new Map(SMART_LINK_PLATFORM_CATALOG.flatMap(({ code, label }) => [[platformKey(code), code], [platformKey(label), code]]));

export function countVerifiedPlatforms(platforms: string[]): number {
  return new Set(platforms.map((name) => platformsByName.get(platformKey(name))).filter(Boolean)).size;
}
