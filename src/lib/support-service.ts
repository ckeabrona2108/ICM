// @ts-nocheck
import { listActivePartnerBrands, partnersFirst } from "@/lib/partner-account";
import {
  MessageDirection,
  Prisma,
  SupportTicketStatus,
  type PrismaClient
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import {
  notifyAdminNewSupportTicket,
  notifyAdminSupportTicketReply,
  type TelegramNewTicketNotificationPayload,
  type TelegramTicketReplyNotificationPayload
} from "@/lib/telegram-notifier";
import { isAnyPrismaTableMissingError } from "@/lib/prisma-errors";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { supportBodyPreview } from "@/lib/support-attachments";
import { buildSupportAutoReply, isSupportWorkingTime, lastSupportClose } from "@/lib/support-hours";
import { parseSupportDescription, type SupportReleaseContext } from "@/lib/support-release-request";

export const createSupportTicketSchema = z.object({
  subject: z.string().trim().min(3, "Укажите тему тикета.").max(160, "Тема слишком длинная."),
  body: z
    .string()
    .trim()
    .min(3, "Опишите проблему подробнее.")
    .max(6000, "Сообщение слишком длинное.")
});

export const supportMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, "Введите сообщение.")
    .max(6000, "Сообщение слишком длинное.")
});

export const supportStatusSchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "WAITING_USER", "CLOSED"])
});

export type ApiSupportTicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING_USER" | "CLOSED";
export type ApiSupportSenderType = "USER" | "ADMIN";

export interface SupportTicketMessageDto {
  id: string;
  ticketId: string;
  senderType: ApiSupportSenderType;
  body: string;
  createdAt: string;
}

export interface SupportTicketDto {
  id: string;
  subject: string;
  status: ApiSupportTicketStatus;
  userId: string;
  userName: string;
  userEmail: string;
  createdAt: string;
  updatedAt: string;
  lastMessage?: string;
  messages?: SupportTicketMessageDto[];
  /** Set when the ticket was opened about a specific release ("Релиз и модерация"). */
  release?: SupportReleaseContext | null;
}

interface LoggerLike {
  warn: (message: string) => void;
  error: (message: string, error?: unknown) => void;
}

const defaultLogger: LoggerLike = {
  warn: (message: string) => console.warn(message),
  error: (message: string, error?: unknown) => console.error(message, error)
};

const SUPPORT_TICKET_STATUS = SupportTicketStatus ?? {
  OPEN: "OPEN",
  IN_PROGRESS: "IN_PROGRESS",
  WAITING_USER: "WAITING_USER",
  CLOSED: "CLOSED",
  RESOLVED: "RESOLVED"
};

const MESSAGE_DIRECTION = MessageDirection ?? {
  INBOUND: "INBOUND",
  OUTBOUND: "OUTBOUND"
};

function hasSupportTicketRepo(prisma: PrismaClient): boolean {
  const repo = (prisma as unknown as { supportTicket?: unknown }).supportTicket;
  return Boolean(repo && typeof repo === "object");
}

function hasMessageRepo(prisma: PrismaClient): boolean {
  const repo = (prisma as unknown as { message?: unknown }).message;
  return Boolean(repo && typeof repo === "object");
}

type SupportBackend = "orm" | "legacy";

const supportBackendCache = new WeakMap<PrismaClient, Promise<SupportBackend>>();

function isSupportTablesMissingError(error: unknown): boolean {
  return isAnyPrismaTableMissingError(error, [
    "supportTicket",
    "message",
    "SupportTicket",
    "Message"
  ]);
}

async function detectSupportBackend(prisma: PrismaClient): Promise<SupportBackend> {
  if (!hasSupportTicketRepo(prisma) || !hasMessageRepo(prisma)) {
    throw new SupportStorageUnavailableError();
  }

  try {
    const rows = (await (prisma as any).$queryRawUnsafe(
      `
        SELECT
          EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'icecream'
              AND table_name = 'SupportTicket'
          ) AS "hasOrmSupportTicket",
          EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'icecream'
              AND table_name = 'Message'
          ) AS "hasOrmMessage",
          EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name = 'SupportTicket'
          ) AS "hasLegacySupportTicket",
          EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name = 'Message'
          ) AS "hasLegacyMessage"
      `
    )) as Array<Record<string, unknown>>;

    const row = rows[0] ?? {};
    const hasOrmSupportTicket = row.hasOrmSupportTicket === true;
    const hasOrmMessage = row.hasOrmMessage === true;
    const hasLegacySupportTicket = row.hasLegacySupportTicket === true;
    const hasLegacyMessage = row.hasLegacyMessage === true;

    if (hasOrmSupportTicket && hasOrmMessage) return "orm";
    if (hasLegacySupportTicket && hasLegacyMessage) return "legacy";
  } catch {
    return "orm";
  }

  throw new SupportStorageUnavailableError();
}

async function resolveSupportBackend(prisma: PrismaClient): Promise<SupportBackend> {
  const cached = supportBackendCache.get(prisma);
  if (cached) {
    try {
      return await cached;
    } catch (error) {
      supportBackendCache.delete(prisma);
      throw error;
    }
  }

  const pending = detectSupportBackend(prisma);
  supportBackendCache.set(prisma, pending);
  try {
    return await pending;
  } catch (error) {
    supportBackendCache.delete(prisma);
    throw error;
  }
}

function normalizeLegacyStatus(status: unknown): ApiSupportTicketStatus {
  if (status === "RESOLVED" || status === "CLOSED") return "CLOSED";
  if (status === "WAITING_USER") return "WAITING_USER";
  if (status === "IN_PROGRESS") return "IN_PROGRESS";
  return "OPEN";
}

function normalizeLegacySender(direction: unknown): ApiSupportSenderType {
  return direction === "OUTBOUND" ? "ADMIN" : "USER";
}

