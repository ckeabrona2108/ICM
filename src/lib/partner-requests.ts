import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";

import { Prisma } from "@prisma/client";

import { canReceiveAccountEmail, sendAccountEmail } from "@/lib/account-security";
import type { PartnerAccount } from "@/lib/partner-account";
import {
  REQUEST_GROUPS,
  REQUEST_TRANSITIONS,
  requestStatusSchema,
  type PartnerRequestMutation, type PartnerRequestStart, type RequestGroup, type RequestStatus
} from "@/lib/partner-request-schema";
import { resolvePublishedTarget, ShowcaseError, type ServiceRow } from "@/lib/partner-showcase";
import { prisma } from "@/lib/prisma";
import { issueLink } from "@/lib/connect/links";

const HOUR_MS = 60 * 60_000;
const EXPIRED_CODE = "Код неверный или просрочен. Проверьте письмо или отправьте заявку ещё раз.";

function digest(value: string) {
  const secret = process.env.PARTNER_REQUEST_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  if (!secret) throw new ShowcaseError(503, "Форма заявки временно недоступна.");
  return createHmac("sha256", secret).update(value).digest("hex");
}

export async function beginPartnerRequest(input: PartnerRequestStart, ip: string, sendEmail = sendAccountEmail, visitorDigest?: string | null) {
  return (await startPartnerRequest(input, ip, sendEmail, visitorDigest)).requestId;
}

/**
 * Starts a request from the showcase. With Telegram or VK chosen no email code is sent: the request
 * waits for the client to open the bot by its one-time link, and that confirms it (see linkRequest).
 */
