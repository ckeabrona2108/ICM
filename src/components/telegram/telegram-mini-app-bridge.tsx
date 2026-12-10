"use client";

import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

interface TelegramBackButton {
  show: () => void;
  hide: () => void;
  onClick: (callback: () => void) => void;
  offClick: (callback: () => void) => void;
}

interface TelegramWebApp {
  initData: string;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  disableVerticalSwipes?: () => void;
  BackButton?: TelegramBackButton;
  HapticFeedback?: {
    impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  };
}

const SCRIPT_SRC = "https://telegram.org/js/telegram-web-app.js";
const INIT_DATA_KEY = "icm-tg-init-data";

function getWebApp(): TelegramWebApp | undefined {
  return (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
}

/** The cabinet was opened from the bot: /tg stored Telegram's launch data for this tab. */
function isInsideTelegram(): boolean {
  try {
    return Boolean(sessionStorage.getItem(INIT_DATA_KEY)) || window.location.hash.includes("tgWebAppData");
  } catch {
    return false;
  }
}

let scriptPromise: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (getWebApp()) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("telegram-web-app.js failed to load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/**
 * Inside the Telegram Mini App: Telegram's own back button in the header walks back through the
 * cabinet, the app opens full height and scrolling down does not close it. Outside Telegram it
 * does nothing and loads nothing.
 */
export function TelegramMiniAppBridge() {
  const pathname = usePathname();
  const router = useRouter();
  const [webApp, setWebApp] = React.useState<TelegramWebApp | null>(null);

  React.useEffect(() => {
    if (!isInsideTelegram()) return;
    let cancelled = false;
    loadScript()
      .then(() => {
        const app = getWebApp();
        if (cancelled || !app?.initData) return;
        app.ready();
        app.expand();
        app.disableVerticalSwipes?.();
        app.setHeaderColor?.("#000000");
        app.setBackgroundColor?.("#000000");
        document.documentElement.dataset.telegramMiniApp = "1";
        setWebApp(app);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // A light tap of the phone on every button and link, like a native app.
  React.useEffect(() => {
    const haptic = webApp?.HapticFeedback;
    if (!haptic) return;
    const onClick = (event: MouseEvent) => {
      const target =
        event.target instanceof Element ? event.target.closest("button, a, [role='button'], [role='tab']") : null;
      if (target && !target.hasAttribute("disabled")) haptic.impactOccurred("light");
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, [webApp]);

  React.useEffect(() => {
    const button = webApp?.BackButton;
    if (!button) return;
    if (pathname === "/dashboard") {
      button.hide();
      return;
    }
    const goBack = () => {
      if (window.history.length > 1) router.back();
      else router.replace("/dashboard");
    };
    button.show();
    button.onClick(goBack);
    return () => button.offClick(goBack);
  }, [webApp, pathname, router]);

  return null;
}