function mapLegacyListRow(row: Record<string, unknown>): SupportTicketDto {
  return {
    id: String(row.id),
    subject: String(row.subject ?? ""),
    status: normalizeLegacyStatus(row.status),
    userId: String(row.userId ?? ""),
    userName: String(row.userName ?? ""),
    userEmail: String(row.userEmail ?? ""),
    createdAt: new Date(String(row.createdAt)).toISOString(),
    updatedAt: new Date(String(row.updatedAt)).toISOString(),
    lastMessage: typeof row.lastMessage === "string" ? supportBodyPreview(row.lastMessage) : undefined
  };
}

function mapLegacyDetailsRows(rows: Array<Record<string, unknown>>): SupportTicketDto {
  if (rows.length === 0) {
    throw new SupportNotFoundError();
  }

  const first = rows[0];
  return {
    ...mapLegacyListRow(first),
    messages: rows
      .filter((row) => row.messageId)
      .map((row) => ({
        id: String(row.messageId),
        ticketId: String(row.messageTicketId ?? first.id),
        senderType: normalizeLegacySender(row.direction),
        body: String(row.messageBody ?? ""),
        createdAt: new Date(String(row.messageCreatedAt)).toISOString()
      }))
  };
}

async function legacyListUserSupportTickets(prisma: PrismaClient, userId: string) {
  const rows = (await (prisma as any).$queryRawUnsafe(
    `
      SELECT
        t.id,
        t.title AS subject,
        t.status::text AS status,
        t."userId" AS "userId",
        u.name AS "userName",
        u.email AS "userEmail",
        t."createdAt" AS "createdAt",
        t."updatedAt" AS "updatedAt",
        lm.body AS "lastMessage"
      FROM public."SupportTicket" t
      JOIN public."User" u ON u.id = t."userId"
      LEFT JOIN LATERAL (
        SELECT m.body
        FROM public."Message" m
        WHERE m."ticketId" = t.id
        ORDER BY m."createdAt" DESC
        LIMIT 1
      ) lm ON TRUE
      WHERE t."userId" = $1 AND t.priority IS DISTINCT FROM '${SUPPORT_USER_HIDDEN_PRIORITY}'
      ORDER BY t."updatedAt" DESC
    `,
    userId
  )) as Array<Record<string, unknown>>;

  return rows.map(mapLegacyListRow);
}

async function legacyListAdminSupportTickets(prisma: PrismaClient) {
  const rows = (await (prisma as any).$queryRawUnsafe(
    `
      SELECT
        t.id,
        t.title AS subject,
        t.status::text AS status,
        t."userId" AS "userId",
        u.name AS "userName",
        u.email AS "userEmail",
        t."createdAt" AS "createdAt",
        t."updatedAt" AS "updatedAt",
        lm.body AS "lastMessage"
      FROM public."SupportTicket" t
      JOIN public."User" u ON u.id = t."userId"
      LEFT JOIN LATERAL (
        SELECT m.body
        FROM public."Message" m
        WHERE m."ticketId" = t.id
        ORDER BY m."createdAt" DESC
        LIMIT 1
      ) lm ON TRUE
      ORDER BY t."updatedAt" DESC
    `
  )) as Array<Record<string, unknown>>;

  return rows.map(mapLegacyListRow);
}

async function legacyGetSupportTicketDetails(prisma: PrismaClient, ticketId: string) {
  const rows = (await (prisma as any).$queryRawUnsafe(
    `
      SELECT
        t.id,
        t.title AS subject,
        t.status::text AS status,
        t."userId" AS "userId",
        u.name AS "userName",
        u.email AS "userEmail",
        t."createdAt" AS "createdAt",
        t."updatedAt" AS "updatedAt",
        m.id AS "messageId",
        m."ticketId" AS "messageTicketId",
        m.direction::text AS direction,
        m.body AS "messageBody",
        m."createdAt" AS "messageCreatedAt"
      FROM public."SupportTicket" t
      JOIN public."User" u ON u.id = t."userId"
      LEFT JOIN public."Message" m ON m."ticketId" = t.id
      WHERE t.id = $1
      ORDER BY m."createdAt" ASC NULLS LAST
    `,
    ticketId
  )) as Array<Record<string, unknown>>;

  return mapLegacyDetailsRows(rows);
}

async function legacyGetUserSupportTicket(prisma: PrismaClient, userId: string, ticketId: string) {
  const ticket = await legacyGetSupportTicketDetails(prisma, ticketId);
  if (ticket.userId !== userId) {
    throw new SupportAccessError();
  }

  await legacyMarkUserSupportTicketsRead(prisma, userId);
  return legacyGetSupportTicketDetails(prisma, ticketId);
}

async function legacyCreateSupportTicket(params: {
  prisma: PrismaClient;
  userId: string;
  userName: string;
  userEmail: string;
  subject: string;
  body: string;
  notify?: (payload: TelegramNewTicketNotificationPayload) => Promise<boolean>;
  logger?: LoggerLike;
}) {
  const logger = params.logger ?? defaultLogger;
  const notify = params.notify ?? notifyAdminNewSupportTicket;
  const now = new Date();
  const ticketId = randomUUID();

  await (params.prisma as any).$transaction(async (tx: any) => {
    await tx.$executeRawUnsafe(
      `
        INSERT INTO public."SupportTicket"
          (id, "userId", title, description, status, priority, "createdAt", "updatedAt")
        VALUES
          ($1, $2, $3, $4, $5::public."SupportTicketStatus", $6, $7, $7)
      `,
      ticketId,
      params.userId,
      params.subject.trim(),
      params.body.trim(),
      "OPEN",
      "normal",
      now
    );

    await tx.$executeRawUnsafe(
      `
        INSERT INTO public."Message"
          (id, "userId", "ticketId", subject, body, direction, "isRead", "createdAt")
        VALUES
          ($1, $2, $3, $4, $5, $6::public."MessageDirection", $7, $8)
      `,
      randomUUID(),
      params.userId,
      ticketId,
      params.subject.trim(),
      params.body.trim(),
      "INBOUND",
      false,
      now
    );
  });

  notifyAdminNewSupportTicketDeferred(
    notify,
    {
      ticketId,
      subject: params.subject.trim(),
      userName: params.userName,
      userEmail: params.userEmail,
      createdAt: now,
      firstMessage: supportBodyPreview(params.body.trim())
    },
    logger
  );

  return legacyGetSupportTicketDetails(params.prisma, ticketId);
}

