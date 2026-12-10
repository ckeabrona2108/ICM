"use client";

/**
 * Client helpers for pages opened inside the Telegram Mini App. Payments leave Telegram: Telegram's rules
 * ask digital services inside a Mini App to sell for Stars, so the YooKassa page opens in the phone's own
 * browser, and the cabinet reloads when the artist comes back to Telegram.
 */

interface TelegramWebAppLike {
  openLink?: (url: string, options?: { try_instant_view?: boolean }) => void;
  showAlert?: (message: string, callback?: () => void) => void;
}

const INIT_DATA_KEY = "icm-tg-init-data";

function getWebApp(): TelegramWebAppLike | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { Telegram?: { WebApp?: TelegramWebAppLike } }).Telegram?.WebApp;
}

/** The cabinet was opened from the bot in this tab. */
export function isInsideTelegramMiniApp(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(window.sessionStorage.getItem(INIT_DATA_KEY)) || window.location.hash.includes("tgWebAppData");
  } catch {
    return false;
  }
}

function reloadWhenBack() {
  let left = false;
  const onChange = () => {
    if (document.visibilityState === "hidden") {
      left = true;
      return;
    }
    if (!left) return;
    document.removeEventListener("visibilitychange", onChange);
    window.location.reload();
  };
  document.addEventListener("visibilitychange", onChange);
}

/**
 * Goes to a payment page. Inside Telegram it opens in the external browser and returns true (the caller
 * resets its "paying…" state); elsewhere it navigates this tab as before and returns false.
 */
export function openPaymentPage(url: string): boolean {
  const webApp = getWebApp();
  if (!isInsideTelegramMiniApp() || !webApp?.openLink) {
    window.location.href = url;
    return false;
  }
  webApp.openLink(url);
  reloadWhenBack();
  webApp.showAlert?.("Оплата открылась в браузере. После оплаты вернитесь в Telegram — статус обновится сам.");
  return true;
}
