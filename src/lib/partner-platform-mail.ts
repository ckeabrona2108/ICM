import nodemailer from "nodemailer";

import { getActivePartnerById, partnerHostFor, type PartnerAccount } from "@/lib/partner-account";
import {
  getPartnerPlatformMember,
  readPartnerPlatformSettings,
  unsealPartnerSecret,
  type PartnerPlatformSettings
} from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";
import { getSmtpBzTransporter, getSmtpFromAddress } from "@/lib/smtp-bz";

/**
 * Every letter to a user goes through here. Letters to an artist of a partner platform come from
 * the label: its name as the sender, its address for replies, its links and name in the text —
 * and from its own mail server when the label connected one. Nobody else notices anything.
 */
export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
  /** Send as this label even when the recipient is not its artist (a participant from outside). */
  brandPartnerId?: string;
}

async function brandingForPartner(partnerId: string): Promise<Branding | null> {
  const partner = await getActivePartnerById(prisma, partnerId).catch(() => null);
  return partner ? { partner, settings: await readPartnerPlatformSettings(prisma, partner.id) } : null;
}

type Branding = { partner: PartnerAccount; settings: PartnerPlatformSettings };

const brandCache = new Map<string, { at: number; value: Branding | null }>();

async function brandingFor(email: string): Promise<Branding | null> {
  const key = email.trim().toLowerCase();
  const cached = brandCache.get(key);
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  let value: Branding | null = null;
  try {
    const user = await prisma.user.findFirst({ where: { email: { equals: key, mode: "insensitive" } }, select: { id: true } });
    const member = user ? await getPartnerPlatformMember(prisma, user.id) : null;
    const partner = member ? await getActivePartnerById(prisma, member.partnerId) : null;
    value = partner ? { partner, settings: await readPartnerPlatformSettings(prisma, partner.id) } : null;
  } catch (error) {
    console.error("[partner-platform-mail] branding lookup failed", error);
  }
  brandCache.set(key, { at: Date.now(), value });
  return value;
}

/** The label's own address: its connected domain, else its subdomain. */
export function labelBaseUrl(branding: Branding): string {
  const domain = branding.settings.domain;
  return `https://${domain?.status === "active" ? domain.host : partnerHostFor(branding.partner.slug)}`;
}

/** The label's address by its id (for letters that link back to the cabinet). */
export async function labelBaseUrlFor(partnerId: string): Promise<string | null> {
  const branding = await brandingForPartner(partnerId);
  return branding ? labelBaseUrl(branding) : null;
}

/** Our name and links in a letter become the label's. */
export function rebrandMailText(value: string, brandName: string, baseUrl: string): string {
  return value
    .replace(/https?:\/\/(?:www\.)?icecreammusic\.(?:net|ru)/giu, baseUrl)
    .replace(/ICE\s?CREAM\s?MUSIC|ICECREAMMUSIC|Ice Cream Music|IceCreamMusic/gu, brandName);
}

const quoteName = (name: string) => `"${name.replace(/["\\\r\n]/gu, "").slice(0, 80)}"`;

/** Sends one letter; true when a mail server took it. */
export async function deliverMail(input: OutgoingMail): Promise<boolean> {
  const { brandPartnerId, ...mail } = input;
  const branding = brandPartnerId ? await brandingForPartner(brandPartnerId) : await brandingFor(mail.to);
  if (!branding) {
    const transporter = getSmtpBzTransporter();
    const from = getSmtpFromAddress();
    if (!transporter || !from) return false;
    await transporter.sendMail({ from, ...mail });
    return true;
  }
  const { partner, settings } = branding;
  const base = labelBaseUrl(branding);
  const letter = {
    to: mail.to,
    subject: rebrandMailText(mail.subject, partner.brandName, base),
    text: rebrandMailText(mail.text, partner.brandName, base),
    html: rebrandMailText(mail.html, partner.brandName, base),
    ...(mail.attachments ? { attachments: mail.attachments } : {}),
    ...(settings.mail.replyTo ? { replyTo: settings.mail.replyTo } : {})
  };
  const smtp = settings.mail.smtp;
  if (smtp) {
    try {
      const own = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: { user: smtp.user, pass: unsealPartnerSecret(partner.id, smtp.passSealed) }
      });
      await own.sendMail({ from: `${quoteName(partner.brandName)} <${smtp.fromEmail}>`, ...letter });
      return true;
    } catch (error) {
      // A broken label mail server must not cost the artist his letter: ours sends it instead.
      console.error("[partner-platform-mail] label smtp failed, sending from ours", { partnerId: partner.id, error });
    }
  }
  const transporter = getSmtpBzTransporter();
  const ourFrom = getSmtpFromAddress();
  if (!transporter || !ourFrom) return false;
  const address = /<([^>]+)>/u.exec(ourFrom)?.[1] ?? ourFrom;
  await transporter.sendMail({ from: `${quoteName(partner.brandName)} <${address}>`, ...letter });
  return true;
}

/** «Отправить тестовое письмо» from the label's settings: straight through its own server. */
export async function sendLabelTestMail(params: { partnerId: string; brandName: string; to: string }): Promise<void> {
  const settings = await readPartnerPlatformSettings(prisma, params.partnerId);
  const smtp = settings.mail.smtp;
  const subject = `Проверка почты — ${params.brandName}`;
  const text = `Так будут выглядеть письма вашим артистам: от «${params.brandName}», ответы приходят на ${settings.mail.replyTo ?? "адрес отправителя"}.`;
  const html = `<p>${text}</p>`;
  if (!smtp) {
    const transporter = getSmtpBzTransporter();
    const ourFrom = getSmtpFromAddress();
    if (!transporter || !ourFrom) throw new Error("mail is not configured");
    const address = /<([^>]+)>/u.exec(ourFrom)?.[1] ?? ourFrom;
    await transporter.sendMail({ from: `${quoteName(params.brandName)} <${address}>`, to: params.to, subject, text, html, ...(settings.mail.replyTo ? { replyTo: settings.mail.replyTo } : {}) });
    return;
  }
  const own = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: unsealPartnerSecret(params.partnerId, smtp.passSealed) },
    connectionTimeout: 15_000
  });
  await own.sendMail({ from: `${quoteName(params.brandName)} <${smtp.fromEmail}>`, to: params.to, subject, text, html, ...(settings.mail.replyTo ? { replyTo: settings.mail.replyTo } : {}) });
}
