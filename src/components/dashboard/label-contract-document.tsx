"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Download, Loader2, Printer } from "lucide-react";

function formatDate(value: string | null): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(value));
}

/** The contract page: reads like a document, prints cleanly, ends with the signature. */
export function LabelContractDocument(props: {
  brandName: string;
  title: string;
  version: string;
  updatedAt: string;
  summary: string[];
  text: string;
  fileUrl: string | null;
  signed: boolean;
  signedAt: string | null;
  signedName: string | null;
}) {
  const router = useRouter();
  const [signedName, setSignedName] = React.useState("");
  const [agree, setAgree] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  async function sign() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/label/contract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ signedName, agree }) }).catch(() => null);
    const payload = (await response?.json().catch(() => null)) as { error?: string } | null;
    setBusy(false);
    if (!response?.ok) return setError(payload?.error ?? "Не удалось подписать. Попробуйте ещё раз.");
    router.push("/dashboard/label");
    router.refresh();
  }

  return (
    <div className="mx-auto grid w-full max-w-[860px] gap-5 py-6 print:max-w-none print:py-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/dashboard/label" className="inline-flex items-center gap-1.5 text-[13.5px] text-white/60 hover:text-white">
          <ArrowLeft className="h-4 w-4" /> На главную
        </Link>
        <div className="flex gap-2">
          {props.fileUrl ? (
            <a href={props.fileUrl} download className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 px-3 text-[13px] text-white/80 hover:bg-white/[0.05]">
              <Download className="h-4 w-4" /> Скачать PDF
            </a>
          ) : (
            <button type="button" onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 px-3 text-[13px] text-white/80 hover:bg-white/[0.05]">
              <Printer className="h-4 w-4" /> Распечатать или сохранить PDF
            </button>
          )}
        </div>
      </div>

      <section className="rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-7 print:border-0 print:p-0">
        <div className="text-[12px] uppercase tracking-[0.14em] text-white/45">{props.brandName} · редакция от {formatDate(props.updatedAt)}</div>
        <h1 className="mt-1 text-[24px] font-semibold tracking-tight text-white sm:text-[28px]">{props.title}</h1>
        <h2 className="mt-5 text-[14px] font-semibold text-white">Главное простыми словами</h2>
        <ul className="mt-2 grid gap-1.5">
          {props.summary.map((line) => (
            <li key={line} className="flex gap-2 text-[14px] text-white/85">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /> {line}
            </li>
          ))}
        </ul>
      </section>

      {props.fileUrl ? (
        <iframe src={props.fileUrl} title={props.title} className="h-[78vh] w-full rounded-[22px] border border-white/[0.07] bg-white print:hidden" />
      ) : (
        <article className="rounded-[26px] bg-[#fbfaf7] px-6 py-8 text-[#1d1d22] shadow-[0_30px_80px_-50px_rgba(0,0,0,0.8)] sm:px-12 sm:py-12 print:shadow-none">
          <div className="whitespace-pre-wrap font-serif text-[15px] leading-[1.75]">{props.text}</div>
        </article>
      )}

      <section className="rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-7 print:border-0 print:p-0">
        {props.signed ? (
          <div className="flex items-center gap-3 text-[14px] text-white/85">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-400 text-black"><Check className="h-5 w-5" strokeWidth={3} /></span>
            <span>
              Подписано: <b className="text-white">{props.signedName}</b>, {formatDate(props.signedAt)}. Версия {props.version}.
            </span>
          </div>
        ) : (
          <div className="grid gap-3 print:hidden">
            <h2 className="text-[16px] font-semibold text-white">Подпись</h2>
            {error ? <p role="alert" className="text-[13px] text-rose-200">{error}</p> : null}
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <input
                value={signedName}
                onChange={(event) => setSignedName(event.target.value)}
                placeholder="Фамилия, имя и отчество"
                autoComplete="name"
                className="h-12 w-full rounded-2xl border-0 bg-white/[0.06] px-4 text-[14.5px] text-white outline-none placeholder:text-white/35 focus:ring-2 focus:ring-white/25"
              />
              <button
                type="button"
                onClick={sign}
                disabled={busy || !agree || signedName.trim().split(/\s+/u).length < 2}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--ux-accent)] px-6 text-[14px] font-semibold text-white disabled:opacity-50 transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Подписать договор
              </button>
            </div>
            <label className="flex items-start gap-2.5 text-[13px] text-white/65">
              <input type="checkbox" checked={agree} onChange={(event) => setAgree(event.target.checked)} className="mt-0.5 h-4 w-4 accent-white" />
              Я прочитал договор и согласен с ним. Вписанное имя — моя простая электронная подпись.
            </label>
          </div>
        )}
      </section>
    </div>
  );
}
