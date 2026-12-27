import { escapeEmailHtml } from "@/lib/account-security";
import { prisma } from "@/lib/prisma";
import { isAnyPrismaTableMissingError } from "@/lib/prisma-errors";
import { notifyAdminReleaseSubmitted, type TelegramReleaseModerationNotificationPayload } from "@/lib/telegram-notifier";
import { sendPreparedUserEmail } from "@/lib/user-event-email";

type ReleaseSubmittedNotice = TelegramReleaseModerationNotificationPayload & { releaseId: string };

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim() || "http://localhost:3000").replace(/\/+$/u, "");
}

export function buildReleaseSubmittedEmail(notice: ReleaseSubmittedNotice): { subject: string; text: string; html: string } {
  const release = `${notice.releaseTitle} — ${notice.artistName}`;
  const lines = [notice.paid ? `Релиз оплачен и ждёт модерации: ${release}` : `Новый релиз на модерации: ${release}`];
  if (notice.newArtists?.length) lines.push(`Новый артист, нужна новая карточка: ${notice.newArtists.join(", ")}`);
  const url = `${appUrl()}/admin/releases/${encodeURIComponent(notice.releaseId)}`;
  return {
    subject: `Релиз на модерации: ${release}`.replace(/[\r\n]+/gu, " "),
    text: [...lines, `Открыть релиз: ${url}`].join("\n\n"),
    html: [...lines.map(escapeEmailHtml), `<a href="${escapeEmailHtml(url)}">Открыть релиз</a>`].map((line) => `<p>${line}</p>`).join("")
  };
}

/** Never throws: a letter that did not go out must not affect the release or the Telegram message. */
export async function emailModeratorsReleaseSubmitted(
  notice: ReleaseSubmittedNotice,
  deps: { prisma: Pick<typeof prisma, "moderator_access">; send: typeof sendPreparedUserEmail } = { prisma, send: sendPreparedUserEmail }
): Promise<void> {
  try {
    const moderators = await deps.prisma.moderator_access.findMany({
      where: { activated_at: { not: null }, user: { isAdmin: false } },
      select: { user: { select: { email: true } } }
    });
    const letter = buildReleaseSubmittedEmail(notice);
    for (const { user } of moderators) {
      try {
        if (!(await deps.send({ to: user.email, ...letter }))) {
          console.error("[release-submitted] moderator letter not sent", { releaseId: notice.releaseId });
        }
      } catch (error) {
        console.error("[release-submitted] moderator letter failed", { releaseId: notice.releaseId, error });
      }
    }
  } catch (error) {
    if (!isAnyPrismaTableMissingError(error, ["icecream.moderator_access", "moderator_access"])) {
      console.error("[release-submitted] moderators unavailable", { releaseId: notice.releaseId, error });
    }
  }
}

/** A release entered the moderation queue: admins hear in Telegram, moderators by email. */
export async function notifyReleaseSubmitted(notice: ReleaseSubmittedNotice): Promise<void> {
  const letters = emailModeratorsReleaseSubmitted(notice);
  try {
    await notifyAdminReleaseSubmitted(notice);
  } finally {
    await letters;
  }
}
