/**
 * Sections a partner cabinet does not show: GLAZE plugins, tariffs and the referral programme.
 * Partners upload for free under their own brand, so these ICM products would only get in the way.
 * AI tools stay: the partner pays for tokens like anyone else.
 */
const PARTNER_HIDDEN_PREFIXES = [
  "/dashboard/plugins",
  "/dashboard/subscription",
  "/dashboard/referrals"
] as const;

/** The artist overview: a partner's home is the partner page, which carries the same notices. */
const PARTNER_HIDDEN_EXACT = new Set(["/dashboard", "/dashboard/"]);

export function isPartnerHiddenPath(path: string): boolean {
  const pathname = path.split(/[?#]/u)[0] ?? "";
  if (PARTNER_HIDDEN_EXACT.has(pathname)) return true;
  return PARTNER_HIDDEN_PREFIXES.some((prefix) =>
    prefix.endsWith("-") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/** Where a partner lands instead of a hidden section. */
export const PARTNER_HOME_PATH = "/dashboard/partner";
