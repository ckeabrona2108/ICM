/**
 * What an artist of a partner platform does not see: our products and money. The partner sells
 * and settles with his artists himself, so tariffs, payouts, royalties, AI tokens, referrals,
 * GLAZE plugins, the lucky wheel, our marketplace and the partner tools all stay hidden.
 * Client-safe.
 */
const HIDDEN_PREFIXES = [
  "/dashboard/subscription",
  "/dashboard/referrals",
  "/dashboard/plugins",
  "/dashboard/finance",
  "/dashboard/lucky-wheel",
  "/dashboard/partner",
  "/dashboard/career",
  "/dashboard/marketplace",
  "/dashboard/collab-market",
  "/dashboard/studio",
  "/dashboard/showcase",
  "/dashboard/events",
  "/dashboard/video-snippets",
  // Our paid promotion and playlist pitching: a label sells its own services.
  "/dashboard/promo",
  "/dashboard/playlists",
  // Questions go to the label (its mail), not to our support.
  "/dashboard/support",
  "/dashboard/ai-"
] as const;

/** The overview speaks about our tariffs and offers: the label page replaces it. */
const HIDDEN_EXACT = new Set(["/dashboard", "/dashboard/"]);

export const PLATFORM_ARTIST_HOME_PATH = "/dashboard/label";

export function isPlatformArtistHiddenPath(path: string): boolean {
  const pathname = path.split(/[?#]/u)[0] ?? "";
  if (HIDDEN_EXACT.has(pathname)) return true;
  return HIDDEN_PREFIXES.some((prefix) =>
    prefix.endsWith("-") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}
