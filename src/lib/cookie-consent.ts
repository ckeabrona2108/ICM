import { useEffect, useState } from "react";

/**
 * Visitor's cookie choice, kept in the browser only. "all" lets Yandex Metrika load; "necessary"
 * keeps just what the site needs to work (sign-in, settings). No choice yet → Metrika waits.
 */
export type CookieConsent = "all" | "necessary";

export const COOKIE_CONSENT_KEY = "icm:cookie-consent";
export const COOKIE_CONSENT_EVENT = "icm:cookie-consent-change";
export const POLICY_URL = "/docs/%D0%9F%D0%BE%D0%BB%D0%B8%D1%82%D0%B8%D0%BA%D0%B0.pdf";

export function readCookieConsent(): CookieConsent | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(COOKIE_CONSENT_KEY);
    return value === "all" || value === "necessary" ? value : null;
  } catch {
    return null;
  }
}

export function saveCookieConsent(value: CookieConsent | null) {
  if (typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(COOKIE_CONSENT_KEY, value);
    else window.localStorage.removeItem(COOKIE_CONSENT_KEY);
  } catch {
    /* storage blocked: the banner simply asks again next visit */
  }
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT, { detail: value }));
}

/** Current choice, updated when the visitor picks one (here or from the footer link). */
export function useCookieConsent(): { consent: CookieConsent | null; ready: boolean } {
  const [state, setState] = useState<{ consent: CookieConsent | null; ready: boolean }>({ consent: null, ready: false });
  useEffect(() => {
    setState({ consent: readCookieConsent(), ready: true });
    const onChange = () => setState({ consent: readCookieConsent(), ready: true });
    window.addEventListener(COOKIE_CONSENT_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);
  return state;
}

/** Pages where the banner never shows: the Telegram Mini App and the karaoke video render. */
/**
 * A label's address (northline.icecreammusic.net, its own domain, northline.localhost locally):
 * no Yandex Metrika of ours there, so nothing to ask about either.
 */
export function isLabelHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "icecreammusic.net" || host === "www.icecreammusic.net" || host === "icecreammusic.ru" || host === "www.icecreammusic.ru") return false;
  return true;
}

export function isBannerFreePlace(pathname: string): boolean {
  if (pathname === "/tg" || pathname.startsWith("/karaoke")) return true;
  if (typeof window === "undefined") return false;
  if (isLabelHost()) return true;
  if (window.location.hash.includes("tgWebAppData")) return true;
  try {
    return Boolean(window.sessionStorage.getItem("icm-tg-init-data"));
  } catch {
    return false;
  }
}
