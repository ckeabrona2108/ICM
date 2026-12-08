/**
 * One sign-in for www, the bare domain and every partner subdomain.
 *
 * NextAuth's default session cookie is host-only, so a partner signed in on www had to sign in
 * again on <slug>.icecreammusic.net. On production the session cookie is set for the whole domain
 * under a new name; the old host-only cookie is moved over once by the middleware, so nobody is
 * signed out by the switch. Other hosts (localhost, previews) keep NextAuth's defaults.
 *
 * Edge-safe: the middleware imports this file.
 */
export const COOKIE_ROOT_DOMAIN = "icecreammusic.net";
export const SHARED_SESSION_COOKIE = "__Secure-icm.session-token";
export const LEGACY_SESSION_COOKIE = "__Secure-next-auth.session-token";

/** True when NEXTAUTH_URL is https on icecreammusic.net (production). */
export function isSharedSessionCookieEnabled(nextAuthUrl: string | undefined = process.env.NEXTAUTH_URL): boolean {
  try {
    const url = new URL(String(nextAuthUrl ?? ""));
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (host === COOKIE_ROOT_DOMAIN || host.endsWith(`.${COOKIE_ROOT_DOMAIN}`));
  } catch {
    return false;
  }
}

export const SHARED_SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: true,
  domain: `.${COOKIE_ROOT_DOMAIN}`
};

/** NextAuth splits a large token into "<name>.0", "<name>.1", …; the plain name is the unsplit one. */
function legacySuffix(name: string): string | null {
  if (name === LEGACY_SESSION_COOKIE) return "";
  if (!name.startsWith(`${LEGACY_SESSION_COOKIE}.`)) return null;
  const rest = name.slice(LEGACY_SESSION_COOKIE.length);
  return /^\.\d+$/u.test(rest) ? rest : null;
}

export type SessionCookieMove = Array<{ from: string; to: string; value: string }>;

/**
 * The cookies to move from the old host-only session to the shared one: none when the shared
 * session is already there (it wins) or there is no old session.
 */
export function planSessionCookieMove(cookies: Array<{ name: string; value: string }>): SessionCookieMove {
  if (cookies.some((cookie) => cookie.name === SHARED_SESSION_COOKIE || cookie.name.startsWith(`${SHARED_SESSION_COOKIE}.`))) {
    return [];
  }
  const moves: SessionCookieMove = [];
  for (const cookie of cookies) {
    const suffix = legacySuffix(cookie.name);
    if (suffix === null || !cookie.value) continue;
    moves.push({ from: cookie.name, to: `${SHARED_SESSION_COOKIE}${suffix}`, value: cookie.value });
  }
  return moves;
}

/**
 * Where NextAuth may send the browser after sign-in: our own pages, www, the bare domain and
 * partner subdomains over https. Anything else falls back to the base URL.
 */
export function resolveAuthRedirect(url: string, baseUrl: string): string {
  if (url.startsWith("/") && !url.startsWith("//")) return `${baseUrl}${url}`;
  try {
    const target = new URL(url);
    if (target.origin === new URL(baseUrl).origin) return url;
    const host = target.hostname.toLowerCase();
    if (target.protocol === "https:" && (host === COOKIE_ROOT_DOMAIN || host.endsWith(`.${COOKIE_ROOT_DOMAIN}`))) {
      return url;
    }
  } catch {
    // not a URL
  }
  return baseUrl;
}

/** A callbackUrl the login page may follow: a local path, or an https page of icecreammusic.net. */
export function isTrustedCallbackUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  if (value.startsWith("/")) return !value.startsWith("//");
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (host === COOKIE_ROOT_DOMAIN || host.endsWith(`.${COOKIE_ROOT_DOMAIN}`));
  } catch {
    return false;
  }
}