async function legacyMarkUserSupportTicketsRead(prisma: PrismaClient, userId: string): Promise<void> {
  await (prisma as any).$executeRawUnsafe(
    `
      UPDATE public."Message"
      SET "isRead" = TRUE
      WHERE "userId" = $1
        AND direction = $2::public."MessageDirection"
        AND "isRead" = FALSE
        AND "ticketId" IS NOT NULL
    `,
    userId,
    "OUTBOUND"
  );
}

type AddUserSupportMessageParams = {
  prisma: PrismaClient;
  userId: string;
  ticketId: string;
  body: string;
  // false when the author is an admin, so staff replies do not ping the admin chat.
  notifyAdmins?: boolean;
  notify?: (payload: TelegramTicketReplyNotificationPayload) => Promise<boolean>;
  logger?: LoggerLike;
  /** Clock for the off-hours auto-reply; tests pass a fixed time. */
  now?: Date;
};

/**
 * Outside working hours the artist gets an automatic reply once per off-hours stretch: no second
 * auto-reply (and none at all if staff already answered) since support last closed. The ticket keeps
 * its status, so it still waits for a real answer. Never throws: the artist's message is already saved.
 */
async function sendSupportAutoReplyIfOffHours(
  prisma: PrismaClient,
  ticket: { id: string; userId: string; title: string },
  now: Date,
  logger: LoggerLike = defaultLogger
): Promise<SupportTicketMessageDto | null> {
  if (isSupportWorkingTime(now)) return null;
  try {
    const answeredSinceClose = await prisma.message.findFirst({
      where: { ticketId: ticket.id, direction: MESSAGE_DIRECTION.OUTBOUND, createdAt: { gte: lastSupportClose(now) } },
      select: { id: true }
    });
    if (answeredSinceClose) return null;

    const createdAt = new Date(now.getTime() + 1);
    const message = await prisma.message.create({
      data: {
        id: randomUUID(),
        userId: ticket.userId,
        ticketId: ticket.id,
        subject: ticket.title,
        body: buildSupportAutoReply(now),
        direction: MESSAGE_DIRECTION.OUTBOUND,
        // The artist sees it right away in the open chat: no unread badge or extra notification.
        isRead: true,
        createdAt
      }
    });
    return toSupportMessageDto(message, ticket.id);
  } catch (error) {
    logger.error?.("[support] off-hours auto-reply failed", { ticketId: ticket.id, error });
    return null;
  }
}

async function legacyAddUserSupportMessage(params: AddUserSupportMessageParams) {
  const ticketRows = (await (params.prisma as any).$queryRawUnsafe(
    `
      SELECT id, "userId", title, status::text AS status
      FROM public."SupportTicket"
      WHERE id = $1
      LIMIT 1
    `,
    params.ticketId
  )) as Array<Record<string, unknown>>;

  const ticket = ticketRows[0];
  if (!ticket) throw new SupportNotFoundError();
  if (String(ticket.userId) !== params.userId) throw new SupportAccessError();
  if (normalizeLegacyStatus(ticket.status) === "CLOSED") {
    return legacyGetSupportTicketDetails(params.prisma, params.ticketId);
  }

  const nextStatus = ticket.status === "WAITING_USER" ? "IN_PROGRESS" : null;

  await (params.prisma as any).$transaction(async (tx: any) => {
    const now = new Date();

    await tx.$executeRawUnsafe(
      `
        INSERT INTO public."Message"
          (id, "userId", "ticketId", subject, body, direction, "isRead", "createdAt")
        VALUES
          ($1, $2, $3, $4, $5, $6::public."MessageDirection", $7, $8)
      `,
      randomUUID(),
      params.userId,
      params.ticketId,
      String(ticket.title ?? ""),
      params.body.trim(),
      "INBOUND",
      false,
      now
    );

    if (nextStatus) {
      await tx.$executeRawUnsafe(
        `
          UPDATE public."SupportTicket"
          SET status = $2::public."SupportTicketStatus", "updatedAt" = $3
          WHERE id = $1
        `,
        params.ticketId,
        nextStatus,
        now
      );
    } else {
      await tx.$executeRawUnsafe(
        `
          UPDATE public."SupportTicket"
          SET "updatedAt" = $2
          WHERE id = $1
        `,
        params.ticketId,
        now
      );
    }
  });

  const details = await legacyGetSupportTicketDetails(params.prisma, params.ticketId);
  notifyAdminSupportTicketReplyDeferred(params, details);
  return details;
}

async function legacyInsertAdminLog(
  prisma: PrismaClient,
  params: { adminId: string; action: string; targetType: string; targetId: string | null; payload: unknown }
) {
  try {
    await (prisma as any).$executeRawUnsafe(
      `
        INSERT INTO public."AdminLog"
          (id, "adminId", action, "targetType", "targetId", payload, "createdAt")
        VALUES
          ($1, $2, $3, $4, $5, $6::jsonb, $7)
      `,
      randomUUID(),
      params.adminId,
      params.action,
      params.targetType,
      params.targetId,
      JSON.stringify(params.payload ?? {}),
      new Date()
    );
  } catch {
    // Legacy admin log is best-effort only.
  }
}

