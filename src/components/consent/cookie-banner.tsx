"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { isBannerFreePlace, POLICY_URL, saveCookieConsent, useCookieConsent } from "@/lib/cookie-consent";

/**
 * Cookie notice at the bottom of every page until the visitor picks. «Принять» lets Yandex Metrika
 * load; «Отказаться» keeps it off. The choice stays in this browser and can be changed from
 * the footer link «Настройки cookie».
 */
export function CookieBanner() {
  const pathname = usePathname() ?? "";
  const { consent, ready } = useCookieConsent();
  const [hidden, setHidden] = React.useState(false);

  if (!ready || consent || hidden || isBannerFreePlace(pathname)) return null;

  const choose = (value: "all" | "necessary") => {
    setHidden(true);
    saveCookieConsent(value);
  };

  return (
    <div
      role="region"
      aria-label="Cookie"
      className="icm-cookie-banner fixed inset-x-0 bottom-0 z-[95] px-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:bottom-5 sm:left-auto sm:right-5 sm:px-0 sm:pb-0"
    >
      <div className="mx-auto w-full max-w-[420px] rounded-[20px] border border-white/[0.08] bg-[#121216]/95 p-4 text-left shadow-[0_18px_50px_-20px_rgba(0,0,0,0.85)] sm:mx-0">
        <p className="text-[14px] font-medium leading-[1.45] text-white/75">
          Мы используем файлы cookies, чтобы улучшить ваши впечатления от использования сайта. Нажимая на кнопку «Принять», вы даёте нам разрешение на их использование.{" "}
          <a href={POLICY_URL} target="_blank" rel="noreferrer" className="text-white underline decoration-white/30 underline-offset-[3px] transition-colors hover:decoration-white">
            Подробнее
          </a>
        </p>
        <div className="mt-3.5 flex gap-2">
          <button
            type="button"
            onClick={() => choose("all")}
            className="h-10 shrink-0 rounded-full bg-[#7b61ff] px-7 text-[14px] font-semibold text-white transition-[transform,background-color] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] hover:bg-[#8a73ff] active:scale-[0.97]"
          >
            Принять
          </button>
          <button
            type="button"
            onClick={() => choose("necessary")}
            className="h-10 flex-1 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.04] px-3 text-[14px] font-semibold text-white/80 transition-[transform,background-color] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] hover:bg-white/[0.08] active:scale-[0.97]"
          >
            Отказаться
          </button>
        </div>
      </div>
    </div>
  );
}

/** Footer link: forget the choice so the banner asks again (Metrika stops after a reload). */
export function CookieSettingsLink({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        const hadMetrika = typeof window !== "undefined" && Boolean(window.ym);
        saveCookieConsent(null);
        if (hadMetrika) window.location.reload();
      }}
    >
      Настройки cookie
    </button>
  );
}
