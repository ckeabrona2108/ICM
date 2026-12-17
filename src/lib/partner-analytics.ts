import { createHash, createHmac } from "node:crypto";

import { Prisma } from "@prisma/client";

import type { PartnerAccount } from "@/lib/partner-account";
import { partnerWorkspaceEnabled } from "@/lib/partner-project-schema";
import { readShowcaseCabinet, resolvePublishedTarget } from "@/lib/partner-showcase";
import { prisma } from "@/lib/prisma";
import { getRequestIp } from "@/lib/rate-limit";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { SITE_URL } from "@/lib/site-metadata";

const DAY_MS = 86_400_000;
const VIEW_INTERVAL_MS = 30 * 60_000;
type AnalyticsPeriod = "7" | "30" | "90" | "all";

export function partnerAnalyticsEnabled() {
  return process.env.PARTNERS_V2_ENABLED === "true" && process.env.PARTNER_ANALYTICS_ENABLED === "true";
}

export function partnerVisitorDigest(request: Request) {
  if (!partnerAnalyticsEnabled() || request.headers.get("dnt") === "1" || request.headers.get("sec-gpc") === "1") return null;
  const secret = process.env.PARTNER_ANALYTICS_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  const agent = request.headers.get("user-agent")?.trim().slice(0, 400);
  if (!secret || !agent) return null;
  return createHmac("sha256", secret).update(`partner-visitor:${getRequestIp(request)}:${agent}`).digest("hex");
}

function referringHost(referrer: string) {
  if (!referrer) return null;
  try {
    const url = new URL(referrer);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    const siteHost = new URL(SITE_URL).hostname;
    if (url.hostname === siteHost || /(^|\.)icecreammusic\.net$/u.test(url.hostname)) return null;
    return url.hostname.slice(0, 180);
  } catch {
    return null;
  }
}

export async function recordPartnerView({
  partnerSlug, serviceSlug, visitorDigest, referrer, userId, now = new Date()
}: {
  partnerSlug: string; serviceSlug?: string; visitorDigest: string; referrer: string; userId?: string; now?: Date;
}) {
  return prisma.$transaction(async (db) => {
    const target = await resolvePublishedTarget(db, partnerSlug, serviceSlug);
    if (target.ownerId === userId) return null;
    const serviceId = target.service?.id ?? null;
    const bucket = Math.floor(now.getTime() / VIEW_INTERVAL_MS);
    const id = createHash("sha256").update(JSON.stringify([target.partnerId, serviceId, visitorDigest, bucket])).digest("hex");
    await db.partner_showcase_views.createMany({
      data: {
        id, partner_id: target.partnerId, service_id: serviceId, service_title: target.service?.title ?? null,
        visitor_digest: visitorDigest, source: referringHost(referrer), created_at: now
      },
      skipDuplicates: true
    });
    return { partnerId: target.partnerId };
  });
}

async function countIssuedReleases(userId: string, start?: Date) {
  const candidates = await prisma.release.findMany({
    where: { userId, status: "approved", startDate: { lte: new Date(), ...(start ? { gte: start } : {}) } },
    select: { roles: true, platform_matches: { where: { status: "ok", last_url: { not: null } }, select: { id: true }, take: 1 } }
  });
  return candidates.filter(({ roles, platform_matches }) =>
    platform_matches.length > 0 || getReleaseLifecycleStatus("approved", roles) === "dsp_confirmed"
  ).length;
}

async function readProjectMetrics(partnerId: string, start?: Date) {
  if (!partnerWorkspaceEnabled()) return null;
  const where = { partner_id: partnerId };
  const created = start ? { created_at: { gte: start } } : {};
  const conditional = start ? Prisma.sql`AND r."startDate" >= ${start}` : Prisma.empty;
  const [createdProjects, completedProjects, projectDrafts, activeProjects, published] = await Promise.all([
    prisma.partner_projects.count({ where: { ...where, ...created } }),
    prisma.partner_projects.count({ where: {
      ...where, status: "completed", ...(start ? { updated_at: { gte: start } } : {})
    } }),
    prisma.partner_projects.count({ where: {
      ...where, release_drafted_at: start ? { gte: start } : { not: null }
    } }),
    prisma.partner_projects.count({ where: { ...where, status: { notIn: ["completed", "cancelled"] } } }),
    prisma.$queryRaw<{ roles: unknown; linked: boolean }[]>`
      SELECT r.roles, EXISTS (
        SELECT 1 FROM icecream.release_platform_matches m
        WHERE m.release_id = r.id AND m.status = 'ok' AND m.last_url IS NOT NULL
      ) AS linked
      FROM icecream.partner_projects p JOIN icecream.release r ON r.id = p.release_id
      WHERE p.partner_id = ${partnerId}::uuid AND r.status = 'approved' AND r."startDate" <= now() ${conditional}
    `
  ]);
  return {
    activeProjects, createdProjects, completedProjects, projectDrafts,
    projectReleases: published.filter(({ roles, linked }) => linked || getReleaseLifecycleStatus("approved", roles) === "dsp_confirmed").length
  };
}