async function legacyAddAdminSupportReply(params: {
  prisma: PrismaClient;
  adminId: string;
  ticketId: string;
  body: string;
}) {
  const ticketRows = (await (params.prisma as any).$queryRawUnsafe(
    `
      SELECT id, "userId", title
      FROM public."SupportTicket"
      WHERE id = $1
      LIMIT 1
    `,
    params.ticketId
  )) as Array<Record<string, unknown>>;

  const ticket = ticketRows[0];
  if (!ticket) throw new SupportNotFoundError();

  await (params.prisma as any).$transaction(async (tx: any) => {
    await tx.$executeRawUnsafe(
      `
        INSERT INTO public."Message"
          (id, "userId", "ticketId", subject, body, direction, "isRead", "createdAt")
        VALUES
          ($1, $2, $3, $4, $5, $6::public."MessageDirection", $7, $8)
      `,
      randomUUID(),
      String(ticket.userId),
      params.ticketId,
      String(ticket.title ?? ""),
      params.body.trim(),
      "OUTBOUND",
      false,
      new Date()
    );

    await tx.$executeRawUnsafe(
      `
        UPDATE public."SupportTicket"
        SET status = $2::public."SupportTicketStatus", "updatedAt" = $3
        WHERE id = $1
      `,
      params.ticketId,
      "WAITING_USER",
      new Date()
    );
  });

  await legacyInsertAdminLog(params.prisma, {
    adminId: params.adminId,
    action: "SUPPORT_TICKET_REPLY",
    targetType: "SupportTicket",
    targetId: params.ticketId,
    payload: { preview: supportBodyPreview(params.body.trim()).slice(0, 240) }
  });

  return legacyGetSupportTicketDetails(params.prisma, params.ticketId);
}

async function legacyCountUnreadSupportTickets(prisma: PrismaClient, userId: string): Promise<number> {
  const rows = (await (prisma as any).$queryRawUnsafe(
    `
      SELECT COUNT(DISTINCT "ticketId")::int AS count
      FROM public."Message"
      WHERE "userId" = $1
        AND direction = $2::public."MessageDirection"
        AND "isRead" = FALSE
        AND "ticketId" IS NOT NULL
    `,
    userId,
    "OUTBOUND"
  )) as Array<Record<string, unknown>>;

  return Number(rows[0]?.count ?? 0);
}

async function legacyUpdateAdminSupportTicketStatus(params: {
  prisma: PrismaClient;
  adminId: string;
  ticketId: string;
  status: ApiSupportTicketStatus;
}) {
  const existingRows = (await (params.prisma as any).$queryRawUnsafe(
    `
      SELECT id
      FROM public."SupportTicket"
      WHERE id = $1
      LIMIT 1
    `,
    params.ticketId
  )) as Array<Record<string, unknown>>;

  if (!existingRows[0]) {
    throw new SupportNotFoundError();
  }

  await (params.prisma as any).$executeRawUnsafe(
    `
      UPDATE public."SupportTicket"
      SET
        status = $2::public."SupportTicketStatus",
        "updatedAt" = $3,
        "closedAt" = CASE WHEN $2 = 'CLOSED' THEN $3 ELSE NULL END
      WHERE id = $1
    `,
    params.ticketId,
    params.status,
    new Date()
  );

  await legacyInsertAdminLog(params.prisma, {
    adminId: params.adminId,
    action: "SUPPORT_TICKET_STATUS_CHANGED",
    targetType: "SupportTicket",
    targetId: params.ticketId,
    payload: { status: params.status }
  });

  return legacyGetSupportTicketDetails(params.prisma, params.ticketId);
}

const ticketListInclude = {
  User: {
    select: {
      id: true,
      name: true,
      email: true
    }
  },
  Message: {
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: {
      body: true
    }
  }
} satisfies Prisma.SupportTicketInclude;

const ticketDetailsInclude = {
  User: {
    select: {
      id: true,
      name: true,
      email: true
    }
  },
  Message: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      ticketId: true,
      direction: true,
      body: true,
      createdAt: true
    }
  }
} satisfies Prisma.SupportTicketInclude;

type TicketListRecord = Prisma.SupportTicketGetPayload<{
  include: typeof ticketListInclude;
}>;

type TicketDetailsRecord = Prisma.SupportTicketGetPayload<{
  include: typeof ticketDetailsInclude;
}>;

function normalizeStatus(status: SupportTicketStatus): ApiSupportTicketStatus {
  if (status === SUPPORT_TICKET_STATUS.RESOLVED) return "CLOSED";
  if (status === SUPPORT_TICKET_STATUS.CLOSED) return "CLOSED";
  if (status === SUPPORT_TICKET_STATUS.WAITING_USER) return "WAITING_USER";
  if (status === SUPPORT_TICKET_STATUS.IN_PROGRESS) return "IN_PROGRESS";
  return "OPEN";
}

function mapMessageDirection(direction: MessageDirection): ApiSupportSenderType {
  return direction === MESSAGE_DIRECTION.OUTBOUND ? "ADMIN" : "USER";
}

function toSupportMessageDto(message: {
  id: string;
  ticketId?: string | null;
  direction: MessageDirection;
  body: string;
  createdAt: Date;
}, fallbackTicketId: string): SupportTicketMessageDto {
  return {
    id: message.id,
    ticketId: message.ticketId ?? fallbackTicketId,
    senderType: mapMessageDirection(message.direction),
    body: message.body,
    createdAt: message.createdAt.toISOString()
  };
}

function buildSupportTicketDto(params: {
  id: string;
  subject: string;
  status: SupportTicketStatus;
  userId: string;
  userName: string;
  userEmail: string;
  createdAt: Date;
  updatedAt: Date;
  lastMessage?: string;
  messages?: SupportTicketMessageDto[];
  description?: unknown;
  priority?: string | null;
}): SupportTicketDto {
  return {
    id: params.id,
    subject: params.subject,
    status: normalizeStatus(params.status),
    userId: params.userId,
    userName: params.userName,
    userEmail: params.userEmail,
    createdAt: params.createdAt.toISOString(),
    updatedAt: params.updatedAt.toISOString(),
    lastMessage: params.lastMessage,
    messages: params.messages,
    release: parseSupportDescription(params.description),
    ...(params.priority === SUPPORT_USER_HIDDEN_PRIORITY ? { hiddenByUser: true } : {})
  };
}

function mapListTicket(record: TicketListRecord): SupportTicketDto {
  const userRecord = (record as TicketListRecord & {
    user?: { id: string; name: string; email: string };
  }).User ?? (record as TicketListRecord & { user?: { id: string; name: string; email: string } }).user;
  const lastMessageRecord =
    (record as TicketListRecord & { Message?: Array<{ body?: string }>; messages?: Array<{ body?: string }> })
      .Message?.[0] ??
    (record as TicketListRecord & { Message?: Array<{ body?: string }>; messages?: Array<{ body?: string }> })
      .messages?.[0];

  return buildSupportTicketDto({
    id: record.id,
    subject: record.title,
    status: record.status,
    userId: record.userId,
    userName: userRecord?.name ?? "",
    userEmail: userRecord?.email ?? "",
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    lastMessage: lastMessageRecord?.body == null ? lastMessageRecord?.body : supportBodyPreview(lastMessageRecord.body),
    description: (record as TicketListRecord & { description?: string }).description,
    priority: (record as TicketListRecord & { priority?: string }).priority
  });
}

