import { sendPartnerNotification } from "@/lib/partner-notifications";
import { readPartnerApiContact } from "@/lib/partner-api-subscription";
import { prisma } from "@/lib/prisma";

/**
 * Notices of the partner platform: the partner hears about releases to check, the artist about
 * the partner's decision. Never throw: a failed notice must not undo the action.
 */
export async function notifyPartnerPlatformReviewSafe(params: { partnerId: string; releaseId: string; title: string; paid?: boolean }): Promise<void> {
  try {
    const contact = await readPartnerApiContact(prisma, params.partnerId);
    if (!contact) return;
    await sendPartnerNotification({
      id: `${params.releaseId}:review:${Date.now()}`,
      kind: "partner_platform_release",
      userId: contact.userId,
      title: params.paid ? "Артист оплатил релиз" : "Новый релиз на проверку",
      message: `«${params.title}» ждёт вашей проверки.`,
      href: "/dashboard/partner/platform"
    });
  } catch (error) {
    console.error("[partner-platform] review notice failed", { releaseId: params.releaseId, error });
  }
}

/** Without a cashier: the artist says he paid by the label's requisites. */
export async function notifyPartnerPlatformManualClaimSafe(params: { partnerId: string; releaseId: string; title: string }): Promise<void> {
  try {
    const contact = await readPartnerApiContact(prisma, params.partnerId);
    if (!contact) return;
    await sendPartnerNotification({
      id: `${params.releaseId}:manual-claim:${Date.now()}`,
      kind: "partner_platform_release",
      userId: contact.userId,
      title: "Артист отметил оплату",
      message: `«${params.title}»: проверьте поступление и нажмите «Оплата получена».`,
      href: "/dashboard/partner/platform"
    });
  } catch (error) {
    console.error("[partner-platform] manual claim notice failed", { releaseId: params.releaseId, error });
  }
}

export async function notifyPlatformArtistSafe(params: { userId: string; releaseId: string; title: string; event: "returned" | "sent" | "paid"; reason?: string }): Promise<void> {
  const title = { sent: "Лейбл принял релиз", returned: "Лейбл вернул релиз на правки", paid: "Лейбл получил оплату" }[params.event];
  const message = {
    sent: `«${params.title}» проверен и готовится к выходу на площадках.`,
    returned: `«${params.title}»: ${params.reason ?? ""}`,
    paid: `«${params.title}»: оплата получена, релиз на проверке у лейбла.`
  }[params.event];
  try {
    await sendPartnerNotification({
      id: `${params.releaseId}:${params.event}:${Date.now()}`,
      kind: "partner_platform_release",
      userId: params.userId,
      title,
      message,
      href: "/dashboard/label"
    });
  } catch (error) {
    console.error("[partner-platform] artist notice failed", { releaseId: params.releaseId, error });
  }
}

/** A new artist signed up on the partner's address: a welcome from the label and a notice to the partner. */
export async function notifyPlatformSignupSafe(params: {
  partner: { id: string; userId: string; brandName: string };
  artistUserId: string;
  artistName: string;
}): Promise<void> {
  try {
    await sendPartnerNotification({
      id: `${params.artistUserId}:welcome`,
      kind: "partner_platform_release",
      userId: params.artistUserId,
      title: `Добро пожаловать в ${params.partner.brandName}`,
      message: "Подпишите договор с лейблом на главной странице — и можно загружать релизы.",
      href: "/dashboard/label"
    });
    await sendPartnerNotification({
      id: `${params.artistUserId}:joined`,
      kind: "partner_platform_release",
      userId: params.partner.userId,
      title: "Новый артист на вашей платформе",
      message: `${params.artistName} зарегистрировался.`,
      href: "/dashboard/partner/platform"
    });
  } catch (error) {
    console.error("[partner-platform] signup notice failed", { partnerId: params.partner.id, error });
  }
}

/** Our moderation's decision on a release the label sent, told to the label's artist in simple words. */
export async function notifyPlatformArtistDecisionSafe(params: {
  userId: string;
  releaseId: string;
  title: string;
  decision: "approved" | "changes_required" | "rejected";
}): Promise<void> {
  const text = {
    approved: { title: "Релиз принят", message: `«${params.title}» принят и уходит на площадки.` },
    changes_required: { title: "Модерация попросила правки", message: `«${params.title}»: лейбл исправит замечания и отправит снова.` },
    rejected: { title: "Релиз отклонён модерацией", message: `«${params.title}» не прошёл модерацию. Подробности — у лейбла.` }
  }[params.decision];
  try {
    await sendPartnerNotification({
      id: `${params.releaseId}:${params.decision}:${Date.now()}`,
      kind: "partner_platform_release",
      userId: params.userId,
      title: text.title,
      message: text.message,
      href: "/dashboard/label"
    });
  } catch (error) {
    console.error("[partner-platform] artist decision notice failed", { releaseId: params.releaseId, error });
  }
}
