import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { prisma } from "@/lib/prisma";
import { getSmartLinkPlatformLabel } from "@/lib/smart-link-platforms";
import { toAbsoluteAppUrl } from "@/lib/vk-messages";

/** "Релиз появился на площадках" with the public smart link, in the cabinet, VK and Telegram. */
export async function sendReleaseLinksNotice(params: {
  userId: string;
  releaseId: string;
  title: string;
  platforms: string[];
}): Promise<void> {
  const codes = Array.from(new Set(params.platforms)).sort();
  if (codes.length === 0) return;
  const labels = codes.map(getSmartLinkPlatformLabel).join(", ");
  const promo = await prisma.promo_links.findFirst({ where: { releaseId: params.releaseId }, select: { shortName: true } });
  await deliverUserNotificationSafely(prisma, {
    id: `release-links-found:${params.releaseId}:${codes.join(",")}`,
    userId: params.userId,
    kind: "release_links_found",
    title: "Релиз появился на площадках",
    // The public smart link itself, ready to share, in every channel (not only a cabinet link).
    message: promo
      ? `«${params.title}» теперь есть в: ${labels}. Смарт-ссылка со всеми площадками — делитесь ей: ${toAbsoluteAppUrl(`/l/${promo.shortName}`)}`
      : `«${params.title}» теперь есть в: ${labels}. Ссылки добавлены в смарт-ссылку.`,
    href: `/dashboard/releases/${params.releaseId}/smart-link`,
    // VK and Telegram put the link under the text themselves, so their text does not repeat it.
    vkMessage: promo ? `«${params.title}» теперь есть в: ${labels}. Смарт-ссылка со всеми площадками — делитесь ей:` : undefined,
    vkHref: promo ? `/l/${promo.shortName}` : undefined,
    sendEmail: false
  });
}