function mapDetailsTicket(record: TicketDetailsRecord): SupportTicketDto {
  const messages =
    (record as TicketDetailsRecord & {
      messages?: Array<{
        id: string;
        ticketId?: string | null;
        direction: MessageDirection;
        body: string;
        createdAt: Date;
      }>;
    }).Message ??
    (record as TicketDetailsRecord & {
      messages?: Array<{
        id: string;
        ticketId?: string | null;
        direction: MessageDirection;
        body: string;
        createdAt: Date;
      }>;
    }).messages ??
    [];

  return {
    ...mapListTicket(record),
    messages: messages.map((message) => toSupportMessageDto(message, record.id))
  };
}

async function loadSupportTicketDetailsOrThrow(
  prisma: PrismaClient,
  ticketId: string
): Promise<SupportTicketDto> {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    include: ticketDetailsInclude
  });

  if (!ticket) {
    throw new SupportNotFoundError();
  }

  return mapDetailsTicket(ticket);
}

function markSupportTicketMessagesReadDeferred(
  prisma: PrismaClient,
  userId: string,
  ticketId: string
): void {
  void prisma.message.updateMany({
    where: {
      userId,
      ticketId,
      direction: MESSAGE_DIRECTION.OUTBOUND,
      isRead: false
    },
    data: {
      isRead: true
    }
  }).catch((error) => {
    defaultLogger.warn(`[support] failed to mark ticket ${ticketId} as read`);
    defaultLogger.error("[support] mark read failed", error);
  });
}

async function safeWriteAdminLog(
  prisma: PrismaClient,
  params: { adminId: string; action: string; targetType: string; targetId: string | null; payload: unknown }
) {
  try {
    await prisma.adminLog.create({
      data: {
        id: randomUUID(),
        adminId: params.adminId,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        payload: params.payload
      }
    });
  } catch {
    // Admin log is best-effort only and must not block support actions.
  }
}

export class SupportAccessError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "SupportAccessError";
  }
}

export class SupportNotFoundError extends Error {
  constructor(message = "Ticket not found") {
    super(message);
    this.name = "SupportNotFoundError";
  }
}

export class SupportStorageUnavailableError extends Error {
  constructor(message = "Хранилище поддержки недоступно. Проверьте таблицы SupportTicket и Message.") {
    super(message);
    this.name = "SupportStorageUnavailableError";
  }
}

async function notifyUserAboutSupportReply(
  prisma: PrismaClient,
  ticket: Pick<SupportTicketDto, "id" | "userId">,
  body: string
): Promise<void> {
  await deliverUserNotificationSafely(prisma, {
    id: `support-reply-${ticket.id}`,
    userId: ticket.userId,
    kind: "support_reply",
    title: "Новый ответ поддержки",
    message: body.trim().slice(0, 240),
    href: `/dashboard/support?ticket=${ticket.id}`,
    resetReadState: true
  });
}

function notifyUserAboutSupportReplyDeferred(
  prisma: PrismaClient,
  ticket: Pick<SupportTicketDto, "id" | "userId">,
  body: string
): void {
  void notifyUserAboutSupportReply(prisma, ticket, supportBodyPreview(body)).catch((error) => {
    console.error("[support] reply notification failed", error);
  });
}

function notifyAdminNewSupportTicketDeferred(
  notify: (payload: TelegramNewTicketNotificationPayload) => Promise<boolean>,
  payload: TelegramNewTicketNotificationPayload,
  logger: LoggerLike
): void {
  void notify(payload).catch((error) => {
    logger.error("[support] telegram notification failed", error);
  });
}

function notifyAdminSupportTicketReplyDeferred(
  params: Pick<AddUserSupportMessageParams, "body" | "notifyAdmins" | "notify" | "logger">,
  ticket: Pick<SupportTicketDto, "id" | "subject" | "userName" | "userEmail">
): void {
  if (params.notifyAdmins === false) return;
  const notify = params.notify ?? notifyAdminSupportTicketReply;
  const logger = params.logger ?? defaultLogger;
  void notify({
    ticketId: ticket.id,
    subject: ticket.subject,
    userName: ticket.userName,
    userEmail: ticket.userEmail,
    message: supportBodyPreview(params.body.trim())
  }).catch((error) => {
    logger.error("[support] telegram reply notification failed", error);
  });
}

function supportStorageUnavailable(cause?: unknown): SupportStorageUnavailableError {
  const error = new SupportStorageUnavailableError();
  if (cause !== undefined) {
    (error as Error & { cause?: unknown }).cause = cause;
  }
  return error;
}

/** Repeated submits within this window return the same ticket. */
const SUPPORT_DUPLICATE_WINDOW_MS = 60_000;
/** Marker in SupportTicket.priority (no migration): the artist removed the ticket from their list.
 * Admins still see the whole dialog; a new admin reply brings it back for the artist. */
export const SUPPORT_USER_HIDDEN_PRIORITY = "user_hidden";

/** Removes a ticket from the artist's own list. Returns false when it is not theirs. */
export async function hideUserSupportTicket(prisma: PrismaClient, userId: string, ticketId: string): Promise<boolean> {
  const backend = await resolveSupportBackend(prisma);
  if (backend === "legacy") {
    const changed = (await (prisma as any).$executeRawUnsafe(
      `UPDATE public."SupportTicket" SET priority = $3 WHERE id = $1 AND "userId" = $2`,
      ticketId,
      userId,
      SUPPORT_USER_HIDDEN_PRIORITY
    )) as number;
    if (changed > 0) {
      await (prisma as any).$executeRawUnsafe(
        `UPDATE public."Message" SET "isRead" = true WHERE "ticketId" = $1 AND "userId" = $2`,
        ticketId,
        userId
      );
    }
    return changed > 0;
  }
  const result = await prisma.supportTicket.updateMany({
    where: { id: ticketId, userId },
    data: { priority: SUPPORT_USER_HIDDEN_PRIORITY }
  });
  // Unread replies of a removed ticket must not keep the support badge lit.
  if (result.count > 0) {
    await prisma.message.updateMany({
      where: { ticketId, userId, direction: MESSAGE_DIRECTION.OUTBOUND, isRead: false },
      data: { isRead: true }
    });
  }
  return result.count > 0;
}

