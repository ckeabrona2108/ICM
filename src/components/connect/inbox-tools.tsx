import { CornerDownLeft, ExternalLink, Settings2, X, Zap } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";

import s from "./inbox.module.css";

export const cloudRequest =
  "Размер файла превышает допустимый лимит Partner Connect. Загрузите его на Яндекс Диск, Google Drive, Dropbox или другое облачное хранилище и отправьте ссылку в этот чат";

const defaults = [
  "Здравствуйте! Расскажите, пожалуйста, о вашем проекте.",
  "Пришлите, пожалуйста, исходники вокала и инструментал отдельными дорожками.",
  "На какой бюджет вы рассчитываете?",
  "К какой дате нужен готовый трек?",
  "Загрузите файлы в облако и пришлите ссылку с доступом на скачивание.",
  "Результат готов. Послушайте и напишите, что хотели бы изменить.",
  "Хотите выпустить трек на музыкальных площадках через ICECREAMMUSIC?",
];

export function QuickReplies({ custom, insert }: { custom: string[]; insert: (text: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-label="Быстрые ответы"
        title="Быстрые ответы"
      >
        <Zap size={16} />
        Ответы
      </button>
      <dialog ref={dialog} className={`${s.modal} ${s.replies}`} aria-label="Быстрые ответы">
        <header className="flex items-start gap-3 border-b border-white/10 px-5 pb-4 pt-5">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-violet-400/15 text-violet-200">
            <Zap size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-white">Быстрые ответы</h2>
            <p className="text-xs text-white/70">Нажмите, чтобы вставить в сообщение. Перед отправкой текст можно поправить.</p>
          </div>
          <button type="button" aria-label="Закрыть" className="grid size-9 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/[0.06] hover:text-white" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 max-h-[520px] space-y-4 overflow-y-auto px-3 py-3">
          {([["Ваши шаблоны", custom], ["Стандартные", defaults]] as const).map(([title, list]) => list.length ? (
            <section key={title}>
              <h3 className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/65">{title}</h3>
              <ul className="space-y-1">
                {list.map((reply, index) => (
                  <li key={index}>
                    <button
                      type="button"
                      className="group flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left text-sm leading-snug text-white/85 transition hover:bg-white/[0.06] hover:text-white focus-visible:bg-white/[0.06] active:scale-[0.99]"
                      onClick={() => {
                        insert(reply);
                        dialog.current?.close();
                      }}
                    >
                      <span className="min-w-0 flex-1">{reply}</span>
                      <CornerDownLeft aria-hidden size={15} className="mt-0.5 shrink-0 text-white/0 transition group-hover:text-violet-300 group-focus-visible:text-violet-300" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null)}
        </div>
        <footer className="border-t border-white/10 px-5 py-3">
          <Link href="/dashboard/partner/settings#connect" className="inline-flex items-center gap-1.5 text-sm text-violet-300 hover:underline">
            <Settings2 size={15} aria-hidden /> Настроить свои шаблоны
          </Link>
        </footer>
      </dialog>
    </>
  );
}

export function External({ url, children, showHost }: { url: string; children: React.ReactNode; showHost?: boolean }) {
  try {
    const target = new URL(url);
    if (target.protocol === "https:" && !target.username && !target.password) {
      return (
        <>
        <a
          className="underline underline-offset-2"
          href={target.href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          onClick={(event) => {
            if (!window.confirm("Вы переходите на внешний сайт " + target.hostname + ". Продолжить?"))
              event.preventDefault();
          }}
        >
          {children} <ExternalLink size={13} className="inline" />
        </a>
        {showHost && <p className={s.meta}>{target.hostname}</p>}
        </>
      );
    }
  } catch {
    // Invalid links remain plain text.
  }
  return <>{children}</>;
}
