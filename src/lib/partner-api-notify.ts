import { PARTNER_API_GRACE_DAYS, PARTNER_API_PLANS, partnerApiPlan, type PartnerApiPlanId } from "@/lib/partner-api-plans";
import { sendPartnerNotification } from "@/lib/partner-notifications";
import { notifyAdminPartnerApi } from "@/lib/telegram-notifier";
import { sendPreparedUserEmail } from "@/lib/user-event-email";

/**
 * Letters and cabinet notices of the API subscription. The tariffs live only here and in the cabinet
 * after approval: nothing public carries the prices.
 */
const API_PAGE = "/dashboard/partner/api";

function siteUrl(): string {
  return (process.env.NEXTAUTH_URL?.trim() || "https://www.icecreammusic.net").replace(/\/+$/u, "");
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function buildPartnerApiApprovedEmail(params: { brandName: string; planId?: PartnerApiPlanId | null; url?: string }): { subject: string; text: string; html: string } {
  const url = params.url ?? `${siteUrl()}${API_PAGE}`;
  const chosen = partnerApiPlan(params.planId);
  const subject = "Заявка на API одобрена — можно оплатить";
  const chosenLine = chosen ? `Вы выбрали тариф «${chosen.title}» — ${chosen.priceLabel}. Можно оплатить его или выбрать другой:` : "Осталось выбрать тариф и оплатить:";
  const lines = PARTNER_API_PLANS.map((plan) => `• ${plan.title}: ${plan.priceLabel}, вам ${plan.royaltyPercent}% дохода`);
  const text = [
    `Здравствуйте, ${params.brandName}!`,
    "",
    `Мы одобрили вашу заявку на API и White Label ICECREAMMUSIC. ${chosenLine}`,
    "",
    ...lines,
    "",
    `Если продление не оплачено, ${PARTNER_API_GRACE_DAYS} дня всё работает как обычно, потом приём новых релизов останавливается. Каталог, отчёты и статистика остаются у вас.`,
    "",
    `Перейти к оплате: ${url}`
  ].join("\n");
  const rows = PARTNER_API_PLANS.map(
    (plan) =>
      `<tr><td style="padding:10px 14px;border-top:1px solid #e4e7ec;font-weight:600;color:#101828;">${plan.title}</td>` +
      `<td style="padding:10px 14px;border-top:1px solid #e4e7ec;color:#101828;">${plan.priceLabel}</td>` +
      `<td style="padding:10px 14px;border-top:1px solid #e4e7ec;color:#101828;">${plan.royaltyPercent}% дохода вам</td></tr>`
  ).join("");
  const html =
    `<p>Здравствуйте, ${escapeHtml(params.brandName)}!</p>` +
    `<p>Мы одобрили вашу заявку на <strong>API и White Label ICECREAMMUSIC</strong>. ${escapeHtml(chosenLine)}</p>` +
    `<table style="border-collapse:collapse;border:1px solid #e4e7ec;border-radius:12px;font-size:14px;">${rows}</table>` +
    `<p style="color:#475467;font-size:13px;">Если продление не оплачено, ${PARTNER_API_GRACE_DAYS} дня всё работает как обычно, потом приём новых релизов останавливается. Каталог, отчёты и статистика остаются у вас.</p>` +
    `<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#7b61ff;color:#fff;text-decoration:none;font-weight:600;">Перейти к оплате</a></p>`;
  return { subject, text, html };
}

export function buildPartnerApiRejectedEmail(params: { brandName: string; reason: string; url?: string }): { subject: string; text: string; html: string } {
  const url = params.url ?? `${siteUrl()}${API_PAGE}`;
  const subject = "Заявка на API: пока не можем подключить";
  const text = [`Здравствуйте, ${params.brandName}!`, "", "Пока не можем подключить вам API и White Label.", `Причина: ${params.reason}`, "", `Подать заявку ещё раз: ${url}`].join("\n");
  const html =
    `<p>Здравствуйте, ${escapeHtml(params.brandName)}!</p><p>Пока не можем подключить вам API и White Label.</p>` +
    `<p><strong>Причина:</strong> ${escapeHtml(params.reason)}</p><p><a href="${escapeHtml(url)}">Подать заявку ещё раз</a></p>`;
  return { subject, text, html };
}

type Partner = { partnerId: string; userId: string; brandName: string; email: string | null };

export async function notifyPartnerApiApplied(partner: Partner & { project: string; planId: PartnerApiPlanId | null }): Promise<void> {
  const plan = partnerApiPlan(partner.planId);
  await notifyAdminPartnerApi({
    kind: "applied",
    brandName: partner.brandName,
    email: partner.email ?? "—",
    project: partner.project,
    planTitle: plan ? `${plan.title}, ${plan.priceLabel}` : undefined
  }).catch(() => false);
}

export async function notifyPartnerApiDecision(partner: Partner & { decision: "approved" | "rejected"; reason: string | null; reviewedAt: string; planId: PartnerApiPlanId | null }): Promise<void> {
  const approved = partner.decision === "approved";
  await sendPartnerNotification({
    id: `${partner.partnerId}:${partner.decision}:${partner.reviewedAt}`,
    kind: "partner_api_access",
    userId: partner.userId,
    title: approved ? "Заявка на API одобрена" : "Заявка на API отклонена",
    message: approved
      ? "Можно оплатить выбранный тариф — после оплаты откроется ваша платформа."
      : `Причина: ${partner.reason ?? "—"}. Можно подать заявку ещё раз.`,
    href: API_PAGE
  });
  const letter = approved
    ? buildPartnerApiApprovedEmail({ brandName: partner.brandName, planId: partner.planId })
    : buildPartnerApiRejectedEmail({ brandName: partner.brandName, reason: partner.reason ?? "—" });
  await sendPreparedUserEmail({ to: partner.email, ...letter }).catch((error) => {
    console.error("[partner-api] decision email failed", { partnerId: partner.partnerId, error });
    return false;
  });
}

export async function notifyPartnerApiPaid(partner: Partner & { planId: PartnerApiPlanId; providerPaymentId: string }): Promise<void> {
  const plan = partnerApiPlan(partner.planId);
  if (!plan) return;
  await sendPartnerNotification({
    id: `${partner.partnerId}:paid:${partner.providerPaymentId}`,
    kind: "partner_api_access",
    userId: partner.userId,
    title: "Доступ к API оплачен",
    message: `Тариф «${plan.title}» активен.`,
    href: API_PAGE
  });
  await notifyAdminPartnerApi({ kind: "paid", brandName: partner.brandName, email: partner.email ?? "—", planTitle: plan.title, amountRub: plan.priceRub }).catch(() => false);
}
