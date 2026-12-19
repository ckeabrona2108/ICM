/** Constants and helpers of guest partnership applications that the browser can use too (no database). */
export const CONTACT_KINDS = ["telegram", "vk", "email", "phone"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];
export const CONTACT_LABELS: Record<ContactKind, string> = { telegram: "Telegram", vk: "ВКонтакте", email: "Email", phone: "Телефон" };

export const APPLICATION_STATUSES = ["new", "contacted", "accepted", "declined", "spam"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  new: "Новая",
  contacted: "Связались",
  accepted: "Приняли",
  declined: "Отказали",
  spam: "Спам"
};


/** Normalises the contact to something the team can click or copy; null when it does not look real. */
export function normalizeContact(kind: ContactKind, raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (kind === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(value) && value.length <= 200 ? value.toLowerCase() : null;
  if (kind === "phone") {
    const digits = value.replace(/[^\d+]/gu, "");
    const count = digits.replace(/\D/gu, "").length;
    return count >= 10 && count <= 15 ? digits : null;
  }
  if (kind === "telegram") {
    const handle = value.replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//iu, "").replace(/^@/u, "").split(/[/?#]/u)[0];
    return /^[A-Za-z0-9_]{4,32}$/u.test(handle) ? `@${handle}` : null;
  }
  const page = value.replace(/^https?:\/\/(m\.)?(www\.)?vk\.(com|ru)\//iu, "").replace(/^@/u, "").split(/[/?#]/u)[0];
  return /^[A-Za-z0-9_.]{2,64}$/u.test(page) ? `vk.com/${page}` : null;
}

export function contactHref(kind: ContactKind, value: string): string {
  if (kind === "email") return `mailto:${value}`;
  if (kind === "phone") return `tel:${value}`;
  if (kind === "telegram") return `https://t.me/${value.replace(/^@/u, "")}`;
  return `https://${value}`;
}


export interface PartnerApplication {
  id: string;
  key: string;
  createdAt: string;
  brand: string;
  specialty: string;
  link: string | null;
  description: string;
  contactKind: ContactKind;
  contact: string;
  status: ApplicationStatus;
  note: string | null;
  updatedAt: string | null;
}
