import { PARTNER_ROOT_DOMAIN, partnerHostFor } from "@/lib/partner-account";
import { SITE_URL } from "@/lib/site-metadata";

/**
 * Where a partner's public showcase lives: their own address, like the label links
 * (northline.icecreammusic.net). A local server uses northline.localhost:3347, which browsers
 * send to this machine; any other host falls back to a path on the site itself.
 */
export function partnerSiteOrigin(accountSlug: string, siteUrl: string = SITE_URL): string {
  const site = new URL(siteUrl);
  const host = site.hostname.toLowerCase();
  if (host === PARTNER_ROOT_DOMAIN || host.endsWith(`.${PARTNER_ROOT_DOMAIN}`)) return `https://${partnerHostFor(accountSlug)}`;
  if (host === "localhost" || host === "127.0.0.1") {
    return `${site.protocol}//${accountSlug}.localhost${site.port ? `:${site.port}` : ""}`;
  }
  return `${site.origin}/site/${encodeURIComponent(accountSlug)}`;
}

/** The showcase page, or one of its services, on the partner's address. */
export function partnerSiteUrl(accountSlug: string, serviceSlug?: string, siteUrl: string = SITE_URL): string {
  const origin = partnerSiteOrigin(accountSlug, siteUrl);
  return serviceSlug ? `${origin}/services/${encodeURIComponent(serviceSlug)}` : `${origin}/`;
}

/** The same address without the scheme, for showing it to people. */
export function partnerSiteLabel(accountSlug: string, siteUrl: string = SITE_URL): string {
  return partnerSiteOrigin(accountSlug, siteUrl).replace(/^https?:\/\//u, "");
}
