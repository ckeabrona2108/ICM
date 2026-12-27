import { randomBytes } from "node:crypto";

import type { PrismaClient } from "@prisma/client";

import {
  AccountEmailUnavailableError,
  canReceiveAccountEmail,
  escapeEmailHtml,
  sendAccountEmail,
  type AccountEmail
} from "@/lib/account-security";
import { isAnyPrismaTableMissingError } from "@/lib/prisma-errors";

const TABLES = ["icecream.moderator_access", "moderator_access"];
const INVITE_TTL_MS = 7 * 24 * 60 * 60_000;

export class ModeratorInviteError extends Error {}

export interface ModeratorRow {
  userId: string;
  name: string;
  email: string;
  invitedAt: string;
  activatedAt: string | null;
}

/** Closed on any failure: a missing table or a lost connection never gives access. */
export async function isActiveModerator(
  prisma: Pick<PrismaClient, "moderator_access">,
  userId: string | null | undefined
): Promise<boolean> {
  if (!userId) return false;
  try {
    const row = await prisma.moderator_access.findUnique({ where: { user_id: userId }, select: { activated_at: true } });
    return Boolean(row?.activated_at);
  } catch (error) {
    if (!isAnyPrismaTableMissingError(error, TABLES)) console.error("[moderator-access] check failed", error);
    return false;
  }
}

/**
 * Called once the person has set a password through an emailed link. Registration does not prove the
 * address, so an account somebody else opened with it gets nothing until its owner opens the letter.
 */
export async function activateInvitedModerator(prisma: Pick<PrismaClient, "moderator_access">, userId: string): Promise<void> {
  try {
    await prisma.moderator_access.updateMany({
      where: { user_id: userId, activated_at: null },
      data: { activated_at: new Date() }
    });
  } catch (error) {
    if (!isAnyPrismaTableMissingError(error, TABLES)) throw error;
  }
}

export async function listModerators(prisma: PrismaClient): Promise<ModeratorRow[]> {
  const rows = await prisma.moderator_access.findMany({
    orderBy: { invited_at: "desc" },
    include: { user: { select: { name: true, email: true } } }
  });
  return rows.map((row) => ({
    userId: row.user_id,
    name: row.user.name,
    email: row.user.email,
    invitedAt: row.invited_at.toISOString(),
    activatedAt: row.activated_at?.toISOString() ?? null
  }));
}

export function buildModeratorInviteEmail(params: { to: string; url: string }): AccountEmail {
  const url = escapeEmailHtml(params.url);
  return {
    to: params.to,
    subject: "Приглашение в кабинет модератора ICECREAMMUSIC",
    text: `Здравствуйте.\n\nВас пригласили модератором в ICECREAMMUSIC. Задайте пароль, чтобы открыть кабинет: ${params.url}\n\nПотом входите с этой почтой и новым паролем. Ссылка действует 7 дней. Если вы не ждали приглашения, просто проигнорируйте письмо.`,
    html:
      "<p>Здравствуйте.</p>" +
      "<p>Вас пригласили модератором в ICECREAMMUSIC. Задайте пароль, чтобы открыть кабинет:</p>" +
      `<p><a href="${url}">${url}</a></p>` +
      "<p>Потом входите с этой почтой и новым паролем. Ссылка действует 7 дней. Если вы не ждали приглашения, просто проигнорируйте письмо.</p>"
  };
}

/** Invites by email, or sends the letter again to somebody who has not set a password yet. */
export async function inviteModerator(
  prisma: PrismaClient,
  params: { email: string; name?: string; invitedBy: string; baseUrl: string; isAdminEmail: (email: string) => boolean },
  send: (email: AccountEmail) => Promise<void> = sendAccountEmail
): Promise<void> {
  const email = params.email.trim().toLowerCase();
  if (!canReceiveAccountEmail(email)) throw new ModeratorInviteError("На этот адрес нельзя отправить письмо.");

  const found = await prisma.user.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, email: true, isAdmin: true },
    take: 2
  });
  if (found.length > 1) throw new ModeratorInviteError("С этой почтой есть несколько аккаунтов. Укажите другую.");
  if (params.isAdminEmail(email) || found[0]?.isAdmin) {
    throw new ModeratorInviteError("Это админ: у него уже есть все разделы.");
  }

  const user = found[0] ?? (await prisma.user.create({ data: { email, name: params.name?.trim() || "Модератор" }, select: { id: true, email: true } }));
  if (await isActiveModerator(prisma, user.id)) throw new ModeratorInviteError("Этот человек уже модератор.");

  await prisma.moderator_access.upsert({
    where: { user_id: user.id },
    create: { user_id: user.id, invited_by: params.invitedBy },
    update: { invited_by: params.invitedBy, invited_at: new Date() }
  });

  const token = randomBytes(32).toString("hex");
  await prisma.verification_tokens.create({
    data: { user_id: user.id, token, type: "recover", expires: new Date(Date.now() + INVITE_TTL_MS) }
  });
  try {
    await send(
      buildModeratorInviteEmail({ to: user.email, url: `${params.baseUrl}/reset-password?token=${encodeURIComponent(token)}` })
    );
  } catch (error) {
    await prisma.verification_tokens.deleteMany({ where: { token } });
    if (!(error instanceof AccountEmailUnavailableError)) console.error("[moderator-access] invite letter failed", error);
    throw new ModeratorInviteError("Приглашение сохранено, но письмо не ушло. Отправьте его ещё раз чуть позже.");
  }
}

/** Closes the sections at once; the account itself stays as an ordinary one. */
export async function removeModerator(prisma: PrismaClient, userId: string): Promise<boolean> {
  return (await prisma.moderator_access.deleteMany({ where: { user_id: userId } })).count > 0;
}
