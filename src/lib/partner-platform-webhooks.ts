import { createHmac, randomBytes, randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import {
  PartnerPlatformError,
  readPartnerPlatformSettings,
  sealPartnerSecret,
  unsealPartnerSecret,
  updatePartnerPlatformSettings
} from "@/lib/partner-platform";
import { notifyPlatformArtistDecisionSafe } from "@/lib/partner-platform-notify";
import { readPartnerPlatformMark } from "@/lib/partner-platform-release";

/**
 * Webhooks of a partner platform: on each event we POST JSON to the partner's address, signed
 * with HMAC-SHA256 so his site can tell our calls from forged ones.
 *
 *   X-ICM-Event: release.approved
 *   X-ICM-Signature: t=1766400000,v1=<hex hmac of "t.body" with the webhook secret>
 */
export type PartnerWebhookEvent =
  | "artist.joined"
  | "release.submitted"
  | "release.paid"
  | "release.sent"
  | "release.returned"
  | "release.approved"
  | "release.changes_required"
  | "release.rejected"
  | "application.created"
  | "test";

export function signPartnerWebhook(secret: string, timestamp: number, body: string): string {
  return `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

/** https only; plain http only to a local test server outside production. */
export function cleanWebhookUrl(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PartnerPlatformError("Укажите адрес целиком, с https://");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && local && url.protocol === "http:")) {
    throw new PartnerPlatformError("Адрес вебхука должен начинаться с https://");
  }
  if (process.env.NODE_ENV === "production" && (local || /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./u.test(url.hostname))) {
    throw new PartnerPlatformError("Укажите публичный адрес вашего сайта.");
  }
  return url.toString().slice(0, 500);
}

/** Saves the address and makes a new secret, shown to the partner once. */
export async function setPartnerWebhook(
  prisma: PrismaClient,
  params: { partnerId: string; userId: string; url: unknown; now?: Date }
): Promise<{ url: string; secret: string }> {
  const url = cleanWebhookUrl(params.url);
  const secret = `whsec_${randomBytes(24).toString("base64url")}`;
  const secretSealed = sealPartnerSecret(params.partnerId, secret);
  await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => ({
    ...current,
    webhook: { url, secretSealed, createdAt: (params.now ?? new Date()).toISOString() }
  }));
  return { url, secret };
}

export async function removePartnerWebhook(prisma: PrismaClient, params: { partnerId: string; userId: string }): Promise<void> {
  await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => ({ ...current, webhook: null }));
}

type Fetch = typeof fetch;

/**
 * Every event goes into the partner's delivery log (platform_settings
 * `partner_platform_webhooks:<id>`, last 30 kept). A site that did not answer with 2xx gets the
 * same event again: after 1 min, 5 min, 30 min, 2 h and 6 h, then we give up. The body never
 * changes between tries and carries the delivery id, so the partner's site can skip a repeat.
 */
export const WEBHOOK_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000, 6 * 3600_000];
const LOG_LIMIT = 30;
const LEASE_MS = 2 * 60_000;
const LOG_PREFIX = "partner_platform_webhooks:";
const LOG_KEY = (partnerId: string) => `${LOG_PREFIX}${partnerId}`;

export interface WebhookDelivery {
  id: string;
  event: PartnerWebhookEvent;
  body: string;
  createdAt: string;
  attempts: number;
  /** pending: another try is due at nextAt; delivered: the site answered 2xx; failed: we gave up. */
  state: "pending" | "delivered" | "failed";
  lastStatus: number | null;
  lastAt: string | null;
  nextAt: string | null;
}

function parseDelivery(value: unknown): WebhookDelivery | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.event !== "string" || typeof row.body !== "string" || typeof row.createdAt !== "string") return null;
  const state = row.state === "delivered" || row.state === "failed" ? row.state : "pending";
  return {
    id: row.id,
    event: row.event as PartnerWebhookEvent,
    body: row.body,
    createdAt: row.createdAt,
    attempts: typeof row.attempts === "number" ? row.attempts : 0,
    state,
    lastStatus: typeof row.lastStatus === "number" ? row.lastStatus : null,
    lastAt: typeof row.lastAt === "string" ? row.lastAt : null,
    nextAt: typeof row.nextAt === "string" ? row.nextAt : null
  };
}

function parseLog(value: unknown): WebhookDelivery[] {
  const list = value && typeof value === "object" && Array.isArray((value as { items?: unknown }).items) ? (value as { items: unknown[] }).items : [];
  return list.map(parseDelivery).filter((item): item is WebhookDelivery => item !== null);
}

export async function readWebhookLog(db: Pick<PrismaClient, "platform_settings">, partnerId: string): Promise<WebhookDelivery[]> {
  const row = await db.platform_settings.findUnique({ where: { key: LOG_KEY(partnerId) }, select: { value_json: true } });
  return parseLog(row?.value_json);
}

async function updateWebhookLog<T>(prisma: PrismaClient, partnerId: string, change: (items: WebhookDelivery[]) => { items: WebhookDelivery[]; result: T }): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const key = LOG_KEY(partnerId);
    await tx.platform_settings.upsert({ where: { key }, create: { id: randomUUID(), key, value_json: { items: [] } as Prisma.InputJsonValue }, update: {} });
    await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${key} FOR UPDATE`;
    const row = await tx.platform_settings.findUnique({ where: { key }, select: { value_json: true } });
    const { items, result } = change(parseLog(row?.value_json));
    await tx.platform_settings.update({ where: { key }, data: { value_json: { items: items.slice(0, LOG_LIMIT) } as unknown as Prisma.InputJsonValue } });
    return result;
  });
}

