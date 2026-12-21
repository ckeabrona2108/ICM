import { partnerSiteLabel, partnerSiteOrigin } from "@/lib/partner-site";
import { sendPreparedUserEmail } from "@/lib/user-event-email";

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * The letter a new partner gets when an administrator turns partner mode on: where the cabinet
 * is, what to do first, and that the address can be changed through the moderator.
 */
export function buildPartnerInviteEmail(params: { name?: string | null; brandName: string; slug: string }) {
  const cabinetUrl = `${partnerSiteOrigin(params.slug)}/dashboard/partner`;
  const address = partnerSiteLabel(params.slug);
  const greeting = params.name?.trim() ? `Добрый день, ${params.name.trim()}!` : "Добрый день!";
  const subject = "Вас пригласили в партнёрскую программу ICECREAMMUSIC";
  const steps = [
    "Войдите со своей почтой и паролем от ICECREAMMUSIC.",
    "Пройдите короткую настройку: расскажите о себе, добавьте услуги и логотип.",
    "Отправьте витрину на проверку: после одобрения клиенты смогут оставлять заявки."
  ];
  const text = [
    greeting,
    "",
    `Для «${params.brandName}» открыт кабинет партнёра ICECREAMMUSIC: витрина для клиентов, заявки, чаты с клиентами в Telegram и VK, проекты и выпуск релизов.`,
    "",
    `Ваш кабинет: ${cabinetUrl}`,
    "",
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    `Адрес вашей страницы сейчас: ${address}. Если хотите другой, впишите его при настройке: модератор проверит его вместе с витриной.`,
    "",
    "Если вы не ждали этого письма, просто ответьте на него, и мы разберёмся.",
    "Команда ICECREAMMUSIC"
  ].join("\n");
  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif;line-height:1.55;color:#101828;max-width:560px;">`,
    `<p style="margin:0 0 12px;font-size:16px;">${escapeHtml(greeting)}</p>`,
    `<p style="margin:0 0 16px;">Для «<b>${escapeHtml(params.brandName)}</b>» открыт кабинет партнёра ICECREAMMUSIC: витрина для клиентов, заявки, чаты с клиентами в Telegram и VK, проекты и выпуск релизов.</p>`,
    `<p style="margin:0 0 20px;"><a href="${cabinetUrl}" style="display:inline-block;padding:12px 18px;background:#7b61ff;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:bold;">Открыть кабинет партнёра</a></p>`,
    `<ol style="margin:0 0 16px;padding-left:20px;">${steps.map((step) => `<li style="margin:0 0 6px;">${escapeHtml(step)}</li>`).join("")}</ol>`,
    `<p style="margin:0 0 16px;padding:12px 14px;background:#f4f1ff;border-radius:10px;">Адрес вашей страницы сейчас: <b>${escapeHtml(address)}</b>. Если хотите другой, впишите его при настройке: модератор проверит его вместе с витриной.</p>`,
    `<p style="margin:0 0 4px;color:#475467;font-size:13px;">Если кнопка не открывается, скопируйте ссылку: <a href="${cabinetUrl}" style="color:#7b61ff;">${escapeHtml(cabinetUrl)}</a></p>`,
    `<p style="margin:16px 0 0;color:#475467;font-size:13px;">Если вы не ждали этого письма, просто ответьте на него, и мы разберёмся.<br>Команда ICECREAMMUSIC</p>`,
    `</div>`
  ].join("");
  return { subject, text, html, cabinetUrl };
}

/** Sends the invitation; false when mail is not set up or the account has no email. */
export async function sendPartnerInviteEmail(params: { to: string | null | undefined; name?: string | null; brandName: string; slug: string }) {
  const letter = buildPartnerInviteEmail(params);
  try {
    return await sendPreparedUserEmail({ to: params.to, subject: letter.subject, text: letter.text, html: letter.html });
  } catch (error) {
    console.error("[partner-invite] email failed", error instanceof Error ? error.message : error);
    return false;
  }
}
