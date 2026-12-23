import type { PrismaClient } from "@prisma/client";

import { getActivePartnerById } from "@/lib/partner-account";
import { deliverMail, labelBaseUrlFor } from "@/lib/partner-platform-mail";
import type { ReleaseSplit } from "@/lib/partner-platform-payouts";

const escapeHtml = (value: string) => value.replace(/[&<>"']/gu, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

/** The text of the letter to a new release participant: who named him, for what, and where his money shows. */
export function splitInviteText(params: { brandName: string; ownerName: string; releaseTitle: string; split: ReleaseSplit; base: string | null; member: boolean }): { subject: string; text: string } {
  const { split } = params;
  const where = params.member
    ? params.base ? `Ваши начисления по нему — в кабинете: ${params.base}/dashboard/label` : "Ваши начисления по нему — в вашем кабинете лейбла."
    : params.base
      ? `Чтобы видеть начисления, зарегистрируйтесь на ${params.base}/register с этой почтой (${split.email}). До регистрации лейбл присылает отчёты на почту.`
      : `Лейбл будет присылать отчёты на эту почту (${split.email}).`;
  return {
    subject: `Вы участник релиза «${params.releaseTitle}» — ${params.brandName}`,
    text: [
      `Здравствуйте, ${split.name}!`,
      "",
      `${params.ownerName} указал вас участником релиза «${params.releaseTitle}»${split.role ? ` (${split.role})` : ""} на лейбле ${params.brandName}.`,
      `Ваша доля — ${split.percent}% от дохода артиста с этого релиза. Начисления — по квартальным отчётам площадок.`,
      where,
      "",
      "Если это ошибка, просто ответьте на это письмо.",
      "",
      params.brandName
    ].join("\n")
  };
}

/** Tells each new participant, from the label; never throws. */
export async function notifySplitParticipantsSafe(prisma: PrismaClient, params: { partnerId: string; releaseId: string; invited: ReleaseSplit[] }): Promise<number> {
  if (!params.invited.length) return 0;
  try {
    const [partner, base, rows] = await Promise.all([
      getActivePartnerById(prisma, params.partnerId),
      labelBaseUrlFor(params.partnerId),
      prisma.$queryRawUnsafe<Array<{ title: string | null; owner: string | null }>>(
        `SELECT r.title, coalesce(nullif(r.performer, ''), u.name, u.email) AS owner
           FROM icecream.release r LEFT JOIN icecream."user" u ON u.id = coalesce((r.roles->'partnerPlatform'->>'artistUserId')::uuid, r."userId")
          WHERE r.id::text = $1 LIMIT 1`,
        params.releaseId
      )
    ]);
    if (!partner) return 0;
    const emails = params.invited.map((split) => split.email!).filter(Boolean);
    const members = new Set(
      (
        await prisma.$queryRawUnsafe<Array<{ email: string }>>(
          `SELECT lower(u.email) AS email FROM icecream.partner_platform_members m JOIN icecream."user" u ON u.id = m.user_id
            WHERE m.partner_id = $1::uuid AND lower(u.email) = ANY($2::text[])`,
          params.partnerId,
          emails
        ).catch(() => [])
      ).map((row) => row.email)
    );
    let sent = 0;
    for (const split of params.invited) {
      if (!split.email) continue;
      const letter = splitInviteText({
        brandName: partner.brandName,
        ownerName: rows[0]?.owner ?? "Артист",
        releaseTitle: rows[0]?.title || "Без названия",
        split,
        base,
        member: members.has(split.email)
      });
      const html = letter.text.split("\n").map((row) => (row ? `<p style="margin:0 0 8px">${escapeHtml(row)}</p>` : "")).join("");
      const ok = await deliverMail({ to: split.email, subject: letter.subject, text: letter.text, html, brandPartnerId: partner.id }).catch((error) => {
        console.error("[partner-platform] split invite failed", { partnerId: partner.id, error });
        return false;
      });
      if (ok) sent += 1;
    }
    return sent;
  } catch (error) {
    console.error("[partner-platform] split invites failed", { partnerId: params.partnerId, error });
    return 0;
  }
}

const rub = (value: number) => `${new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} ₽`;

async function sendPlain(params: { to: string; subject: string; text: string; brandPartnerId?: string }): Promise<boolean> {
  const html = params.text.split("\n").map((row) => (row ? `<p style="margin:0 0 8px">${escapeHtml(row)}</p>` : "")).join("");
  return deliverMail({ to: params.to, subject: params.subject, text: params.text, html, ...(params.brandPartnerId ? { brandPartnerId: params.brandPartnerId } : {}) });
}

/** The artist is asked, from the label, to confirm a new expense; never throws. */
export async function notifyExpenseAddedSafe(prisma: PrismaClient, params: { partnerId: string; artistUserId: string; title: string; amount: number; receipt: boolean }): Promise<boolean> {
  try {
    const [partner, base, user] = await Promise.all([
      getActivePartnerById(prisma, params.partnerId),
      labelBaseUrlFor(params.partnerId),
      prisma.user.findUnique({ where: { id: params.artistUserId }, select: { email: true, name: true } })
    ]);
    if (!partner || !user?.email) return false;
    const text = [
      `Здравствуйте${user.name ? `, ${user.name}` : ""}!`,
      "",
      `Лейбл ${partner.brandName} записал расход на вас: «${params.title}» — ${rub(params.amount)}${params.receipt ? ", чек приложен" : ", без чека"}.`,
      "Он будет удерживаться из ваших начислений, только если вы его подтвердите. Не согласны — отклоните и напишите почему.",
      base ? `Подтвердить или отклонить: ${base}/dashboard/label` : "Подтвердить или отклонить можно на главной странице кабинета.",
      "",
      partner.brandName
    ].join("\n");
    return await sendPlain({ to: user.email, subject: `Подтвердите расход «${params.title}» — ${partner.brandName}`, text, brandPartnerId: partner.id });
  } catch (error) {
    console.error("[partner-platform] expense notice failed", { partnerId: params.partnerId, error });
    return false;
  }
}

/** The label learns the artist's answer; never throws. */
export async function notifyExpenseDecidedSafe(prisma: PrismaClient, params: { partnerId: string; artistUserId: string; title: string; amount: number; confirmed: boolean; reason: string | null }): Promise<boolean> {
  try {
    const partner = await getActivePartnerById(prisma, params.partnerId);
    if (!partner) return false;
    const [owner, artist] = await Promise.all([
      prisma.user.findUnique({ where: { id: partner.userId }, select: { email: true } }),
      prisma.user.findUnique({ where: { id: params.artistUserId }, select: { email: true, name: true } })
    ]);
    if (!owner?.email) return false;
    const who = artist?.name || artist?.email || "Артист";
    const text = [
      params.confirmed
        ? `${who} подтвердил расход «${params.title}» — ${rub(params.amount)}. Он будет удерживаться из его следующих начислений.`
        : `${who} не согласен с расходом «${params.title}» — ${rub(params.amount)}. Причина: ${params.reason ?? "—"}. Удерживаться он не будет.`,
      "",
      "Подробности — на вашей платформе: «Артисты» → карточка артиста."
    ].join("\n");
    return await sendPlain({ to: owner.email, subject: `${params.confirmed ? "Расход подтверждён" : "Расход отклонён"}: «${params.title}»`, text });
  } catch (error) {
    console.error("[partner-platform] expense decision notice failed", { partnerId: params.partnerId, error });
    return false;
  }
}

const shareText = (share: number | null, contractShare: number) => (share === null ? `${contractShare}% — как в договоре` : `${share}%`);

/** The artist hears that the label offers him an individual share; never throws. */
export async function notifyShareOfferedSafe(prisma: PrismaClient, params: { partnerId: string; artistUserId: string; share: number | null; current: number; contractShare: number }): Promise<boolean> {
  try {
    const [partner, base, user] = await Promise.all([
      getActivePartnerById(prisma, params.partnerId),
      labelBaseUrlFor(params.partnerId),
      prisma.user.findUnique({ where: { id: params.artistUserId }, select: { email: true, name: true } })
    ]);
    if (!partner || !user?.email) return false;
    const text = [
      `Здравствуйте${user.name ? `, ${user.name}` : ""}!`,
      "",
      `Лейбл ${partner.brandName} предлагает изменить вашу долю дохода: сейчас ${params.current}%, предлагает ${shareText(params.share, params.contractShare)}.`,
      "Пока вы не примете предложение, всё считается по-старому. Принятая доля действует для отчётов, которые придут после этого.",
      base ? `Принять или отказаться: ${base}/dashboard/label` : "Принять или отказаться можно на главной странице кабинета.",
      "",
      partner.brandName
    ].join("\n");
    return await sendPlain({ to: user.email, subject: `Предложение по вашей доле — ${partner.brandName}`, text, brandPartnerId: partner.id });
  } catch (error) {
    console.error("[partner-platform] share offer notice failed", { partnerId: params.partnerId, error });
    return false;
  }
}

/** The label learns the artist's answer about the share; never throws. */
export async function notifyShareDecidedSafe(prisma: PrismaClient, params: { partnerId: string; artistUserId: string; share: number | null; contractShare: number; accepted: boolean }): Promise<boolean> {
  try {
    const partner = await getActivePartnerById(prisma, params.partnerId);
    if (!partner) return false;
    const [owner, artist] = await Promise.all([
      prisma.user.findUnique({ where: { id: partner.userId }, select: { email: true } }),
      prisma.user.findUnique({ where: { id: params.artistUserId }, select: { email: true, name: true } })
    ]);
    if (!owner?.email) return false;
    const who = artist?.name || artist?.email || "Артист";
    const text = [
      params.accepted
        ? `${who} принял долю ${shareText(params.share, params.contractShare)}. Она действует для отчётов, которые придут с этого дня.`
        : `${who} отказался от доли ${shareText(params.share, params.contractShare)}. Всё считается по-прежнему.`,
      "",
      "Подробности — на вашей платформе: «Артисты» → карточка артиста."
    ].join("\n");
    return await sendPlain({ to: owner.email, subject: `${who}: ${params.accepted ? "доля принята" : "отказ от доли"}`, text });
  } catch (error) {
    console.error("[partner-platform] share decision notice failed", { partnerId: params.partnerId, error });
    return false;
  }
}

const rubText = (value: number) => `${value.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;

/** The label hears about a new payout request; never throws. */
export async function notifyPayoutRequestedSafe(prisma: PrismaClient, params: { partnerId: string; artistName: string; amount: number; methodLabel: string }): Promise<boolean> {
  try {
    const partner = await getActivePartnerById(prisma, params.partnerId);
    if (!partner) return false;
    const owner = await prisma.user.findUnique({ where: { id: partner.userId }, select: { email: true } });
    if (!owner?.email) return false;
    const text = [
      `${params.artistName} просит выплату ${rubText(params.amount)} — ${params.methodLabel.toLowerCase()}.`,
      "",
      "Реквизиты и расчёт — на вашей платформе: «Выплаты артистам» → «Заявки на выплату». Переведите деньги и нажмите «Выплачено» или отклоните с причиной."
    ].join("\n");
    return await sendPlain({ to: owner.email, subject: `Заявка на выплату: ${params.artistName}, ${rubText(params.amount)}`, text });
  } catch (error) {
    console.error("[partner-platform] payout request notice failed", { partnerId: params.partnerId, error });
    return false;
  }
}

/** The artist hears the label's answer to a payout request; never throws. */
export async function notifyPayoutDecidedSafe(prisma: PrismaClient, params: { partnerId: string; artistUserId: string; amount: number; paid: boolean; note: string | null }): Promise<boolean> {
  try {
    const [partner, base, user] = await Promise.all([
      getActivePartnerById(prisma, params.partnerId),
      labelBaseUrlFor(params.partnerId),
      prisma.user.findUnique({ where: { id: params.artistUserId }, select: { email: true } })
    ]);
    if (!partner || !user?.email) return false;
    const text = [
      params.paid
        ? `${partner.brandName} отметил вашу выплату ${rubText(params.amount)} как отправленную. Проверьте поступление на карту или счёт.`
        : `${partner.brandName} отклонил заявку на выплату ${rubText(params.amount)}.`,
      params.note ? `${params.paid ? "Комментарий" : "Причина"}: «${params.note}»` : "",
      "",
      base ? `Подробности — в кабинете: ${base}/dashboard/label` : "Подробности — в вашем кабинете лейбла."
    ].filter((row, index, rows) => row || rows[index - 1]).join("\n");
    return await sendPlain({ to: user.email, subject: `${params.paid ? "Выплата отправлена" : "Заявка на выплату отклонена"} — ${partner.brandName}`, text, brandPartnerId: partner.id });
  } catch (error) {
    console.error("[partner-platform] payout decision notice failed", { partnerId: params.partnerId, error });
    return false;
  }
}

/** A chat message woke the other side: the label by mail and bell, the artist by mail from the label and his bell. */
export async function notifyChatMessageSafe(prisma: PrismaClient, params: { partnerId: string; artistUserId: string; to: "label" | "artist"; text: string }): Promise<void> {
  try {
    const [partner, base, artist] = await Promise.all([
      getActivePartnerById(prisma, params.partnerId),
      labelBaseUrlFor(params.partnerId),
      prisma.user.findUnique({ where: { id: params.artistUserId }, select: { email: true, name: true } })
    ]);
    if (!partner) return;
    const preview = params.text.length > 300 ? `${params.text.slice(0, 300)}…` : params.text;
    const { deliverUserNotificationSafely } = await import("@/lib/notification-delivery-service");
    if (params.to === "label") {
      const who = artist?.name || artist?.email || "Артист";
      const owner = await prisma.user.findUnique({ where: { id: partner.userId }, select: { email: true } });
      await deliverUserNotificationSafely(prisma, {
        id: `label-chat:${params.partnerId}:${params.artistUserId}:${Date.now()}`,
        userId: partner.userId,
        kind: "partner_platform_chat",
        title: `Сообщение от ${who}`,
        message: preview,
        href: `/dashboard/partner/platform?tab=chats&artist=${params.artistUserId}`,
        sendEmail: false,
        sendVk: false,
        sendTelegram: false
      });
      if (owner?.email) {
        await sendPlain({ to: owner.email, subject: `${who} написал вам на платформе`, text: [`${who}:`, `«${preview}»`, "", "Ответить — на вашей платформе: «Чаты»."].join("\n") });
      }
      return;
    }
    await deliverUserNotificationSafely(prisma, {
      id: `label-chat:${params.partnerId}:${params.artistUserId}:${Date.now()}`,
      userId: params.artistUserId,
      kind: "partner_platform_chat",
      title: `Сообщение от ${partner.brandName}`,
      message: preview,
      href: "/dashboard/label/chat",
      sendEmail: false,
      sendTelegram: true
    });
    if (artist?.email) {
      await sendPlain({
        to: artist.email,
        subject: `Новое сообщение от ${partner.brandName}`,
        text: [`${partner.brandName}:`, `«${preview}»`, "", base ? `Ответить: ${base}/dashboard/label/chat` : "Ответить можно в кабинете: «Чат с лейблом»."].join("\n"),
        brandPartnerId: partner.id
      });
    }
  } catch (error) {
    console.error("[partner-platform] chat notice failed", { partnerId: params.partnerId, error });
  }
}