/** What one try did to an entry: delivered on 2xx, the next try scheduled, or given up. */
export function afterAttempt(entry: WebhookDelivery, status: number, now: Date, retry = true): WebhookDelivery {
  const attempts = entry.attempts + 1;
  const ok = status >= 200 && status < 300;
  const delay = WEBHOOK_RETRY_DELAYS_MS[attempts - 1];
  const state: WebhookDelivery["state"] = ok ? "delivered" : retry && delay !== undefined ? "pending" : "failed";
  return {
    ...entry,
    attempts,
    state,
    lastStatus: status,
    lastAt: now.toISOString(),
    nextAt: state === "pending" ? new Date(now.getTime() + (delay ?? 0)).toISOString() : null
  };
}

/** One POST of a logged entry, 5 s at most. Returns the HTTP status, 0 when the site did not answer. */
async function postDelivery(url: string, secret: string, entry: WebhookDelivery, now: Date, fetchImpl: Fetch): Promise<number> {
  const timestamp = Math.floor(now.getTime() / 1000);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "ICECREAMMUSIC-Webhooks/1",
        "X-ICM-Event": entry.event,
        "X-ICM-Delivery": entry.id,
        "X-ICM-Signature": signPartnerWebhook(secret, timestamp, entry.body)
      },
      body: entry.body,
      redirect: "manual",
      signal: AbortSignal.timeout(5000)
    });
    return response.status;
  } catch (error) {
    console.error("[partner-webhook] delivery failed", { event: entry.event, delivery: entry.id, error: error instanceof Error ? error.message : error });
    return 0;
  }
}

/**
 * Logs the event and makes the first try. Returns the HTTP status of that try (0 when the site did
 * not answer), or null when the partner has no webhook. A failed event stays queued for retries;
 * a test event is tried once.
 */
export async function deliverPartnerWebhook(
  prisma: PrismaClient,
  params: { partnerId: string; event: PartnerWebhookEvent; data: Record<string, unknown>; now?: Date },
  fetchImpl: Fetch = fetch
): Promise<number | null> {
  const settings = await readPartnerPlatformSettings(prisma, params.partnerId);
  if (!settings.webhook) return null;
  const now = params.now ?? new Date();
  const id = `dlv_${randomBytes(9).toString("base64url")}`;
  const body = JSON.stringify({ id, event: params.event, createdAt: now.toISOString(), data: params.data });
  const fresh: WebhookDelivery = { id, event: params.event, body, createdAt: now.toISOString(), attempts: 0, state: "pending", lastStatus: null, lastAt: null, nextAt: new Date(now.getTime() + LEASE_MS).toISOString() };
  await updateWebhookLog(prisma, params.partnerId, (items) => ({ items: [fresh, ...items], result: null }));
  const secret = unsealPartnerSecret(params.partnerId, settings.webhook.secretSealed);
  const status = await postDelivery(settings.webhook.url, secret, fresh, now, fetchImpl);
  const done = afterAttempt(fresh, status, new Date(), params.event !== "test");
  await updateWebhookLog(prisma, params.partnerId, (items) => ({ items: items.map((item) => (item.id === id ? done : item)), result: null }));
  return status;
}