export async function startPartnerRequest(input: PartnerRequestStart, ip: string, sendEmail = sendAccountEmail, visitorDigest?: string | null) {
  const id = randomUUID();
  if (input.website) return { requestId: id };
  const chat = input.channel ?? null;
  if (!chat && !input.email) throw new ShowcaseError(400, "Укажите email или выберите мессенджер.");
  if (input.email && !canReceiveAccountEmail(input.email)) throw new ShowcaseError(400, "Укажите действующий email.");
  const code = String(randomInt(100_000_000)).padStart(8, "0");
  const ipDigest = digest(`ip:${ip}`);
  const now = new Date();
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const dayAgo = new Date(now.getTime() - 24 * HOUR_MS);
  await prisma.$transaction(async (db) => {
    // All senders share the same database budget, including deploys with multiple instances.
    await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(724189231)`;
    const { partnerId, service } = await resolvePublishedTarget(db, input.partnerSlug, input.serviceSlug);
    const dedupDigest = digest(JSON.stringify([
      partnerId, service?.id ?? null, input.email,
      input.description.toLowerCase().replace(/\s+/gu, " ")
    ]));
    const [globalCount, ipCount, emailCount, recent] = await Promise.all([
      db.partner_requests.count({ where: { created_at: { gte: hourAgo } } }),
      db.partner_requests.count({ where: { ip_digest: ipDigest, created_at: { gte: hourAgo } } }),
      input.email ? db.partner_requests.count({ where: { client_email: input.email, created_at: { gte: hourAgo } } }) : 0,
      db.partner_requests.findFirst({
        where: {
          dedup_digest: dedupDigest,
          OR: [{ confirmed_at: { gte: dayAgo } }, { created_at: { gte: new Date(now.getTime() - 60_000) } }]
        },
        select: { id: true }
      })
    ]);
    if (globalCount >= 100 || ipCount >= 8 || emailCount >= 3) {
      throw new ShowcaseError(429, "Лимит отправки исчерпан. Повторите попытку позже.");
    }
    if (recent) throw new ShowcaseError(409, chat
      ? "Похожая заявка уже отправлена. Откройте чат по ссылке из неё."
      : "Похожая заявка уже отправлена. Если ждёте код, проверьте почту.");
    await db.partner_requests.deleteMany({ where: { confirmed_at: null, created_at: { lt: dayAgo } } });
    await db.partner_requests.create({
      data: {
        id, partner_id: partnerId, service_id: service?.id, service_title: service?.title,
        client_name: input.name, client_email: input.email, description: input.description,
        details: input.details, budget: input.budget,
        desired_date: input.desiredDate ? new Date(input.desiredDate) : null,
        visitor_digest: visitorDigest ?? null,
        ip_digest: ipDigest, dedup_digest: dedupDigest, code_digest: chat ? null : digest(`code:${id}:${code}`),
        code_expires_at: new Date(now.getTime() + 15 * 60_000)
      }
    });
  });
  if (chat) {
    const link = await issueLink(id, chat).catch(() => null);
    if (!link) {
      await prisma.partner_requests.deleteMany({ where: { id, confirmed_at: null } });
      throw new ShowcaseError(503, input.email
        ? "Чат сейчас недоступен. Выберите «Email» и отправьте заявку ещё раз."
        : "Чат сейчас недоступен. Укажите email и выберите «Email».");
    }
    return { requestId: id, link: { url: link.url, code: chat === "vk" ? link.code : undefined } };
  }
  const message = `Код подтверждения заявки ICECREAMMUSIC: ${code}. Код действует 15 минут.`;
  try {
    await sendEmail({
      to: input.email, subject: "Подтвердите заявку ICECREAMMUSIC",
      text: message, html: `<p>${message}</p><p>Если вы не отправляли заявку, проигнорируйте это письмо.</p>`
    });
  } catch {
    console.error("[partner/requests] verification email failed", id);
    throw new ShowcaseError(503, "Не удалось отправить код. Повторите попытку позже.");
  }
  return { requestId: id };
}

export async function confirmPartnerRequest(id: string, code: string, userId?: string) {
  const expected = digest(`code:${id}:${code}`);
  const recipient = await prisma.$transaction(async (db) => {
    const [account] = await db.$queryRaw<{ user_id: string }[]>`
      SELECT p.user_id FROM icecream.partner_requests r
      JOIN icecream.partner_accounts p ON p.id = r.partner_id AND p.status = 'active'
      WHERE r.id = ${id}::uuid FOR SHARE OF p
    `;
    if (!account) return null;
    const [locked] = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM icecream.partner_requests WHERE id = ${id}::uuid FOR UPDATE
    `;
    if (!locked) return null;
    const where = { id };
    const row = await db.partner_requests.findUniqueOrThrow({ where });
    if (row.confirmed_at || !row.code_digest || row.code_attempts >= 5 || row.code_expires_at <= new Date()) return null;
    if (!timingSafeEqual(Buffer.from(row.code_digest, "hex"), Buffer.from(expected, "hex"))) {
      await db.partner_requests.update({ where, data: { code_attempts: { increment: 1 } } });
      return null;
    }
    // Duplicate starts may exist once the resend cooldown passes. Serialize confirmations
    // of the same normalized request so only one ever becomes visible to the partner.
    await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${row.dedup_digest}, 0))`;
    const duplicate = await db.partner_requests.findFirst({
      where: { dedup_digest: row.dedup_digest, confirmed_at: { gte: new Date(Date.now() - 24 * HOUR_MS) } },
      select: { id: true }
    });
    if (duplicate) {
      await db.partner_requests.update({ where, data: { code_digest: null } });
      return { requestId: duplicate.id, notifyUserId: null };
    }
    const showcase = await db.partner_showcases.findUnique({
      where: { partner_id: row.partner_id }, select: { published: true, published_slug: true }
    });
    if (!showcase?.published_slug) throw new ShowcaseError(404, "Витрина недоступна.");
    const published = showcase.published as unknown as { services: ServiceRow[] };
    const service = row.service_id ? published.services.find((value) => value.id === row.service_id) : null;
    if (row.service_id && !service) throw new ShowcaseError(404, "Услуга недоступна.");
    if (service) await resolvePublishedTarget(db, showcase.published_slug, service.slug);
    const matchingUser = userId ? await db.user.findFirst({
      where: { id: userId, email: { equals: row.client_email, mode: "insensitive" } }, select: { id: true }
    }) : null;
    const updated = await db.partner_requests.update({
      where, data: {
        confirmed_at: new Date(), status: "new", code_digest: null,
        client_user_id: matchingUser?.id ?? null,
        history: { create: { status: "new", actor_id: matchingUser?.id ?? null } }
      },
      select: { id: true }
    });
    return { requestId: updated.id, notifyUserId: account.user_id };
  });
  if (!recipient) throw new ShowcaseError(400, EXPIRED_CODE);
  return recipient;
}

/** Beat orders behind requests, read straight from platform_settings (written by beat-store.ts). */
async function beatSaleSummaries(requestIds: string[]) {
  const map = new Map<string, {
    beatTitle: string; license: string; amount: number; exclusive: boolean;
    status: "pending" | "delivered"; deliveredAt: string | null; expiresAt: string | null; complaint: boolean;
  }>();
  if (!requestIds.length) return map;
  const rows = await prisma.platform_settings.findMany({
    where: { key: { in: requestIds.map((id) => `beat_sale:${id}`) } }, select: { value_json: true }
  });
  for (const { value_json } of rows) {
    const sale = value_json as {
      requestId: string; beatTitle: string; license: { title: string; amount: number; exclusive?: boolean };
      status: "pending" | "delivered"; deliveredAt?: string; expiresAt?: string; complaint?: { status: string };
    };
    map.set(sale.requestId, {
      beatTitle: sale.beatTitle, license: sale.license.title, amount: sale.license.amount,
      exclusive: Boolean(sale.license.exclusive), status: sale.status,
      deliveredAt: sale.deliveredAt ?? null, expiresAt: sale.expiresAt ?? null,
      complaint: sale.complaint?.status === "open"
    });
  }
  return map;
}

export async function requestContactIds(db: Prisma.TransactionClient, partnerId: string, requestIds: string[]) {
  const contacts = new Map<string, string>();
  if (!requestIds.length) return contacts;
  const [schema] = await db.$queryRaw<{ available: boolean }[]>`
    SELECT to_regclass('icecream.connect_orders') IS NOT NULL AS available
  `;
  if (!schema.available) return contacts;
  const orders = await db.$queryRaw<{ request_id: string; contact_id: string }[]>`
    SELECT request_id, contact_id FROM icecream.connect_orders
    WHERE partner_id = ${partnerId}::uuid AND request_id = ANY(${requestIds}::uuid[])
  `;
  for (const order of orders) contacts.set(order.request_id, order.contact_id);
  return contacts;
}

export async function listPartnerRequests(partnerId: string, status?: RequestStatus, cursor?: string, group?: RequestGroup) {
  const limit = 20;
  const statusFilter = status ? { status } : group ? { status: { in: [...REQUEST_GROUPS[group]] } } : {};
  const scope = { partner_id: partnerId, confirmed_at: { not: null }, ...statusFilter };
  const anchor = cursor ? await prisma.partner_requests.findFirst({
    where: { ...scope, id: cursor }, select: { created_at: true, id: true }
  }) : null;
  if (cursor && !anchor) throw new ShowcaseError(400, "Страница устарела. Обновите список.");
  const rows = await prisma.partner_requests.findMany({
    where: scope,
    ...(anchor ? { cursor: { id: anchor.id }, skip: 1 } : {}),
    orderBy: [{ created_at: "desc" }, { id: "desc" }], take: limit + 1,
    include: { history: { orderBy: { created_at: "desc" }, take: 30 } }
  });
  const page = rows.slice(0, limit);
  const contacts = await requestContactIds(prisma, partnerId, page.map(({ id }) => id));
  const sales = await beatSaleSummaries(page.map(({ id }) => id));
  const byStatus = await prisma.partner_requests.groupBy({
    by: ["status"], where: { partner_id: partnerId, confirmed_at: { not: null } }, _count: { _all: true }
  });
  const counts = { all: 0, new: 0, open: 0, closed: 0 };
  for (const row of byStatus) {
    counts.all += row._count._all;
    for (const [key, members] of Object.entries(REQUEST_GROUPS) as [RequestGroup, readonly string[]][]) {
      if (members.includes(row.status)) counts[key] += row._count._all;
    }
  }
  return {
    counts,
    rows: page.map((row) => ({
      contactId: contacts.get(row.id),
      beatSale: sales.get(row.id) ?? null,
      id: row.id, name: row.client_name, email: row.client_email, description: row.description,
      details: row.details, budget: row.budget, desiredDate: row.desired_date?.toISOString().slice(0, 10) ?? null,
      serviceTitle: row.service_title, status: row.status, note: row.note, spamReported: Boolean(row.spam_reported_at),
      createdAt: row.created_at.toISOString(), history: row.history.map(({ status, created_at }) => ({
        status, createdAt: created_at.toISOString()
      }))
    })),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null
  };
}

export async function updatePartnerRequest(partner: PartnerAccount, mutation: PartnerRequestMutation) {
  await prisma.$transaction(async (db) => {
    const [row] = await db.$queryRaw<{ status: string; spam_reported_at: Date | null }[]>`
      SELECT r.status, r.spam_reported_at
      FROM icecream.partner_requests r JOIN icecream.partner_accounts p ON p.id = r.partner_id AND p.status = 'active'
      WHERE r.id = ${mutation.id}::uuid AND r.partner_id = ${partner.id}::uuid AND r.confirmed_at IS NOT NULL
      FOR UPDATE OF r
    `;
    if (!row) throw new ShowcaseError(404, "Заявка не найдена.");
    const where = { id: mutation.id };
    if (mutation.action === "report_spam") {
      if (!row.spam_reported_at) await db.partner_requests.update({ where, data: { spam_reported_at: new Date() } });
      return;
    }
    const currentStatus = requestStatusSchema.parse(row.status);
    const changed = mutation.status !== currentStatus;
    if (changed && (await requestContactIds(db, partner.id, [mutation.id])).size) {
      throw new ShowcaseError(409, "Измените статус заказа в диалоге с клиентом.");
    }
    if (changed && !REQUEST_TRANSITIONS[currentStatus].includes(mutation.status)) {
      throw new ShowcaseError(409, "Переход в этот статус сейчас недоступен.");
    }
    await db.partner_requests.update({
      where, data: {
        note: mutation.note, status: mutation.status,
        history: changed ? { create: { status: mutation.status, actor_id: partner.userId } } : undefined
      }
    });
  });
}

export async function listPartnerRequestReports(cursor?: string) {
  const limit = 20;
  const rows = await prisma.$queryRaw<{
    id: string; partner_slug: string; description: string; service_title: string | null;
    created_at: Date; status: string; spam_resolution: string | null; spam_reason: string | null;
  }[]>`
    SELECT r.id, p.slug AS partner_slug, r.description, r.service_title, r.created_at, r.status, r.spam_resolution, r.spam_reason
    FROM icecream.partner_requests r JOIN icecream.partner_accounts p ON p.id = r.partner_id
    WHERE r.spam_reported_at IS NOT NULL ${cursor ? Prisma.sql`AND r.id < ${cursor}::uuid` : Prisma.empty}
    ORDER BY r.id DESC LIMIT ${limit + 1}
  `;
  return {
    rows: rows.slice(0, limit).map((row) => ({
      id: row.id, partnerSlug: row.partner_slug, description: row.description, serviceTitle: row.service_title,
      createdAt: row.created_at.toISOString(), status: row.status, spamResolution: row.spam_resolution, spamReason: row.spam_reason
    })),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null
  };
}

export async function resolvePartnerRequestReport(id: string, adminId: string, resolution: "spam" | "legitimate", reason: string) {
  const updated = await prisma.partner_requests.updateMany({
    where: { id, spam_reported_at: { not: null }, spam_resolution: null },
    data: { spam_resolution: resolution, spam_resolved_by: adminId, spam_resolved_at: new Date(), spam_reason: reason }
  });
  if (!updated.count) throw new ShowcaseError(409, "Жалоба уже рассмотрена или недоступна.");
}
