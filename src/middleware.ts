import { NextResponse, type NextRequest } from "next/server";

import {
  isSharedSessionCookieEnabled,
  planSessionCookieMove,
  SHARED_SESSION_COOKIE_OPTIONS,
  type SessionCookieMove
} from "@/lib/shared-session-cookie";

const BARE_HOST = "icecreammusic.net";
const CANONICAL_HOST = "www.icecreammusic.net";

/**
 * Pages opened on the bare domain move to www, where VK linking and payments run (the session
 * cookie itself covers the whole domain on production). The home page stays reachable on the bare domain because
 * lava.top checks the domain there and does not follow redirects. API routes are never redirected:
 * webhooks may be configured on either host and a redirect would drop their POST bodies.
 */
/** "pupkin.icecreammusic.net" → "pupkin": a partner's cabinet. Same rules as readPartnerSlugFromHost. */
const PARTNER_RESERVED = new Set([
  "www", "api", "admin", "app", "mail", "smtp", "static", "cdn", "s3", "minio", "db", "assets", "media", "img", "dev",
  "staging", "test", "beta", "help", "support", "status", "blog", "docs", "pay", "auth", "login", "icm", "icecream",
  "icecreammusic", "partner", "partners"
]);
/** A local server answers northline.localhost the same way, so partner addresses can be tried locally. */
const LOCAL_SUFFIX = ".localhost";
function isLocalPartnerHost(host: string | undefined): boolean {
  return process.env.NODE_ENV !== "production" && Boolean(host?.endsWith(LOCAL_SUFFIX));
}
/** A partner's own domain we connected: PARTNER_CUSTOM_DOMAINS="music.label.ru=slug,…". */
function customDomainSlug(host: string | undefined): string | null {
  const raw = process.env.PARTNER_CUSTOM_DOMAINS;
  if (!raw || !host) return null;
  for (const pair of raw.split(",")) {
    const [domain, slug] = pair.split("=").map((part) => part?.trim().toLowerCase());
    if (domain && slug && domain === host && /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/u.test(slug)) return slug;
  }
  return null;
}
/**
 * Domains partners connected themselves live in the database: the middleware asks our own server
 * for the list (once a minute) when a request comes to a host that is not ours.
 */
let connectedDomains: { at: number; map: Record<string, string> } = { at: 0, map: {} };
let connectedLoading: Promise<void> | null = null;

function isOurOwnHost(host: string): boolean {
  return host === BARE_HOST || host.endsWith(`.${BARE_HOST}`) || host === "localhost" || host.endsWith(".localhost") ||
    /^\d{1,3}(\.\d{1,3}){3}$/u.test(host) || host.startsWith("[") || !host.includes(".");
}

