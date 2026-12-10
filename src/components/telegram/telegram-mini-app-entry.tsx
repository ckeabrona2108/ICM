"use client";

import { Check, X } from "lucide-react";
import { signIn } from "next-auth/react";
import Script from "next/script";
import * as React from "react";

import { TermsOfUseText } from "@/components/legal/terms-of-use-text";
import { IcmLogoLoader } from "@/components/telegram/icm-logo-loader";

import { resolveMiniAppDestination } from "@/lib/telegram-mini-app-destinations";

interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: { start_param?: string };
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openLink?: (url: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
    notificationOccurred: (type: "error" | "success" | "warning") => void;
  };
}

/** window.Telegram is also typed by the Login Widget (telegram-widget.ts); read WebApp apart from it. */
function getWebApp(): TelegramWebApp | undefined {
  return (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
}

type State = { kind: "loading" } | { kind: "choose" } | { kind: "outside" } | { kind: "failed"; message: string };

const INIT_DATA_KEY = "icm-tg-init-data";
const DOTS_STYLES =
  ".icm-dots span{animation:icm-dot 1.2s infinite;opacity:.2}.icm-dots span:nth-child(2){animation-delay:.2s}.icm-dots span:nth-child(3){animation-delay:.4s}@keyframes icm-dot{40%{opacity:1}}";
const POLICY_URL = "/docs/%D0%9F%D0%BE%D0%BB%D0%B8%D1%82%D0%B8%D0%BA%D0%B0.pdf";
const GENERIC_ERROR = "Не получилось войти. Попробуйте ещё раз или закройте и снова откройте кабинет из бота.";

function readInitData(webApp: TelegramWebApp | undefined): string {
  const fresh = webApp?.initData ?? "";
  try {
    if (fresh) sessionStorage.setItem(INIT_DATA_KEY, fresh);
    return fresh || sessionStorage.getItem(INIT_DATA_KEY) || "";
  } catch {
    return fresh;
  }
}

async function postJson(url: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, data };
}

/**
 * Opened by the cabinet bot's buttons. Telegram hands the page signed launch data (initData).
 * A Telegram account already linked to a cabinet signs in straight away; otherwise the artist
 * chooses between a new cabinet and signing in to their existing one (then Telegram is linked).
 */
