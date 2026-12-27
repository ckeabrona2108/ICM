"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";

import { ctaClass } from "@/components/ui/cta";

/** The transfer contract on screen. `load` brings the page to read; `onSign` adds the signing button below it. */
export function TransferContractDialog({ load, onSign, onClose }: { load: () => Promise<Response>; onSign?: () => Promise<void>; onClose: () => void }) {
  const [html, setHtml] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const loader = React.useRef(load);
  const close = React.useRef(onClose);
  close.current = onClose;
  const panel = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    let alive = true;
    loader
      .current()
      .then(async (response) => {
        const body = await response.text();
        if (!response.ok) throw new Error((JSON.parse(body) as { error?: string }).error);
        if (alive) setHtml(body);
      })
      .catch((loadError: unknown) => {
        if (alive) setError((loadError instanceof Error && !(loadError instanceof SyntaxError || loadError instanceof TypeError) && loadError.message) || "Не удалось открыть договор. Попробуйте ещё раз.");
      });
    return () => {
      alive = false;
    };
  }, []);

  React.useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus();
    };
  }, []);

  const sign = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSign?.();
    } catch (signError) {
      setError(signError instanceof Error ? signError.message : "Не удалось подписать договор.");
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[999] flex items-center justify-center bg-[#05060b]/80 p-3 sm:p-6" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-label="Договор на перенос" tabIndex={-1} className="flex h-[calc(100dvh-24px)] w-full max-w-[900px] flex-col overflow-hidden rounded-[24px] border border-white/10 bg-[#15161d] outline-none sm:h-[calc(100dvh-48px)]">
        <div className="flex items-center justify-between gap-3 px-5 py-3.5">
          <p className="text-[16px] font-semibold text-white">Договор на перенос</p>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="-mr-2 grid h-10 w-10 place-items-center rounded-full text-white/60 transition-[background-color,color,transform] duration-150 active:scale-[0.94] [@media(hover:hover)]:hover:bg-white/[0.07] [@media(hover:hover)]:hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        {html ? (
          <iframe title="Текст договора" sandbox="" srcDoc={html} className="min-h-0 w-full flex-1 bg-white" />
        ) : (
          <div className="grid min-h-0 flex-1 place-items-center px-6 text-center text-[14px] text-white/55">{error ?? <Loader2 className="h-5 w-5 animate-spin" />}</div>
        )}
        {html && onSign ? (
          <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p role={error ? "alert" : undefined} className={error ? "text-[13.5px] text-rose-300" : "text-[13.5px] leading-[1.5] text-white/60"}>
              {error ?? "Под договором встанет ваша подпись из основного договора."}
            </p>
            <button type="button" onClick={() => void sign()} disabled={busy} className={ctaClass("primary", "md", "shrink-0 !h-11 !rounded-xl")}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Подписать
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