async function loadConnectedDomains(): Promise<void> {
  if (Date.now() - connectedDomains.at < 60_000) return;
  connectedLoading ??= (async () => {
    try {
      const base = process.env.INTERNAL_APP_URL?.trim() || `http://127.0.0.1:${process.env.PORT || 3000}`;
      const response = await fetch(`${base}/api/public/partner-domains`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
      const json = (await response.json().catch(() => null)) as { domains?: Record<string, string> } | null;
      connectedDomains = { at: Date.now(), map: response.ok && json?.domains ? json.domains : connectedDomains.map };
    } catch {
      connectedDomains = { ...connectedDomains, at: Date.now() - 50_000 };
    } finally {
      connectedLoading = null;
    }
  })();
  await connectedLoading;
}

function partnerSlug(host: string | undefined): string | null {
  const custom = customDomainSlug(host) ?? (host ? connectedDomains.map[host] ?? null : null);
  if (custom) return custom;
  const suffix = isLocalPartnerHost(host) ? LOCAL_SUFFIX : `.${BARE_HOST}`;
  if (!host || !host.endsWith(suffix)) return null;
  const label = host.slice(0, -suffix.length);
  if (!label || label.includes(".") || PARTNER_RESERVED.has(label)) return null;
  return /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/u.test(label) ? label : null;
}

/** What a partner subdomain serves: the cabinet and its sign-in. Everything else is the main site, on www. */
const PARTNER_PATHS = ["/dashboard", "/login", "/register", "/forgot-password", "/reset-password", "/developers"];

/** The dashboard layout reads the path from here to send a partner to the same page on their own address. */
function withPathHeader(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set("x-icm-pathname", `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.next({ request: { headers } });
}

/**
 * Moves an old host-only session cookie to the shared domain-wide one: the response stores the new
 * cookie and drops the old one, and this request already carries the new name, so nobody is signed
 * out by the switch.
 */
function moveSessionCookie(request: NextRequest, response: NextResponse, moves: SessionCookieMove): NextResponse {
  if (moves.length === 0) return response;
  const isPassThrough = response.headers.get("x-middleware-next") === "1";
  let result = response;
  if (isPassThrough) {
    const headers = new Headers(request.headers);
    const pathHeader = response.headers.get("x-middleware-request-x-icm-pathname");
    if (pathHeader) headers.set("x-icm-pathname", pathHeader);
    const kept = request.cookies.getAll().filter((cookie) => !moves.some((move) => move.from === cookie.name));
    const cookieHeader = [...kept, ...moves.map((move) => ({ name: move.to, value: move.value }))]
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join("; ");
    headers.set("cookie", cookieHeader);
    result = NextResponse.next({ request: { headers } });
  }
  for (const move of moves) {
    result.cookies.set({ ...SHARED_SESSION_COOKIE_OPTIONS, name: move.to, value: move.value, maxAge: 30 * 24 * 60 * 60 });
    result.cookies.set({ name: move.from, value: "", path: "/", secure: true, maxAge: 0, expires: new Date(0) });
  }
  return result;
}

export async function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase();
  if (host && !isOurOwnHost(host) && !request.nextUrl.pathname.startsWith("/api/public/partner-domains")) await loadConnectedDomains();
  const response = route(request);
  if (!isSharedSessionCookieEnabled()) return response;
  return moveSessionCookie(request, response, planSessionCookieMove(request.cookies.getAll()));
}

function route(request: NextRequest): NextResponse {
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase();
  const { pathname, search } = request.nextUrl;

  // A partner subdomain is the partner's site: the showcase on the opening page and its services,
  // the cabinet with the partner's sign-in page; public pages of the main site move to www.
  const slug = partnerSlug(host);
  if (slug) {
    if (pathname.startsWith("/api/")) return NextResponse.next();
    if (pathname === "/") {
      // Without a published showcase the page sends visitors on to the cabinet, as before.
      if (process.env.PARTNERS_V2_ENABLED === "true") return NextResponse.rewrite(new URL(`/site/${slug}${search}`, request.url));
      return NextResponse.redirect(new URL("/dashboard", request.url), 307);
    }
    const service = /^\/services\/([a-z0-9-]{1,64})\/?$/u.exec(pathname);
    if (service && process.env.PARTNERS_V2_ENABLED === "true") {
      return NextResponse.rewrite(new URL(`/site/${slug}/services/${service[1]}${search}`, request.url));
    }
    if (pathname === "/partner/preview") return NextResponse.redirect(new URL(`/dashboard/partner/showcase/preview${search}`, request.url), 307);
    // The partner's studio booking page lives at /studio on the subdomain.
    if (pathname === "/studio" || pathname === "/studio/") {
      return NextResponse.rewrite(new URL(`/studio/${slug}`, request.url));
    }
    // Short smart links of the label's releases: /7K2D9Q (6 characters, no 0/O/1/I, so never a page name).
    if (/^\/[2-9A-HJ-NP-Za-hj-np-z]{6}\/?$/u.test(pathname)) {
      return NextResponse.rewrite(new URL(`/s/${slug}/${pathname.slice(1, 7).toUpperCase()}${search}`, request.url));
    }
    // The summary a label shares with its artist.
    if (/^\/artist\/[a-z0-9]{16,40}\/?$/u.test(pathname)) {
      return NextResponse.rewrite(new URL(`/a/${slug}/${pathname.split("/")[2]}`, request.url));
    }
    // Platform buttons on those pages count the click and go to the store without a hop through www.
    if (/^\/l\/[^/]+\/go\/[^/]+\/?$/u.test(pathname)) return NextResponse.next();
    if (PARTNER_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
      return withPathHeader(request);
    }
    // Locally the dev server turns any loopback redirect into a path on this host: show the page here instead.
    if (isLocalPartnerHost(host)) return NextResponse.next();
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