export function TelegramMiniAppEntry({
  to,
  linkMode,
  botUsername
}: {
  to: string | null;
  linkMode: boolean;
  botUsername: string | null;
}) {
  const [state, setState] = React.useState<State>({ kind: "loading" });
  const [agree, setAgree] = React.useState(false);
  const [termsOpen, setTermsOpen] = React.useState(false);
  const initData = React.useRef("");
  const destination = React.useRef(resolveMiniAppDestination(to));
  const started = React.useRef(false);

  const enterCabinet = React.useCallback(async () => {
    setState({ kind: "loading" });
    const result = await signIn("telegram-miniapp", {
      initData: initData.current,
      redirect: false
    }).catch(() => null);
    if (!result?.ok || result.error) {
      getWebApp()?.HapticFeedback?.notificationOccurred("error");
      setState({ kind: "failed", message: GENERIC_ERROR });
      return;
    }
    getWebApp()?.HapticFeedback?.notificationOccurred("success");
    window.location.replace(destination.current);
  }, []);

  const start = React.useCallback(async () => {
    if (started.current) return;
    started.current = true;
    const webApp = getWebApp();
    webApp?.ready();
    webApp?.expand();
    webApp?.setHeaderColor?.("#000000");
    webApp?.setBackgroundColor?.("#000000");

    initData.current = readInitData(webApp);
    if (!initData.current) {
      setState({ kind: "outside" });
      return;
    }
    if (!to && webApp?.initDataUnsafe?.start_param) {
      destination.current = resolveMiniAppDestination(webApp.initDataUnsafe.start_param);
    }

    try {
      if (linkMode) {
        // Back from signing in by email: join this Telegram to that cabinet.
        const { status, data } = await postJson("/api/telegram/mini-app/link", {
          initData: initData.current
        });
        if (status === 200) {
          window.location.replace(destination.current);
          return;
        }
        if (status === 401) {
          setState({ kind: "choose" });
          return;
        }
        setState({
          kind: "failed",
          message: typeof data.error === "string" ? data.error : GENERIC_ERROR
        });
        return;
      }

      const { status, data } = await postJson("/api/telegram/mini-app/status", {
        initData: initData.current
      });
      if (status !== 200) {
        setState({ kind: "failed", message: GENERIC_ERROR });
        return;
      }
      if (data.linked === true) {
        await enterCabinet();
        return;
      }
      setState({ kind: "choose" });
    } catch {
      setState({ kind: "failed", message: GENERIC_ERROR });
    }
  }, [enterCabinet, linkMode, to]);

  const signInExisting = () => {
    const back = `/tg?link=1${to ? `&to=${encodeURIComponent(to)}` : ""}`;
    window.location.assign(`/login?callbackUrl=${encodeURIComponent(back)}`);
  };

  const retry = () => {
    started.current = false;
    setState({ kind: "loading" });
    void start();
  };

  const openPolicy = () => {
    const url = new URL(POLICY_URL, window.location.origin).toString();
    const webApp = getWebApp();
    if (webApp?.openLink) webApp.openLink(url);
    else window.open(url, "_blank", "noopener");
  };

  const primary =
    "flex h-12 w-full items-center justify-center rounded-2xl bg-white px-5 text-[15px] font-semibold text-black transition-opacity disabled:opacity-40";
  const secondary =
    "flex h-12 w-full items-center justify-center rounded-2xl border border-white/15 bg-white/[0.04] px-5 text-[15px] font-semibold text-white";

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-5 bg-black px-6 text-center text-white">
      <Script
        src="https://telegram.org/js/telegram-web-app.js"
        strategy="afterInteractive"
        onReady={() => void start()}
      />
      <div className={state.kind === "choose" ? "self-start" : ""}>
        <IcmLogoLoader size={state.kind === "loading" ? 132 : 76} loop={state.kind === "loading"} />
      </div>

      {state.kind === "loading" ? (
        <>
          <p className="text-[15px] font-semibold tracking-tight">ICECREAMMUSIC</p>
          <p className="-mt-3 text-sm text-white/55">
            Открываем кабинет
            <span className="icm-dots" aria-hidden>
              <span>.</span>
              <span>.</span>
              <span>.</span>
            </span>
          </p>
          <style dangerouslySetInnerHTML={{ __html: DOTS_STYLES }} />
        </>
      ) : null}

      {state.kind === "choose" ? (
        <div className="flex w-full max-w-sm flex-col gap-6 text-left">
          <div className="space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/45">Кабинет артиста</p>
            <h1 className="text-[26px] font-semibold leading-tight">Музыка на 150+ площадок — прямо из Telegram</h1>
            <p className="text-[14px] leading-6 text-white/60">
              Релизы, модерация, смарт-линки и роялти в одном месте. Вход через Telegram, без пароля.
            </p>
          </div>

          <div className="space-y-4 rounded-3xl border border-white/10 bg-white/[0.03] p-4">
            <p className="text-[15px] font-semibold">Я здесь впервые</p>
            <label className="flex cursor-pointer items-start gap-3 text-[13px] leading-5 text-white/65">
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                  agree ? "border-white bg-white text-black" : "border-white/30"
                }`}
              >
                {agree ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
              </span>
              <input
                type="checkbox"
                className="sr-only"
                checked={agree}
                onChange={(event) => {
                  getWebApp()?.HapticFeedback?.impactOccurred("light");
                  setAgree(event.target.checked);
                }}
              />
              <span>
                Я принимаю{" "}
                <button
                  type="button"
                  onClick={() => setTermsOpen(true)}
                  className="text-white underline underline-offset-2"
                >
                  условия использования
                </button>{" "}
                и{" "}
                <button type="button" onClick={openPolicy} className="text-white underline underline-offset-2">
                  политику конфиденциальности
                </button>
              </span>
            </label>
            <button
              type="button"
              onClick={() => {
                getWebApp()?.HapticFeedback?.impactOccurred("medium");
                void enterCabinet();
              }}
              disabled={!agree}
              className={primary}
            >
              Создать кабинет
            </button>
          </div>

          <div className="space-y-3">
            <button type="button" onClick={signInExisting} className={secondary}>
              Войти в свой кабинет
            </button>
            <p className="text-center text-[12px] leading-5 text-white/45">
              Уже выпускались у нас? Войдите по почте — Telegram привяжется к вашему кабинету, и дальше вход будет в
              один тап.
            </p>
          </div>
        </div>
      ) : null}

      {state.kind === "outside" ? (
        <>
          <p className="max-w-xs text-base">Эта страница открывается из Telegram-бота ICECREAMMUSIC.</p>
          {botUsername ? (
            <a href={`https://t.me/${botUsername}`} className={primary}>
              Открыть бота
            </a>
          ) : null}
          <a href="/login" className="text-sm text-white/60 underline underline-offset-4">
            Войти на сайте
          </a>
        </>
      ) : null}

      {state.kind === "failed" ? (
        <>
          <p className="max-w-xs text-base">{state.message}</p>
          <button type="button" onClick={retry} className={primary}>
            Повторить
          </button>
        </>
      ) : null}
      {termsOpen ? (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3 backdrop-blur-md"
          onClick={() => setTermsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Условия использования"
            className="mt-auto flex max-h-[85dvh] flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#11131b] text-left"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <h2 className="text-[16px] font-semibold">Условия использования</h2>
              <button
                type="button"
                onClick={() => setTermsOpen(false)}
                aria-label="Закрыть"
                className="rounded-lg p-1.5 text-white/70"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 text-[14px] leading-6 text-white/75">
              <TermsOfUseText />
            </div>
            <div className="border-t border-white/10 p-3">
              <button
                type="button"
                onClick={() => {
                  setAgree(true);
                  setTermsOpen(false);
                }}
                className={primary}
              >
                Принимаю
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
