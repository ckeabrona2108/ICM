// Client-safe: the Mini App page reads this to know where to go after sign-in.

/** Where a Mini App link opens: ?to=<key> or the bot's startapp parameter. */
export const MINI_APP_DESTINATIONS = {
  home: "/dashboard",
  new: "/dashboard/releases/new",
  releases: "/dashboard/releases",
  links: "/dashboard/smart-links",
  finance: "/dashboard/finance",
  support: "/dashboard/support"
} as const;

export type MiniAppDestination = keyof typeof MINI_APP_DESTINATIONS;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** "celebrate-<release id>": the confetti screen of an accepted release (fits Telegram's 64-char startapp). */
export function celebrateDestination(releaseId: string): string {
  return `celebrate-${releaseId}`;
}

/** A cabinet page link from a notification: only /dashboard paths, no scheme, host or "..". */
const CABINET_PATH = /^\/dashboard(?:\/[\w\-.~%]*)*(?:\?[\w\-.~%=&+]*)?$/u;

export function resolveMiniAppDestination(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (raw.startsWith("/")) return CABINET_PATH.test(raw) && !raw.includes("..") ? raw : MINI_APP_DESTINATIONS.home;
  const key = raw.toLowerCase();
  if (key.startsWith("celebrate-")) {
    const releaseId = key.slice("celebrate-".length);
    return UUID.test(releaseId) ? `/dashboard/celebrate/${releaseId}` : MINI_APP_DESTINATIONS.releases;
  }
  return Object.prototype.hasOwnProperty.call(MINI_APP_DESTINATIONS, key)
    ? MINI_APP_DESTINATIONS[key as MiniAppDestination]
    : MINI_APP_DESTINATIONS.home;
}
