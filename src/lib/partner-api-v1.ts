import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";
import { NextResponse } from "next/server";

import { getActivePartnerById, partnerHostFor, type PartnerAccount } from "@/lib/partner-account";
import { authenticatePartnerApiKey, type PartnerApiKeyIdentity } from "@/lib/partner-api-keys";
import { partnerApiAccessState, partnerApiHasPlatform, partnerApiPlan, partnerApiPlatformOpen, type PartnerApiAccessState } from "@/lib/partner-api-plans";
import { readPartnerApiSubscription } from "@/lib/partner-api-subscription";
import { listPartnerPlatformArtists, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { listPartnerPlatformReleases, type PartnerPlatformReleaseItem } from "@/lib/partner-platform-release";
import { deliverPartnerWebhookSafe } from "@/lib/partner-platform-webhooks";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { listUserReports } from "@/lib/report-service";

/**
 * Public API v1 of a partner platform. A key belongs to one partner and sees only that partner's
 * artists, releases, statistics and reports. Commission and anything of ICECREAMMUSIC itself never
 * appear here. Errors: { error: { code, message } }.
 */
export interface PartnerApiContext {
  key: PartnerApiKeyIdentity;
  partner: PartnerAccount;
  state: PartnerApiAccessState;
  /** Writes are allowed (paid or in the grace days) and the key is live. */
  canWrite: boolean;
  test: boolean;
}

export function apiError(status: number, code: string, message: string): Response {
  return NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

export function apiJson(data: unknown, status = 200): Response {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function withPartnerApi(
  request: Request,
  handler: (context: PartnerApiContext) => Promise<Response>,
  options: { write?: boolean } = {}
): Promise<Response> {
  const key = await authenticatePartnerApiKey(prisma, request.headers.get("authorization"));
  if (!key) return apiError(401, "unauthorized", "Нужен действующий ключ: заголовок Authorization: Bearer icm_live_…");
  const limited = enforceRateLimit({ key: `partner-api-v1:${key.keyId}`, limit: 120, windowMs: 60 * 1000 });
  if (limited) return apiError(429, "rate_limited", "Не больше 120 запросов в минуту на ключ.");
  const partner = await getActivePartnerById(prisma, key.partnerId);
  if (!partner) return apiError(403, "partner_disabled", "Партнёрский кабинет выключен.");
  const state = partnerApiAccessState(await readPartnerApiSubscription(prisma, partner.id));
  if (!partnerApiHasPlatform(state)) return apiError(403, "no_access", "Доступ к API не оплачен.");
  const canWrite = partnerApiPlatformOpen(state);
  if (options.write && !canWrite) return apiError(402, "subscription_inactive", "Подписка не оплачена: доступно только чтение.");
  try {
    return await handler({ key, partner, state, canWrite, test: key.mode === "test" });
  } catch (error) {
    console.error("[partner-api-v1] request failed", { partnerId: partner.id, url: request.url, error });
    return apiError(500, "internal", "Ошибка на нашей стороне. Попробуйте ещё раз.");
  }
}

export function readPaging(request: Request): { limit: number; offset: number } {
  const params = new URL(request.url).searchParams;
  const limit = Math.min(Math.max(Number(params.get("limit")) || 50, 1), 200);
  const offset = Math.max(Number(params.get("offset")) || 0, 0);
  return { limit, offset };
}

// ---------- me ----------

export async function apiMe(context: PartnerApiContext) {
  const [subscription, settings] = await Promise.all([readPartnerApiSubscription(prisma, context.partner.id), readPartnerPlatformSettings(prisma, context.partner.id)]);
  const plan = subscription.planId ? partnerApiPlan(subscription.planId) : null;
  return {
    partner: {
      id: context.partner.id,
      brandName: context.partner.brandName,
      address: settings.domain?.status === "active" ? settings.domain.host : partnerHostFor(context.partner.slug),
      registerUrl: `https://${settings.domain?.status === "active" ? settings.domain.host : partnerHostFor(context.partner.slug)}/register`
    },
    subscription: { plan: plan?.id ?? null, state: context.state, paidUntil: subscription.lifetime ? null : subscription.paidUntil, lifetime: subscription.lifetime },
    prices: settings.prices,
    key: { mode: context.key.mode }
  };
}

// ---------- artists ----------

export async function apiArtists(context: PartnerApiContext, paging: { limit: number; offset: number }) {
  const settings = await readPartnerPlatformSettings(prisma, context.partner.id);
  const artists = await listPartnerPlatformArtists(prisma, context.partner.id);
  return {
    total: artists.length,
    items: artists.slice(paging.offset, paging.offset + paging.limit).map((artist) => ({
      id: artist.userId,
      name: artist.name,
      email: artist.email,
      joinedAt: artist.createdAt,
      contractSigned: Boolean(settings.liveContract && artist.contractVersion === settings.liveContract.version),
      contractSignedAt: artist.contractSignedAt,
      releases: artist.releases
    }))
  };
}

// ---------- releases ----------

/** One status a partner's site can show: the platform step first, then our moderation's answer. */
export function apiReleaseStatus(item: Pick<PartnerPlatformReleaseItem, "mark" | "lifecycle">): string {
  if (item.mark.state !== "sent") return item.mark.state;
  switch (item.lifecycle) {
    case "approved":
    case "distributed":
    case "dsp_confirmed":
      return "approved";
    case "changes_required":
      return "changes_required";
    case "rejected":
      return "rejected";
    default:
      return "moderation";
  }
}

const RELEASE_STATUSES = new Set(["awaiting_payment", "review", "returned", "moderation", "approved", "changes_required", "rejected"]);

/** Covers stored with us come as /api/… paths: a partner's site needs the whole address. */
export function absoluteUrl(url: string | null): string | null {
  return url && url.startsWith("/") ? `${appUrl()}${url}` : url;
}

function appUrl(): string {
  return (process.env.NEXTAUTH_URL?.trim() || "https://www.icecreammusic.net").replace(/\/+$/u, "");
}

export async function apiReleases(context: PartnerApiContext, request: Request) {
  const paging = readPaging(request);
  const status = new URL(request.url).searchParams.get("status");
  if (status && !RELEASE_STATUSES.has(status)) return null;
  const all = (await listPartnerPlatformReleases(prisma, context.partner.id)).filter((item) => !status || apiReleaseStatus(item) === status);
  const page = all.slice(paging.offset, paging.offset + paging.limit);
  const links = await prisma.promo_links.findMany({ where: { releaseId: { in: page.map((item) => item.id) } }, select: { releaseId: true, shortName: true } });
  const linkBy = new Map(links.map((link) => [link.releaseId, `${appUrl()}/l/${link.shortName}`]));
  return { total: all.length, items: page.map((item) => releaseSummary(item, linkBy.get(item.id) ?? null)) };
}

function releaseSummary(item: PartnerPlatformReleaseItem, smartLink: string | null) {
  return {
    id: item.id,
    title: item.title,
    performer: item.performer,
    type: item.type,
    releaseDate: item.date.slice(0, 10),
    coverUrl: absoluteUrl(item.coverUrl),
    status: apiReleaseStatus(item),
    upc: item.upc,
    smartLink,
    artist: { id: item.mark.artistUserId, name: item.artistName },
    priceRub: item.mark.priceRub,
    paid: Boolean(item.mark.paid),
    returnedReason: item.mark.returnedReason,
    submittedAt: item.mark.submittedAt,
    sentAt: item.mark.sentAt,
    source: item.mark.source === "api" ? "api" : "cabinet"
  };
}

export async function apiRelease(context: PartnerApiContext, releaseId: string) {
  if (!/^[0-9a-f-]{36}$/iu.test(releaseId)) return null;
  const item = (await listPartnerPlatformReleases(prisma, context.partner.id)).find((release) => release.id === releaseId);
  if (!item) return null;
  const [tracks, link] = await Promise.all([
    prisma.track.findMany({ where: { releaseId }, select: { id: true, title: true, subtitle: true, isrc: true, index: true }, orderBy: { index: "asc" } }),
    prisma.promo_links.findFirst({ where: { releaseId }, select: { shortName: true } })
  ]);
  return {
    ...releaseSummary(item, link ? `${appUrl()}/l/${link.shortName}` : null),
    tracks: tracks.map((track) => ({ id: track.id, position: track.index, title: track.title, subtitle: track.subtitle, isrc: track.isrc }))
  };
}

// ---------- statistics ----------

const DAY = 24 * 60 * 60 * 1000;

function parseDay(value: string | null, fallback: Date): Date | null {
  if (!value) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null;
  const day = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(day.getTime()) ? null : day;
}

/**
 * Streams from the platforms' reports for the partner's releases: totals by day, platform,
 * country and release. Platforms report with a delay, so the last days may be empty.
 */
export async function apiStats(context: PartnerApiContext, request: Request) {
  const params = new URL(request.url).searchParams;
  const to = parseDay(params.get("to"), new Date());
  const from = parseDay(params.get("from"), new Date(Date.now() - 30 * DAY));
  if (!to || !from || from > to || to.getTime() - from.getTime() > 366 * DAY) return null;
  const releaseId = params.get("releaseId");
  if (releaseId && !/^[0-9a-f-]{36}$/iu.test(releaseId)) return null;
  const where: Prisma.analytics_report_snapshotsWhereInput = {
    user_id: context.partner.userId,
    report_date: { gte: from, lte: new Date(to.getTime() + DAY - 1) },
    ...(releaseId ? { release_id: releaseId } : {})
  };
  const [byDay, byPlatform, byCountry, byRelease] = await Promise.all([
    prisma.analytics_report_snapshots.groupBy({ by: ["report_date"], where, _sum: { streams: true, pay_streams: true }, orderBy: { report_date: "asc" } }),
    prisma.analytics_report_snapshots.groupBy({ by: ["platform"], where, _sum: { streams: true }, orderBy: { _sum: { streams: "desc" } }, take: 50 }),
    prisma.analytics_report_snapshots.groupBy({ by: ["country"], where, _sum: { streams: true }, orderBy: { _sum: { streams: "desc" } }, take: 50 }),
    prisma.analytics_report_snapshots.groupBy({ by: ["release_id"], where, _sum: { streams: true }, orderBy: { _sum: { streams: "desc" } }, take: 200 })
  ]);
  const total = byDay.reduce((sum, row) => sum + (row._sum.streams ?? 0), 0);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    streams: total,
    days: byDay.map((row) => ({ date: row.report_date.toISOString().slice(0, 10), streams: row._sum.streams ?? 0, paidStreams: row._sum.pay_streams ?? 0 })),
    platforms: byPlatform.map((row) => ({ platform: row.platform ?? "other", streams: row._sum.streams ?? 0 })),
    countries: byCountry.map((row) => ({ country: row.country, streams: row._sum.streams ?? 0 })),
    releases: byRelease.map((row) => ({ releaseId: row.release_id, streams: row._sum.streams ?? 0 }))
  };
}

// ---------- reports ----------

/** Quarterly royalty reports of the partner (what we pay him), newest first. */
export async function apiReports(context: PartnerApiContext) {
  const reports = await listUserReports(prisma, context.partner.userId);
  return {
    items: reports.map((report) => ({
      id: report.id,
      quarter: report.quarterLabel,
      periodStart: report.periodStart,
      periodEnd: report.periodEnd,
      amount: report.amount,
      currency: report.currency,
      status: report.lifecycleState,
      platforms: report.platformTotals
    }))
  };
}

// ---------- applications from the partner's site ----------

export interface PartnerSiteApplication {
  id: string;
  name: string;
  contact: string;
  message: string | null;
  source: string | null;
  createdAt: string;
}

const APPLICATIONS_KEY = (partnerId: string) => `partner_platform_applications:${partnerId}`;
const MAX_STORED_APPLICATIONS = 500;

function parseApplications(value: unknown): PartnerSiteApplication[] {
  return Array.isArray(value) ? (value.filter((item) => item && typeof item === "object" && typeof (item as PartnerSiteApplication).id === "string") as PartnerSiteApplication[]) : [];
}

export async function listPartnerSiteApplications(db: PrismaClient, partnerId: string): Promise<PartnerSiteApplication[]> {
  const row = await db.platform_settings.findUnique({ where: { key: APPLICATIONS_KEY(partnerId) }, select: { value_json: true } });
  return parseApplications(row?.value_json);
}

/** An application a visitor left on the partner's site: kept for the partner, newest first, 500 at most. */
export async function apiCreateApplication(context: PartnerApiContext, body: unknown): Promise<PartnerSiteApplication | string> {
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const line = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "");
  const name = line(raw.name, 120);
  const contact = line(raw.contact ?? raw.email ?? raw.phone, 160);
  const message = typeof raw.message === "string" ? raw.message.trim().slice(0, 4000) || null : null;
  if (name.length < 2) return "name: укажите имя.";
  if (contact.length < 5) return "contact: укажите email, телефон или Telegram.";
  const application: PartnerSiteApplication = { id: randomUUID(), name, contact, message, source: line(raw.source, 200) || null, createdAt: new Date().toISOString() };
  if (context.test) return application;
  const key = APPLICATIONS_KEY(context.partner.id);
  await prisma.$transaction(async (tx) => {
    await tx.platform_settings.upsert({ where: { key }, create: { id: randomUUID(), key, value_json: [] as Prisma.InputJsonValue }, update: {} });
    await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${key} FOR UPDATE`;
    const row = await tx.platform_settings.findUnique({ where: { key }, select: { value_json: true } });
    const next = [application, ...parseApplications(row?.value_json)].slice(0, MAX_STORED_APPLICATIONS);
    await tx.platform_settings.update({ where: { key }, data: { value_json: next as unknown as Prisma.InputJsonValue } });
  });
  await deliverPartnerWebhookSafe(prisma, { partnerId: context.partner.id, event: "application.created", data: { ...application } });
  return application;
}
