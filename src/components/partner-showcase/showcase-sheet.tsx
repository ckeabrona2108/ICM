"use client";

import { ArrowLeft, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A button on the showcase that opens its content in a window, like a mini-app in Telegram: full screen on a
 * phone, a centred window on a computer. A service opens with its details and a «contact» view behind one
 * button; «Связаться» opens straight on the contact view. The link stays a real address for a new tab.
 */
export function ShowcaseSheet({ id, href, className, children, title, details, contact, contactLabel = "Связаться" }: {
  /** Lets another control on the page open this window, such as «Купить» in the player bar. */
  id?: string;
  href: string;
  className: string;
  children: ReactNode;
  title: string;
  details?: ReactNode;
  contact: ReactNode;
  contactLabel?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"details" | "contact">(details ? "details" : "contact");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [view]);

  function close() {
    setOpen(false);
    setView(details ? "details" : "contact");
  }

  return (
    <>
      <a id={id} href={href} className={className} onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        setOpen(true);
      }}>
        {children}
      </a>
      <dialog ref={dialog} aria-label={title} onCancel={(event) => { event.preventDefault(); close(); }}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}
        className="!m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-white backdrop:bg-black/80 sm:!m-auto sm:h-fit sm:max-h-[min(900px,calc(100dvh-48px))] sm:max-w-[640px] sm:rounded-[28px]">
        {open && <div className="flex h-full max-h-[inherit] flex-col bg-[#11121a] sm:h-auto sm:rounded-[28px] sm:border sm:border-white/10">
          <header className="flex items-center gap-2 border-b border-white/[0.08] px-3 py-3 sm:px-4">
            {details && view === "contact" ? (
              <button type="button" onClick={() => setView("details")} aria-label="Назад к услуге"
                className="grid size-11 shrink-0 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
                <ArrowLeft className="size-5" aria-hidden />
              </button>
            ) : <span className="w-2" />}
            <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{view === "contact" ? contactLabel : title}</h2>
            <button type="button" onClick={close} aria-label="Закрыть"
              className="grid size-11 shrink-0 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
              <X className="size-5" aria-hidden />
            </button>
          </header>
          <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
            {view === "details" ? details : contact}
          </div>
          {details && view === "details" && (
            <footer className="border-t border-white/[0.08] px-5 py-3 pb-[calc(env(safe-area-inset-bottom)+12px)] sm:px-6">
              <button type="button" onClick={() => setView("contact")}
                className="inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-[var(--showcase-accent)] px-6 text-[15px] font-semibold text-white hover:brightness-110">
                {contactLabel}
              </button>
            </footer>
          )}
        </div>}
      </dialog>
    </>
  );
}