export async function createSupportTicket(params: {
  prisma: PrismaClient;
  userId: string;
  userName: string;
  userEmail: string;
  subject: string;
  body: string;
  /** Stored in SupportTicket.description instead of the body (carries the release context). */
  description?: string;
  notify?: (payload: TelegramNewTicketNotificationPayload) => Promise<boolean>;
  logger?: LoggerLike;
  /** Clock for the off-hours auto-reply; tests pass a fixed time. */
  now?: Date;
}): Promise<SupportTicketDto> {
  const backend = await resolveSupportBackend(params.prisma);

  if (backend === "legacy") {
    return legacyCreateSupportTicket(params);
  }

  const logger = params.logger ?? defaultLogger;
  const notify = params.notify ?? notifyAdminNewSupportTicket;

  try {
    const ticket = await params.prisma.$transaction(async (tx) => {
      // A repeated submit (double click, a retry after a slow upload) returns the ticket just made
      // instead of a twin: same artist, same topic, within a minute. The per-artist lock makes two
      // requests that arrive together wait for each other, so the second one finds the first.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"support:" + params.userId}))::text AS locked`;
      const twin = await tx.supportTicket.findFirst({
        where: {
          userId: params.userId,
          title: params.subject.trim(),
          createdAt: { gte: new Date(Date.now() - SUPPORT_DUPLICATE_WINDOW_MS) },
          NOT: { priority: SUPPORT_USER_HIDDEN_PRIORITY }
        },
        orderBy: { createdAt: "desc" },
        select: { id: true }
      });
      if (twin) return { twinId: twin.id };

      const now = new Date();
      const firstMessageId = randomUUID();
      const createdTicket = await tx.supportTicket.create({
        data: {
          id: randomUUID(),
          userId: params.userId,
          title: params.subject.trim(),
          description: params.description ?? params.body.trim(),
          status: SUPPORT_TICKET_STATUS.OPEN,
          updatedAt: now
        }
      });

      await tx.message.create({
        data: {
          id: firstMessageId,
          userId: params.userId,
          ticketId: createdTicket.id,
          subject: params.subject.trim(),
          body: params.body.trim(),
          direction: MESSAGE_DIRECTION.INBOUND,
          createdAt: now
        }
      });

      return {
        createdAt: createdTicket.createdAt ?? now,
        firstMessageId,
        id: createdTicket.id,
        status: createdTicket.status ?? SUPPORT_TICKET_STATUS.OPEN,
        subject: createdTicket.title,
        updatedAt: createdTicket.updatedAt ?? now,
        description: createdTicket.description
      };
    });

    if ("twinId" in ticket) return await getUserSupportTicket(params.prisma, params.userId, ticket.twinId);

    const autoReply = await sendSupportAutoReplyIfOffHours(
      params.prisma,
      { id: ticket.id, userId: params.userId, title: ticket.subject },
      params.now ?? new Date(),
      logger
    );

    notifyAdminNewSupportTicketDeferred(
      notify,
      {
        ticketId: ticket.id,
        subject: ticket.subject,
        userName: params.userName,
        userEmail: params.userEmail,
        createdAt: ticket.createdAt,
        firstMessage: supportBodyPreview(params.body.trim())
      },
      logger
    );

    return buildSupportTicketDto({
      id: ticket.id,
      subject: ticket.subject,
      status: ticket.status,
      userId: params.userId,
      userName: params.userName,
      userEmail: params.userEmail,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      description: ticket.description,
      lastMessage: autoReply?.body ?? supportBodyPreview(params.body.trim()),
      messages: [
        toSupportMessageDto({
          id: ticket.firstMessageId,
          ticketId: ticket.id,
          direction: MESSAGE_DIRECTION.INBOUND,
          body: params.body.trim(),
          createdAt: ticket.createdAt
        }, ticket.id),
        ...(autoReply ? [autoReply] : [])
      ]
    });
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      return await legacyCreateSupportTicket(params);
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

/** A ticket our team opens with the first message (a prize to arrange, for example). The artist
 * gets it as a support reply: in the cabinet, Telegram and VK; the admins get the usual new-ticket
 * ping. Returns the ticket id, or null when only the legacy support storage is there. */
export async function openSupportTicketFromTeam(params: {
  prisma: PrismaClient;
  userId: string;
  subject: string;
  body: string;
  /** What the admins see in Telegram. */
  adminNote: string;
}): Promise<string | null> {
  if ((await resolveSupportBackend(params.prisma)) === "legacy") return null;
  const now = new Date();
  const ticketId = randomUUID();
  const user = await params.prisma.user.findUnique({ where: { id: params.userId }, select: { name: true, email: true } });
  await params.prisma.$transaction([
    params.prisma.supportTicket.create({
      data: {
        id: ticketId,
        userId: params.userId,
        title: params.subject.trim(),
        description: params.adminNote,
        status: SUPPORT_TICKET_STATUS.WAITING_USER,
        updatedAt: now
      }
    }),
    params.prisma.message.create({
      data: {
        id: randomUUID(),
        userId: params.userId,
        ticketId,
        subject: params.subject.trim(),
        body: params.body.trim(),
        direction: MESSAGE_DIRECTION.OUTBOUND,
        isRead: false,
        createdAt: now
      }
    })
  ]);
  notifyUserAboutSupportReplyDeferred(params.prisma, { id: ticketId, userId: params.userId }, params.body);
  notifyAdminNewSupportTicketDeferred(
    notifyAdminNewSupportTicket,
    {
      ticketId,
      subject: params.subject.trim(),
      userName: user?.name ?? "",
      userEmail: user?.email ?? "",
      createdAt: now,
      firstMessage: params.adminNote
    },
    defaultLogger
  );
  return ticketId;
}

export async function listUserSupportTickets(prisma: PrismaClient, userId: string) {
  const backend = await resolveSupportBackend(prisma);

  if (backend === "legacy") {
    return legacyListUserSupportTickets(prisma, userId);
  }

  try {
    const tickets = await prisma.supportTicket.findMany({
      where: { userId, NOT: { priority: SUPPORT_USER_HIDDEN_PRIORITY } },
      orderBy: { updatedAt: "desc" },
      include: ticketListInclude
    });
    return tickets.map(mapListTicket);
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      return await legacyListUserSupportTickets(prisma, userId);
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

export async function listUserUnreadSupportTicketSummaries(
  prisma: PrismaClient,
  userId: string,
  take = 6
): Promise<Array<{ id: string; subject: string; updatedAt: string }>> {
  const backend = await resolveSupportBackend(prisma);

  if (backend === "legacy") {
    const unreadCount = await getUserUnreadSupportTicketCount(prisma, userId);
    const tickets = await legacyListUserSupportTickets(prisma, userId);
    return tickets.slice(0, Math.min(unreadCount, take)).map((ticket) => ({
      id: ticket.id,
      subject: ticket.subject,
      updatedAt: ticket.updatedAt
    }));
  }

  const messageRepo = (prisma as PrismaClient & {
    message?: {
      findMany?: (args: unknown) => Promise<Array<{ ticketId: string | null }>>;
    };
  }).message;
  if (!messageRepo?.findMany) {
    return [];
  }

  try {
    const unreadRows = await messageRepo.findMany({
      where: {
        userId,
        direction: MESSAGE_DIRECTION.OUTBOUND,
        isRead: false,
        ticketId: { not: null }
      },
      orderBy: { createdAt: "desc" },
      distinct: ["ticketId"],
      take,
      select: {
        ticketId: true
      }
    });
    const ticketIds = unreadRows.flatMap((row) => row.ticketId ? [row.ticketId] : []);
    if (ticketIds.length === 0) return [];
    const tickets = await prisma.supportTicket.findMany({
      where: {
        userId,
        id: { in: ticketIds }
      },
      select: {
        id: true,
        title: true,
        updatedAt: true
      }
    });
    const ticketsById = new Map(tickets.map((ticket) => [ticket.id, ticket] as const));
    return ticketIds.flatMap((ticketId) => {
      const ticket = ticketsById.get(ticketId);
      return ticket ? [{
        id: ticket.id,
        subject: ticket.title,
        updatedAt: ticket.updatedAt.toISOString()
      }] : [];
    });
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      const unreadCount = await getUserUnreadSupportTicketCount(prisma, userId);
      const tickets = await legacyListUserSupportTickets(prisma, userId);
      return tickets.slice(0, Math.min(unreadCount, take)).map((ticket) => ({
        id: ticket.id,
        subject: ticket.subject,
        updatedAt: ticket.updatedAt
      }));
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

export async function markUserSupportTicketsRead(
  prisma: PrismaClient,
  userId: string
): Promise<void> {
  const backend = await resolveSupportBackend(prisma);

  if (backend === "legacy") {
    await legacyMarkUserSupportTicketsRead(prisma, userId);
    return;
  }

  try {
    await prisma.message.updateMany({
      where: {
        userId,
        direction: MESSAGE_DIRECTION.OUTBOUND,
        isRead: false,
        ticketId: {
          not: null
        }
      },
      data: {
        isRead: true
      }
    });
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      await legacyMarkUserSupportTicketsRead(prisma, userId);
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

export async function getUserSupportTicket(
  prisma: PrismaClient,
  userId: string,
  ticketId: string
) {
  const backend = await resolveSupportBackend(prisma);

  if (backend === "legacy") {
    return legacyGetUserSupportTicket(prisma, userId, ticketId);
  }

  try {
    const ticket = await loadSupportTicketDetailsOrThrow(prisma, ticketId);

    if (ticket.userId !== userId) {
      throw new SupportAccessError();
    }
    markSupportTicketMessagesReadDeferred(prisma, userId, ticket.id);
    return ticket;
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      return await legacyGetUserSupportTicket(prisma, userId, ticketId);
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

export async function addUserSupportMessage(params: AddUserSupportMessageParams) {
  const backend = await resolveSupportBackend(params.prisma);

  if (backend === "legacy") {
    return legacyAddUserSupportMessage(params);
  }

  try {
    const ticket = await params.prisma.supportTicket.findUnique({
      where: { id: params.ticketId },
      select: { id: true, userId: true, title: true, status: true }
    });

    if (!ticket) {
      throw new SupportNotFoundError();
    }

    if (ticket.userId !== params.userId) {
      throw new SupportAccessError();
    }

    const nextStatus =
      ticket.status === SUPPORT_TICKET_STATUS.WAITING_USER
        ? SUPPORT_TICKET_STATUS.IN_PROGRESS
        : ticket.status === SUPPORT_TICKET_STATUS.CLOSED || ticket.status === SUPPORT_TICKET_STATUS.RESOLVED
          ? ticket.status
          : null;

    const operations: Prisma.PrismaPromise<unknown>[] = [
      params.prisma.message.create({
        data: {
          id: randomUUID(),
          userId: params.userId,
          ticketId: ticket.id,
          subject: ticket.title,
          body: params.body.trim(),
          direction: MESSAGE_DIRECTION.INBOUND
        }
      }),
      params.prisma.supportTicket.update({
        where: { id: ticket.id },
        data: {
          updatedAt: new Date(),
          ...(nextStatus ? { status: nextStatus } : {})
        }
      })
    ];

    await params.prisma.$transaction(operations);
    if (params.notifyAdmins !== false) {
      await sendSupportAutoReplyIfOffHours(params.prisma, ticket, params.now ?? new Date(), params.logger);
    }
    const details = await loadSupportTicketDetailsOrThrow(params.prisma, ticket.id);
    notifyAdminSupportTicketReplyDeferred(params, details);
    return details;
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      return await legacyAddUserSupportMessage(params);
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

export async function listAdminSupportTickets(prisma: PrismaClient) {
  const backend = await resolveSupportBackend(prisma);

  if (backend === "legacy") {
    return legacyListAdminSupportTickets(prisma);
  }

  try {
    const tickets = await prisma.supportTicket.findMany({
      orderBy: { updatedAt: "desc" },
      include: ticketListInclude
    });
    return tickets.map(mapListTicket);
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      return await legacyListAdminSupportTickets(prisma);
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

/**
 * The admin list with partner tickets marked; open tickets of partners come first (personal manager,
 * priority answers).
 */
export async function listAdminSupportTicketsWithPartners(prisma: PrismaClient) {
  const [tickets, brands] = await Promise.all([
    listAdminSupportTickets(prisma),
    listActivePartnerBrands(prisma).catch(() => new Map<string, string>())
  ]);
  if (brands.size === 0) return tickets;
  const marked = tickets.map((ticket) => ({ ...ticket, partnerBrand: brands.get(ticket.userId) ?? null }));
  return partnersFirst(marked, (ticket) => Boolean(ticket.partnerBrand) && ticket.status !== "CLOSED");
}

export async function getAdminSupportTicket(prisma: PrismaClient, ticketId: string) {
  const backend = await resolveSupportBackend(prisma);

  if (backend === "legacy") {
    return legacyGetSupportTicketDetails(prisma, ticketId);
  }

  try {
    return loadSupportTicketDetailsOrThrow(prisma, ticketId);
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      return await legacyGetSupportTicketDetails(prisma, ticketId);
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

export async function addAdminSupportReply(params: {
  prisma: PrismaClient;
  adminId: string;
  ticketId: string;
  body: string;
}) {
  const backend = await resolveSupportBackend(params.prisma);

  if (backend === "legacy") {
    const result = await legacyAddAdminSupportReply(params);
    notifyUserAboutSupportReplyDeferred(params.prisma, result, params.body);
    return result;
  }

  try {
    const ticket = await params.prisma.supportTicket.findUnique({
      where: { id: params.ticketId },
      select: { id: true, userId: true, title: true }
    });

    if (!ticket) {
      throw new SupportNotFoundError();
    }

    await params.prisma.$transaction([
      params.prisma.message.create({
        data: {
          id: randomUUID(),
          userId: ticket.userId,
          ticketId: ticket.id,
          subject: ticket.title,
          body: params.body.trim(),
          direction: MESSAGE_DIRECTION.OUTBOUND,
          isRead: false
        }
      }),
      params.prisma.supportTicket.update({
        where: { id: ticket.id },
        data: {
          status: SUPPORT_TICKET_STATUS.WAITING_USER,
          updatedAt: new Date(),
          // A reply brings a ticket the artist removed back into their list.
          priority: "normal"
        }
      })
    ]);

    await safeWriteAdminLog(params.prisma, {
      adminId: params.adminId,
      action: "SUPPORT_TICKET_REPLY",
      targetType: "SupportTicket",
      targetId: ticket.id,
      payload: {
        preview: supportBodyPreview(params.body.trim()).slice(0, 240)
      }
    });

    notifyUserAboutSupportReplyDeferred(params.prisma, ticket, params.body);

    return loadSupportTicketDetailsOrThrow(params.prisma, ticket.id);
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      const result = await legacyAddAdminSupportReply(params);
      notifyUserAboutSupportReplyDeferred(params.prisma, result, params.body);
      return result;
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

export async function getUserUnreadSupportTicketCount(
  prisma: PrismaClient,
  userId: string
): Promise<number> {
  const backend = await resolveSupportBackend(prisma);

  if (backend === "legacy") {
    return legacyCountUnreadSupportTickets(prisma, userId);
  }

  try {
    const unreadByTicket = await prisma.message.groupBy({
      by: ["ticketId"],
      where: {
        userId,
        direction: MESSAGE_DIRECTION.OUTBOUND,
        isRead: false,
        ticketId: {
          not: null
        }
      }
    });

    return unreadByTicket.length;
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      return await legacyCountUnreadSupportTickets(prisma, userId);
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}

export async function updateAdminSupportTicketStatus(params: {
  prisma: PrismaClient;
  adminId: string;
  ticketId: string;
  status: ApiSupportTicketStatus;
}) {
  const backend = await resolveSupportBackend(params.prisma);

  if (backend === "legacy") {
    return legacyUpdateAdminSupportTicketStatus(params);
  }

  try {
    const existing = await params.prisma.supportTicket.findUnique({
      where: { id: params.ticketId },
      select: { id: true }
    });

    if (!existing) {
      throw new SupportNotFoundError();
    }

    const mappedStatus =
      params.status === "OPEN"
        ? SUPPORT_TICKET_STATUS.OPEN
        : params.status === "IN_PROGRESS"
          ? SUPPORT_TICKET_STATUS.IN_PROGRESS
          : params.status === "WAITING_USER"
            ? SUPPORT_TICKET_STATUS.WAITING_USER
            : SUPPORT_TICKET_STATUS.CLOSED;

    await params.prisma.supportTicket.update({
      where: { id: params.ticketId },
      data: {
        status: mappedStatus,
        closedAt: mappedStatus === SUPPORT_TICKET_STATUS.CLOSED ? new Date() : null,
        updatedAt: new Date()
      }
    });

    await safeWriteAdminLog(params.prisma, {
      adminId: params.adminId,
      action: "SUPPORT_TICKET_STATUS_CHANGED",
      targetType: "SupportTicket",
      targetId: params.ticketId,
      payload: { status: params.status }
    });

    return getAdminSupportTicket(params.prisma, params.ticketId);
  } catch (error) {
    if (!isSupportTablesMissingError(error)) {
      throw error;
    }
    try {
      return await legacyUpdateAdminSupportTicketStatus(params);
    } catch (legacyError) {
      throw supportStorageUnavailable(legacyError);
    }
  }
}
