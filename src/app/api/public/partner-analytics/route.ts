import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import { partnerAnalyticsEnabled, partnerVisitorDigest, recordPartnerView } from "@/lib/partner-analytics";
import {
  createPartnerAttributionToken, parsePartnerAttributionToken, PARTNER_ATTRIBUTION_COOKIE, PARTNER_ATTRIBUTION_MAX_AGE_SECONDS
} from "@/lib/partner-attribution";
import { ShowcaseError } from "@/lib/partner-showcase";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";
import { COOKIE_ROOT_DOMAIN } from "@/lib/shared-session-cookie";
import { isSmartLinkBotUserAgent } from "@/lib/smart-link-service";

const slug = z.string().regex(/^[a-z0-9-]{3,50}$/u);
const payload = z.object({ partnerSlug: slug, serviceSlug: slug.optional(), referrer: z.string().max(2048).default("") });

export async function POST(request: NextRequest) {
  if (!partnerAnalyticsEnabled()) return new Response(null, { status: 404 });
  const result = () => new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (request.headers.get("sec-fetch-site") === "cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null, { status: 400 });
  }
  const visitorDigest = partnerVisitorDigest(request);
  if (!visitorDigest || isSmartLinkBotUserAgent(request.headers.get("user-agent"))) return result();
  const rate = enforceRateLimit({ key: `partner-analytics:${getRequestIp(request)}`, limit: 90, windowMs: 60_000 });
  if (rate) return rate;
  const parsed = payload.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  try {
    const session = await getServerSession(authOptions);
    const target = await recordPartnerView({ ...parsed.data, visitorDigest, userId: session?.user.id });
    const response = result();
    if (target && !session && !parsePartnerAttributionToken(request.cookies.get(PARTNER_ATTRIBUTION_COOKIE)?.value)) {
      const token = createPartnerAttributionToken({ partnerId: target.partnerId, visitorDigest });
      if (token) response.cookies.set(PARTNER_ATTRIBUTION_COOKIE, token, {
        httpOnly: true, secure: request.nextUrl.protocol === "https:",
        sameSite: "lax", path: "/", maxAge: PARTNER_ATTRIBUTION_MAX_AGE_SECONDS,
        // The showcase opens on the partner's subdomain and sign-up happens on www: share the cookie.
        ...(isSharedCookieHost(request.nextUrl.hostname) ? { domain: `.${COOKIE_ROOT_DOMAIN}` } : {})
      });
    }
    return response;
  } catch (error) {
    if (error instanceof ShowcaseError && error.status === 404) return new Response(null, { status: 404 });
    console.error("[partner/analytics] view recording failed", error instanceof Error ? error.name : "UnknownError");
    return new Response(null, { status: 503 });
  }
}

function isSharedCookieHost(hostname: string) {
  const host = hostname.toLowerCase();
  return host === COOKIE_ROOT_DOMAIN || host.endsWith(`.${COOKIE_ROOT_DOMAIN}`);
}