export async function readPartnerAnalytics(partner: PartnerAccount, period: AnalyticsPeriod) {
  const start = period === "all" ? undefined : new Date(Date.now() - Number(period) * DAY_MS);
  const partnerId = partner.id;
  const where = { partner_id: partnerId, ...(start ? { created_at: { gte: start } } : {}) };
  const requestsEnabled = process.env.PARTNER_REQUESTS_ENABLED === "true";
  const cohortWhere = start ? Prisma.sql`AND v.created_at >= ${start}` : Prisma.empty;
  const [base, daily, popularServices, sources, confirmedRequests, registeredUsers, issuedReleases, cabinet, projects, convertedRequests] =
    await Promise.all([
      prisma.$queryRaw<{
        showcase_views: number; service_views: number; unique_visitors: number; converted_visitors: number;
      }[]>`
        SELECT count(*) FILTER (WHERE v.service_id IS NULL)::integer AS showcase_views,
          count(*) FILTER (WHERE v.service_id IS NOT NULL)::integer AS service_views,
          count(DISTINCT v.visitor_digest)::integer AS unique_visitors,
          count(DISTINCT v.visitor_digest) FILTER (WHERE ${requestsEnabled} AND EXISTS (
            SELECT 1 FROM icecream.partner_requests r
            WHERE r.partner_id = v.partner_id AND r.visitor_digest = v.visitor_digest AND r.confirmed_at >= v.created_at
          ))::integer AS converted_visitors
        FROM icecream.partner_showcase_views v WHERE v.partner_id = ${partnerId}::uuid ${cohortWhere}
      `,
      prisma.$queryRaw<{ day: string; views: number }[]>`
        SELECT to_char(v.created_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD') AS day, count(*)::integer AS views
        FROM icecream.partner_showcase_views v
        WHERE v.partner_id = ${partnerId}::uuid ${cohortWhere}
        GROUP BY 1 ORDER BY 1
      `,
      prisma.$queryRaw<{ title: string; views: number }[]>`
        SELECT c.content->>'title' AS title, count(*)::integer AS views
        FROM icecream.partner_showcase_views v
        JOIN icecream.partner_showcase_services c ON c.id = v.service_id
        WHERE v.partner_id = ${partnerId}::uuid ${cohortWhere}
        GROUP BY c.id ORDER BY views DESC, c.id LIMIT 10
      `,
      prisma.partner_showcase_views.groupBy({
        by: ["source"], where: { ...where, source: { not: null } },
        _count: { source: true }, orderBy: { _count: { source: "desc" } }, take: 10
      }),
      requestsEnabled ? prisma.partner_requests.count({
        where: { partner_id: partnerId, confirmed_at: start ? { gte: start } : { not: null } }
      }) : 0,
      prisma.partner_showcase_attributions.count({ where }),
      countIssuedReleases(partner.userId, start),
      readShowcaseCabinet(partnerId),
      readProjectMetrics(partnerId, start),
      partnerWorkspaceEnabled() ? prisma.$queryRaw<{ count: number }[]>`
        SELECT count(*)::integer AS count FROM icecream.partner_requests r
        JOIN icecream.partner_projects p ON p.request_id = r.id AND p.partner_id = r.partner_id
        WHERE r.partner_id = ${partnerId}::uuid AND r.confirmed_at IS NOT NULL
          ${start ? Prisma.sql`AND r.confirmed_at >= ${start}` : Prisma.empty}
      ` : []
    ]);
  const [counts] = base;
  return {
    showcaseViews: counts.showcase_views,
    serviceViews: counts.service_views,
    uniqueVisitors: counts.unique_visitors,
    visitConversion: requestsEnabled && counts.unique_visitors ? counts.converted_visitors / counts.unique_visitors : null,
    daily, popularServices, sources: sources.flatMap(({ source, _count }) => source ? [{ host: source, views: _count.source }] : []),
    confirmedRequests, registeredUsers, issuedReleases, projects,
    requestConversion: projects && confirmedRequests ? (convertedRequests[0]?.count ?? 0) / confirmedRequests : null,
    publishedServices: Object.keys(cabinet.publishedServices).length,
    publishedSlug: cabinet.publishedSlug
  };
}

export async function readPartnerOverviewMetrics(partner: PartnerAccount) {
  const requestMetrics = process.env.PARTNER_REQUESTS_ENABLED === "true";
  const analytics = partnerAnalyticsEnabled();
  const where = { partner_id: partner.id };
  const [cabinet, newRequests, workingRequests, showcaseViews, registeredUsers, issuedReleases, projectMetrics] = await Promise.all([
    readShowcaseCabinet(partner.id),
    requestMetrics ? prisma.partner_requests.count({ where: { ...where, status: "new" } }) : null,
    requestMetrics ? prisma.partner_requests.count({
      where: { ...where, status: { in: ["reviewing", "needs_details", "negotiating", "accepted", "project"] } }
    }) : null,
    analytics ? prisma.partner_showcase_views.count({ where: { ...where, service_id: null } }) : null,
    analytics ? prisma.partner_showcase_attributions.count({ where }) : null,
    countIssuedReleases(partner.userId),
    partnerWorkspaceEnabled() ? prisma.partner_projects.count({ where: { ...where, status: { notIn: ["completed", "cancelled"] } } }) : null
  ]);
  return { newRequests, workingRequests, showcaseViews, registeredUsers, issuedReleases, activeProjects: projectMetrics, publishedServices: Object.keys(cabinet.publishedServices).length };
}
