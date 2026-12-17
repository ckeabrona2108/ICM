import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";

import { prisma } from "@/lib/prisma";

export const PARTNER_ATTRIBUTION_COOKIE = "icm_partner_attribution";
export const PARTNER_ATTRIBUTION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const MAX_AGE_MS = PARTNER_ATTRIBUTION_MAX_AGE_SECONDS * 1000;
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/iu;
const VISITOR_DIGEST = /^[a-f\d]{64}$/iu;
const TOKEN = /^v1\.([a-f\d-]{36})\.([a-f\d]{64})\.(\d{13})\.([a-z\d_-]{43})$/iu;

type Attribution = {
  partnerId: string;
  visitorDigest: string;
  expiresAt: Date;
};

function sign(body: string) {
  const secret = process.env.PARTNER_ANALYTICS_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  return secret ? createHmac("sha256", secret).update(`partner-attribution:${body}`).digest("base64url") : null;
}

export function createPartnerAttributionToken({
  partnerId, visitorDigest, now = new Date()
}: Pick<Attribution, "partnerId" | "visitorDigest"> & { now?: Date }): string | null {
  if (!UUID.test(partnerId) || !VISITOR_DIGEST.test(visitorDigest) || !Number.isFinite(now.getTime())) return null;
  const body = `v1.${partnerId.toLowerCase()}.${visitorDigest.toLowerCase()}.${now.getTime() + MAX_AGE_MS}`;
  const mac = sign(body);
  return mac ? `${body}.${mac}` : null;
}

export function parsePartnerAttributionToken(token: string | null | undefined, now = new Date()): Attribution | null {
  const match = token?.match(TOKEN);
  if (!match) return null;
  const [, partnerId, visitorDigest, timestamp, mac] = match;
  const expiresAt = new Date(Number(timestamp));
  if (!UUID.test(partnerId) || !(expiresAt > now)) return null;
  const expected = sign(`v1.${partnerId}.${visitorDigest}.${timestamp}`);
  if (!expected || !timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null;
  return { partnerId, visitorDigest, expiresAt };
}

export async function bindPartnerAttributionAfterSignUp(userId: string): Promise<void> {
  if (process.env.PARTNERS_V2_ENABLED !== "true" || process.env.PARTNER_ANALYTICS_ENABLED !== "true") return;
  try {
    const requestHeaders = headers();
    if (requestHeaders.get("dnt") === "1" || requestHeaders.get("sec-gpc") === "1") return;
    const now = new Date();
    const touch = parsePartnerAttributionToken(cookies().get(PARTNER_ATTRIBUTION_COOKIE)?.value, now);
    if (!touch) return;

    await prisma.$transaction(async (db) => {
      const [partner] = await db.$queryRaw<{ id: string }[]>`
        SELECT id FROM icecream.partner_accounts
        WHERE id = ${touch.partnerId}::uuid AND status = 'active' AND user_id <> ${userId}::uuid
        FOR SHARE
      `;
      if (!partner) return;

      const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
      if (!user) return;
      const request = await db.partner_requests.findFirst({
        where: {
          partner_id: touch.partnerId,
          visitor_digest: touch.visitorDigest,
          client_email: { equals: user.email, mode: "insensitive" },
          AND: [
            { OR: [{ client_user_id: userId }, { client_user_id: null }] },
            { confirmed_at: { gte: new Date(touch.expiresAt.getTime() - MAX_AGE_MS), lte: now } }
          ]
        },
        orderBy: [{ confirmed_at: "asc" }, { id: "asc" }],
        select: { id: true }
      });

      const attribution = { user_id: userId, partner_id: touch.partnerId };
      if (request) {
        const linked = await db.partner_showcase_attributions.createMany({
          data: { ...attribution, request_id: request.id },
          skipDuplicates: true
        });
        if (linked.count) return;
      }
      await db.partner_showcase_attributions.createMany({ data: attribution, skipDuplicates: true });
    });
  } catch {
    console.error("[partners/attribution] could not record registration");
  }
}
