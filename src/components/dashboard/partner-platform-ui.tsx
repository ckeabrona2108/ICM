"use client";

import * as React from "react";
import { CheckCircle2, Copy } from "lucide-react";

/** Shared pieces of the label's admin («Моя платформа»). */
export const cardClass = "rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-7";
export const inputClass =
  "h-12 w-full rounded-2xl border-0 bg-white/[0.05] px-4 text-[14.5px] text-white outline-none placeholder:text-white/30 focus:ring-2 focus:ring-white/25";
export const textareaClass =
  "min-h-[110px] w-full rounded-2xl border-0 bg-white/[0.05] px-4 py-3 text-[14px] leading-relaxed text-white outline-none placeholder:text-white/30 focus:ring-2 focus:ring-white/25";
export const primaryButton =
  "inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-[var(--ux-accent)] px-5 text-[14px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]";
export const ghostButton =
  "inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-white/10 px-4 text-[13.5px] text-white/80 transition hover:bg-white/[0.05] disabled:cursor-not-allowed disabled:opacity-50";
export const labelClass = "grid gap-1.5 text-[12px] font-medium uppercase tracking-[0.14em] text-white/45";
export const fieldText = "normal-case tracking-normal";

export function formatDate(value: string | null, withTime = false): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ru-RU", withTime ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "long", year: "numeric" }).format(new Date(value));
}

export const rub = (value: number) => `${value.toLocaleString("ru-RU", { maximumFractionDigits: 2 })} ₽`;

export async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  }).catch(() => null);
  const data = ((await response?.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return { ok: Boolean(response?.ok), data };
}

export function errorText(data: Record<string, unknown>, fallback: string): string {
  return typeof data.error === "string" ? data.error : fallback;
}

/** Uploads one file to the label's media; returns its address. */
export async function uploadPlatformFile(file: File, options: { receipt?: boolean } = {}): Promise<string> {
  const type = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
  const response = await fetch(options.receipt ? "/api/partner/platform/media?receipt=1" : "/api/partner/platform/media", { method: "POST", headers: { "Content-Type": type }, body: file }).catch(() => null);
  const data = (await response?.json().catch(() => null)) as { url?: string; error?: string } | null;
  if (!response?.ok || !data?.url) throw new Error(data?.error ?? "Не удалось загрузить файл.");
  return data.url;
}

export function Notice({ tone, children }: { tone: "ok" | "error" | "warn" | "info"; children: React.ReactNode }) {
  const cls =
    tone === "ok"
      ? "border-emerald-300/25 bg-emerald-300/[0.08] text-emerald-100"
      : tone === "warn"
        ? "border-[color-mix(in_srgb,var(--ux-accent)_40%,transparent)] bg-[color-mix(in_srgb,var(--ux-accent)_12%,transparent)] text-white/85"
        : tone === "info"
          ? "border-white/10 bg-white/[0.04] text-white/75"
          : "border-rose-400/25 bg-rose-500/10 text-rose-100";
  return <div role={tone === "error" ? "alert" : undefined} className={`rounded-2xl border px-4 py-3 text-[13.5px] ${cls}`}>{children}</div>;
}

export function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-xl bg-black/30 px-3 py-2.5 text-[12.5px] text-white/85">{value}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 text-white/70 hover:bg-white/[0.05]"
        aria-label="Скопировать"
      >
        {copied ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
      </button>
    </div>
  );
}

/** A small tabbed switch inside a section. */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: Array<{ id: T; label: string }>; onChange: (next: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5 rounded-2xl border border-white/[0.07] bg-black/20 p-1">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onChange(option.id)}
          className={`h-9 rounded-xl px-3.5 text-[13px] font-medium transition-colors ${value === option.id ? "bg-white/[0.1] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]" : "text-white/65 hover:bg-white/[0.06]"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
