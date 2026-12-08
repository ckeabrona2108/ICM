import { NextResponse, type NextRequest } from "next/server";

const BARE_HOST = "icecreammusic.net";
const CANONICAL_HOST = "www.icecreammusic.net";

/**
 * Sign-in cookies live on one host, so pages opened on the bare domain move to www, where the
 * session, VK linking and payments run. The home page stays reachable on the bare domain because
 * lava.top checks the domain there and does not follow redirects. API routes are never redirected:
 * webhooks may be configured on either host and a redirect would drop their POST bodies.
 */
/** "pupkin.icecreammusic.net" → "pupkin": a partner's cabinet. Same rules as readPartnerSlugFromHost. */
const PARTNER_RESERVED = new Set([
  "www", "api", "admin", "app", "mail", "smtp", "static", "cdn", "s3", "minio", "db", "assets", "media", "img", "dev",
  "staging", "test", "beta", "help", "support", "status", "blog", "docs", "pay", "auth", "login", "icm", "icecream",
  "icecreammusic", "partner", "partners"
]);
function partnerSlug(host: string | undefined): string | null {
  const suffix = `.${BARE_HOST}`;
  if (!host || !host.endsWith(suffix)) return null;
  const label = host.slice(0, -suffix.length);
  if (!label || label.includes(".") || PARTNER_RESERVED.has(label)) return null;
  return /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/u.test(label) ? label : null;
}

/** What a partner subdomain serves: the cabinet and its sign-in. Everything else is the main site, on www. */
const PARTNER_PATHS = ["/dashboard", "/login", "/forgot-password", "/reset-password"];

/** The dashboard layout reads the path from here to send a partner to the same page on their own address. */
function withPathHeader(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set("x-icm-pathname", `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.next({ request: { headers } });
}

export function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase();
  const { pathname, search } = request.nextUrl;

  // A partner subdomain is the partner's cabinet: its own sign-in (session cookies are per host),
  // the opening page is the dashboard, and public pages of the main site move to www.
  const slug = partnerSlug(host);
  if (slug) {
    if (pathname.startsWith("/api/")) return NextResponse.next();
    if (pathname === "/") return NextResponse.redirect(new URL("/dashboard", request.url), 307);
    if (PARTNER_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
      return withPathHeader(request);
    }
    return NextResponse.redirect(`https://${CANONICAL_HOST}${pathname}${search}`, 307);
  }

  if (host !== BARE_HOST) {
    return pathname === "/dashboard" || pathname.startsWith("/dashboard/") ? withPathHeader(request) : NextResponse.next();
  }

  if (pathname === "/" || pathname.startsWith("/api/")) return NextResponse.next();
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();

  return NextResponse.redirect(`https://${CANONICAL_HOST}${pathname}${search}`, 308);
}

export const config = {
  // Skip Next.js assets and files with an extension (images, robots.txt, sitemap.xml, etc.).
  matcher: ["/((?!_next/|.*\\.[a-zA-Z0-9]+$).*)"]
};
