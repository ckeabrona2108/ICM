import { NextResponse, type NextRequest } from "next/server";

const BARE_HOST = "icecreammusic.net";
const CANONICAL_HOST = "www.icecreammusic.net";

/**
 * Sign-in cookies live on one host, so pages opened on the bare domain move to www, where the
 * session, VK linking and payments run. The home page stays reachable on the bare domain because
 * lava.top checks the domain there and does not follow redirects. API routes are never redirected:
 * webhooks may be configured on either host and a redirect would drop their POST bodies.
 */
/** "pupkin.icecreammusic.net" → "pupkin": a partner's landing. Same rules as readPartnerSlugFromHost. */
const PARTNER_RESERVED = new Set(["www", "api", "admin", "app", "mail", "static", "cdn", "s3", "assets", "media", "dev", "staging", "test"]);
function partnerSlug(host: string | undefined): string | null {
  const suffix = `.${BARE_HOST}`;
  if (!host || !host.endsWith(suffix)) return null;
  const label = host.slice(0, -suffix.length);
  if (!label || label.includes(".") || PARTNER_RESERVED.has(label)) return null;
  return /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/u.test(label) ? label : null;
}

export function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase();

  // A partner subdomain shows the partner's landing; the cabinet itself (sign-in, uploads) lives on www,
  // where the session cookie is.
  const slug = partnerSlug(host);
  if (slug) {
    const { pathname, search } = request.nextUrl;
    if (pathname.startsWith("/api/")) return NextResponse.next();
    if (pathname === "/") {
      const url = request.nextUrl.clone();
      url.pathname = `/partner-site/${slug}`;
      return NextResponse.rewrite(url);
    }
    return NextResponse.redirect(`https://${CANONICAL_HOST}${pathname}${search}`, 307);
  }

  if (host !== BARE_HOST) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  if (pathname === "/" || pathname.startsWith("/api/")) return NextResponse.next();
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();

  return NextResponse.redirect(`https://${CANONICAL_HOST}${pathname}${search}`, 308);
}

export const config = {
  // Skip Next.js assets and files with an extension (images, robots.txt, sitemap.xml, etc.).
  matcher: ["/((?!_next/|.*\\.[a-zA-Z0-9]+$).*)"]
};
