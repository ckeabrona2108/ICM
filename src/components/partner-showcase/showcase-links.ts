import { absoluteSiteUrl } from "@/lib/site-metadata";
import { parseShowcasePhotoPath } from "@/lib/partner-showcase-photo";

export function showcaseMediaUrl(value: string): string | undefined {
  if (parseShowcasePhotoPath(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function showcaseShareLinks(path: string) {
  const publicUrl = absoluteSiteUrl(path);
  const target = encodeURIComponent(publicUrl);
  return {
    publicUrl,
    links: [
      { label: "Telegram", shortLabel: "TG", href: `https://t.me/share/url?url=${target}` },
      { label: "ВКонтакте", shortLabel: "VK", href: `https://vk.com/share.php?url=${target}` },
      { label: "WhatsApp", shortLabel: "WA", href: `https://wa.me/?text=${target}` }
    ]
  };
}

export function showcaseContact(value: string): { label: string; href: string | null } {
  const webUrl = showcaseMediaUrl(value);
  if (webUrl?.startsWith("https:")) {
    const url = new URL(webUrl);
    const hostNames: Record<string, string> = {
      "t.me": "Telegram",
      "vk.com": "ВКонтакте",
      "wa.me": "WhatsApp"
    };
    return { label: hostNames[url.hostname] ?? url.hostname, href: webUrl };
  }
  const email = value.replace(/^mailto:/iu, "");
  if (/^[^\s@?:]+@[^\s@?:]+\.[^\s@?:]+$/u.test(email)) {
    const [local, domain] = email.split("@");
    return { label: email, href: `mailto:${encodeURIComponent(local)}@${domain}` };
  }
  const phone = value.replace(/^tel:/iu, "");
  const digits = phone.replace(/\D/gu, "");
  if (/^\+?[\d\s().-]+$/u.test(phone) && digits.length >= 7 && digits.length <= 15) {
    const prefix = phone.startsWith("+") ? "+" : "";
    return { label: phone, href: `tel:${prefix}${digits}` };
  }
  return { label: value, href: null };
}