/** Never throws: a webhook must not undo the action that caused it. */
export async function deliverPartnerWebhookSafe(
  prisma: PrismaClient,
  params: { partnerId: string; event: PartnerWebhookEvent; data: Record<string, unknown> }
): Promise<void> {
  await deliverPartnerWebhook(prisma, params).catch((error) => {
    console.error("[partner-webhook] failed", { partnerId: params.partnerId, event: params.event, error });
  });
}

/** The background beat: every due retry of every partner, each claimed under the lock first. */
export async function retryDueWebhooks(prisma: PrismaClient, now = new Date(), fetchImpl: Fetch = fetch): Promise<{ tried: number; delivered: number }> {
  const rows = await prisma.platform_settings.findMany({ where: { key: { startsWith: LOG_PREFIX } }, select: { key: true, value_json: true } });
  let tried = 0;
  let delivered = 0;
  for (const row of rows) {
    const partnerId = row.key.slice(LOG_PREFIX.length);
    const due = (items: WebhookDelivery[]) => items.filter((item) => item.state === "pending" && item.nextAt && new Date(item.nextAt) <= now);
    if (!due(parseLog(row.value_json)).length) continue;
    const settings = await readPartnerPlatformSettings(prisma, partnerId).catch(() => null);
    const claimed = await updateWebhookLog(prisma, partnerId, (items) => {
      const ids = new Set(due(items).map((item) => item.id));
      if (!settings?.webhook) {
        // The partner switched the webhook off: nothing more to send.
        return { items: items.map((item) => (ids.has(item.id) ? { ...item, state: "failed" as const, nextAt: null } : item)), result: [] as WebhookDelivery[] };
      }
      const lease = new Date(now.getTime() + LEASE_MS).toISOString();
      return { items: items.map((item) => (ids.has(item.id) ? { ...item, nextAt: lease } : item)), result: items.filter((item) => ids.has(item.id)) };
    });
    if (!claimed.length || !settings?.webhook) continue;
    const secret = unsealPartnerSecret(partnerId, settings.webhook.secretSealed);
    for (const entry of claimed) {
      const status = await postDelivery(settings.webhook.url, secret, entry, new Date(), fetchImpl);
      const done = afterAttempt(entry, status, new Date());
      tried += 1;
      if (done.state === "delivered") delivered += 1;
      await updateWebhookLog(prisma, partnerId, (items) => ({ items: items.map((item) => (item.id === entry.id ? done : item)), result: null }));
    }
  }
  return { tried, delivered };
}

/** «Отправить ещё раз» from the log: the same entry goes out again now. */
export async function resendWebhookDelivery(prisma: PrismaClient, params: { partnerId: string; deliveryId: string }, fetchImpl: Fetch = fetch): Promise<number> {
  const settings = await readPartnerPlatformSettings(prisma, params.partnerId);
  if (!settings.webhook) throw new PartnerPlatformError("Сначала укажите адрес вебхука.");
  const entry = (await readWebhookLog(prisma, params.partnerId)).find((item) => item.id === params.deliveryId);
  if (!entry) throw new PartnerPlatformError("Такой отправки нет.");
  const secret = unsealPartnerSecret(params.partnerId, settings.webhook.secretSealed);
  const status = await postDelivery(settings.webhook.url, secret, entry, new Date(), fetchImpl);
  const ok = status >= 200 && status < 300;
  await updateWebhookLog(prisma, params.partnerId, (items) => ({
    items: items.map((item) =>
      item.id === entry.id ? { ...item, attempts: item.attempts + 1, lastStatus: status, lastAt: new Date().toISOString(), state: ok ? "delivered" : item.state === "pending" ? "pending" : "failed" } : item
    ),
    result: null
  }));
  return status;
}

/**
 * Our moderation decided on a release a partner platform sent: the partner's site hears it by
 * webhook, his artist in the cabinet. Releases of anyone else are left alone.
 */
export async function onPlatformReleaseModerated(
  prisma: PrismaClient,
  params: { roles: unknown; releaseId: string; title: string; decision: "approved" | "changes_required" | "rejected"; upc?: string | null; reason?: string | null }
): Promise<void> {
  const mark = readPartnerPlatformMark(params.roles);
  if (!mark || mark.state !== "sent") return;
  await deliverPartnerWebhookSafe(prisma, {
    partnerId: mark.partnerId,
    event: `release.${params.decision}`,
    data: { releaseId: params.releaseId, title: params.title, artistId: mark.artistUserId, upc: params.upc ?? null, reason: params.reason ?? null }
  });
  await notifyPlatformArtistDecisionSafe({ userId: mark.artistUserId, releaseId: params.releaseId, title: params.title, decision: params.decision });
}
