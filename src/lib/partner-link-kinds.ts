/** The label's own links on its smart links; shared by the cabinet form (browser) and the server. */
export const PARTNER_LINK_KINDS = ["site", "telegram", "vk", "youtube", "tiktok"] as const;
export type PartnerLinkKind = (typeof PARTNER_LINK_KINDS)[number];
export const PARTNER_LINK_LABEL: Record<PartnerLinkKind, string> = {
  site: "Сайт",
  telegram: "Telegram",
  vk: "VK",
  youtube: "YouTube",
  tiktok: "TikTok"
};
export type PartnerLinks = Partial<Record<PartnerLinkKind, string>>;
