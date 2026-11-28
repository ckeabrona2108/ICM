/**
 * Zvonko Digital smart links (zvonko.link/<code>). Zvonko delivers our releases and gets the store links
 * straight from the stores, including VK Музыка and Звук that no public search covers. The page is a
 * Next.js page: its __NEXT_DATA__ holds the album (with UPC) and the store links. Unofficial format, so
 * every reader here returns null instead of throwing, and our own search keeps working without it.
 */
import { normalizeSmartLinkUpc } from "@/lib/smart-link-autofill";
import { detectSmartLinkPlatform } from "@/lib/smart-link-platforms";
import { normalizeSmartLinkHref } from "@/lib/smart-link-urls";

const REQUEST_TIMEOUT_MS = 10_000;
const ZVONKO_HOSTS = ["zvonko.link"];

export interface ZvonkoSmartLinkPage {
  code: string | null;
  upc: string | null;
  title: string | null;
  artist: string | null;
  releaseDate: string | null;
  /** Our platform code → store URL, only links that really point to that store. */
  links: Record<string, string>;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function asText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** "zvonko.link/2D3ECB6" or the full https link → the canonical link and its code. */
export function parseZvonkoLinkUrl(input: string | null | undefined): { url: string; code: string } | null {
  const raw = (input ?? "").trim();
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//iu.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./u, "");
  if (!ZVONKO_HOSTS.includes(host)) return null;
  const code = /^\/([A-Za-z0-9_-]{3,32})\/?$/u.exec(parsed.pathname)?.[1];
  if (!code) return null;
  return { url: `https://zvonko.link/${code}`, code };
}

/** Reads the album and store links out of a zvonko.link page. */
export function parseZvonkoSmartLinkHtml(html: string): ZvonkoSmartLinkPage | null {
  const match = /<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/u.exec(html);
  if (!match) return null;
  let data: unknown;
  try {
    data = JSON.parse(match[1]);
  } catch {
    return null;
  }
  const props = asRecord(asRecord(asRecord(data)?.props)?.pageProps);
  if (!props) return null;
  const album = asRecord(props.album);
  const links: Record<string, string> = {};
  for (const item of Array.isArray(props.links) ? props.links : []) {
    const record = asRecord(item);
    if (!record || record.is_hide === true) continue;
    const url = normalizeSmartLinkHref(asText(record.link) ?? "");
    const code = url ? detectSmartLinkPlatform(url) : null;
    // Wink is the same catalog as Звук and has no button of its own; the zvuk.com link is what we keep.
    if (!url || !code || links[code]) continue;
    links[code] = url;
  }
  return {
    code: asText(asRecord(props.smartLink)?.code),
    upc: normalizeSmartLinkUpc(asText(album?.upc)),
    title: asText(album?.name),
    artist: asText(album?.artist_name),
    releaseDate: asText(album?.release_date)?.slice(0, 10) ?? null,
    links
  };
}

/** Downloads and reads a zvonko.link page; null when the link is not Zvonko's, the page is gone or unreadable. */
export async function fetchZvonkoSmartLink(input: string): Promise<ZvonkoSmartLinkPage | null> {
  const link = parseZvonkoLinkUrl(input);
  if (!link) return null;
  try {
    const response = await fetch(link.url, {
      cache: "no-store",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        Accept: "text/html"
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!response.ok) return null;
    return parseZvonkoSmartLinkHtml(await response.text());
  } catch {
    return null;
  }
}
