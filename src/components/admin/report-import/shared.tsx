"use client";

import * as React from "react";
import { Check, FileSpreadsheet, FileText, Loader2, Table2, Trash2, Upload, X } from "lucide-react";

import type { FinanceFileMeta } from "@/lib/finance-import-overview";
import { cn } from "@/lib/utils";

export type ImportKind = "catalog" | "finance";

export type ImportRow = {
  id: string;
  row_number: number;
  action: string;
  confidence_score: number;
  detected_match_rule?: string | null;
  error_message?: string | null;
  matched_release_id?: string | null;
  matched_track_id?: string | null;
  user_id?: string | null;
  gross_amount?: string | number | null;
  commission_amount?: string | number | null;
  commission_rate?: string | number | null;
  net_amount?: string | number | null;
  normalized_data?: Record<string, unknown> | null;
  raw_data?: Record<string, unknown> | null;
  matched_release?: { id: string; title?: string | null; upc?: string | null; performer?: string | null } | null;
  matched_track?: { id: string; title?: string | null; isrc?: string | null; index?: number | null } | null;
  user?: { id: string; name?: string | null; email?: string | null } | null;
};

export type ImportItem = {
  id: string;
  source_file_name: string;
  status: string;
  file_format: string;
  created_at: string;
  total_rows: number;
  matched_rows: number;
  update_rows: number;
  create_rows: number;
  /** Catalogue files: whether releases missing on the site will be created. */
  create_missing?: boolean;
  conflict_rows: number;
  skipped_rows: number;
  error_rows: number;
  gross_amount_total?: string | number | null;
  net_amount_total?: string | number | null;
  reportQuarter?: number | null;
  reportYear?: number | null;
  summary?: { commissionAlreadyDeducted?: boolean; fileMeta?: FinanceFileMeta | null } | null;
  auto_detected_map?: Record<string, string> | null;
  rows?: ImportRow[];
  conflicts?: Array<{ id: string; field_name: string; existing_value?: string | null; incoming_value?: string | null }>;
};

export const card = "rounded-2xl border border-white/[0.08] bg-[#15161d]/90";
export const primary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#7b61ff] px-4 py-2 text-[14px] font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[#8a52ff] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";
export const plain = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.12] px-4 py-2 text-[14px] text-white/80 transition-[color,transform] duration-150 hover:text-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";
export const field = "h-10 rounded-lg border border-white/[0.12] bg-black/25 px-3 text-[14px] text-white outline-none placeholder:text-white/35 focus:border-[#7b61ff]/60";

export function toNumber(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function money(value: unknown): string {
  return `${toNumber(value).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
}

export function count(value: unknown): string {
  return toNumber(value).toLocaleString("ru-RU");
}

/** The distributor rounds every line, so a small gap with the file's own total is normal. */
export function isRounding(difference: number, total: number): boolean {
  return Math.abs(difference) <= Math.max(1, Math.abs(total) * 0.001);
}

export function plural(value: number, one: string, few: string, many: string): string {
  const mod10 = value % 10;
  const mod100 = value % 100;
  const word = mod10 === 1 && mod100 !== 11 ? one : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : many;
  return `${count(value)} ${word}`;
}

export function when(value?: string | null): string {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = (await response.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
  if (!response.ok || !payload) throw new Error(payload?.error ?? "Не получилось. Попробуйте ещё раз.");
  return payload;
}

const STATUS: Record<string, { label: string; tone: string }> = {
  PREVIEW: { label: "Черновик", tone: "bg-white/[0.08] text-white/80" },
  CONFIRMED: { label: "Начислено", tone: "bg-emerald-400/[0.14] text-emerald-200" },
  ROLLED_BACK: { label: "Отменён", tone: "bg-amber-400/[0.14] text-amber-200" },
  FAILED: { label: "Ошибка", tone: "bg-rose-400/[0.14] text-rose-200" }
};

export function StatusBadge({ kind, status }: { kind: ImportKind; status: string }) {
  const item = STATUS[status] ?? { label: status, tone: STATUS.PREVIEW.tone };
  return (
    <span className={cn("inline-block shrink-0 rounded-md px-2 py-1 text-[12.5px]", item.tone)}>
      {kind === "catalog" && status === "CONFIRMED" ? "Применено" : item.label}
    </span>
  );
}

export type Step = { key: string; label: string; hint: string; state: "done" | "attention" | "todo" };

/** Numbered steps on a line, after Origin UI's stepper on 21st.dev. Every step opens at any moment. */
export function Stepper({ steps, current, onSelect }: { steps: Step[]; current: string; onSelect: (key: string) => void }) {
  return (
    <ol className="grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((step, index) => {
        const active = step.key === current;
        return (
          <li key={step.key} className="relative">
            {index > 0 ? (
              <span aria-hidden className={cn("absolute right-1/2 top-[17px] mr-[22px] h-0.5 w-[calc(100%-44px)] rounded-full", steps[index - 1].state === "done" ? "bg-[#7b61ff]" : "bg-white/[0.12]")} />
            ) : null}
            <button type="button" aria-current={active ? "step" : undefined} onClick={() => onSelect(step.key)} className="group flex w-full flex-col items-center gap-2 rounded-xl px-1 text-center outline-none">
              <span
                className={cn(
                  "grid h-9 w-9 place-items-center rounded-full text-[14px] font-semibold tabular-nums transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-white/70",
                  step.state === "attention" ? "bg-amber-400 text-[#1c1500]" : step.state === "done" ? "bg-[#7b61ff] text-white" : "bg-[#262833] text-white/75 group-hover:text-white",
                  active && "ring-2 ring-white/80 ring-offset-4 ring-offset-[#15161d]"
                )}
              >
                {step.state === "done" ? <Check className="h-4 w-4" /> : index + 1}
              </span>
              <span className="hidden sm:block">
                <span className={cn("block text-[14px] font-medium", active ? "text-white" : "text-white/70 group-hover:text-white")}>{step.label}</span>
                <span className={cn("mt-0.5 block text-[12.5px] tabular-nums", step.state === "attention" ? "text-amber-200" : "text-white/50")}>{step.hint}</span>
              </span>
              <span className="sr-only sm:hidden">{step.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

const ACCEPT = [".csv", ".tsv", ".xlsx", ".xls", ".ods", ".pdf"];

/** Drop area with stacked sheets, after extend-hq's File Upload on 21st.dev. */
export function FileDrop({ title, file, disabled, onFile, accept = ACCEPT, kinds = "Excel, CSV, ODS или PDF" }: { title: string; file: File | null; disabled: boolean; onFile: (file: File | null) => void; accept?: string[]; kinds?: string }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [over, setOver] = React.useState(false);
  const [wrong, setWrong] = React.useState(false);
  const take = (next: File | null | undefined) => {
    if (!next || disabled) return;
    const fits = accept.some((end) => next.name.toLowerCase().endsWith(end));
    setWrong(!fits);
    if (fits) onFile(next);
  };
  const picker = (
    <input ref={input} type="file" accept={accept.join(",")} className="hidden" aria-hidden tabIndex={-1} onChange={(event) => { take(event.target.files?.[0]); event.target.value = ""; }} />
  );

  if (file) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-white/[0.12] bg-black/20 px-4 py-3">
        {picker}
        <FileSpreadsheet className="h-6 w-6 shrink-0 text-[#a99bff]" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14.5px] font-medium text-white">{file.name}</p>
          <p className="text-[13px] text-white/55">{file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1).replace(".", ",")} МБ` : `${Math.max(1, Math.round(file.size / 1024))} КБ`}</p>
        </div>
        <button type="button" disabled={disabled} aria-label="Убрать файл" onClick={() => onFile(null)} className="grid h-10 w-10 place-items-center rounded-lg text-white/60 hover:text-white disabled:opacity-50"><X className="h-4 w-4" /></button>
      </div>
    );
  }

  return (
    <div
      onDragOver={(event) => { event.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); setOver(false); take(event.dataTransfer.files?.[0]); }}
    >
      {picker}
      <button
        type="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
        className={cn("group flex w-full flex-col items-center rounded-xl border border-dashed px-4 py-9 text-center outline-none transition-colors duration-150 focus-visible:border-[#7b61ff]", over ? "border-[#7b61ff] bg-[#7b61ff]/[0.1]" : "border-white/[0.18] bg-black/15 hover:border-white/35")}
      >
        <span aria-hidden className="relative mb-4 h-14 w-24">
          <span className={cn("absolute left-0 top-1.5 grid h-11 w-11 -rotate-6 place-items-center rounded-xl border border-white/[0.1] bg-[#1c1e27] text-white/45 transition-transform duration-200 ease-out motion-reduce:transition-none group-hover:-translate-x-1 group-hover:-rotate-12", over && "-translate-x-1 -rotate-12")}><FileText className="h-4 w-4" /></span>
          <span className={cn("absolute right-0 top-1.5 grid h-11 w-11 rotate-6 place-items-center rounded-xl border border-white/[0.1] bg-[#1c1e27] text-white/45 transition-transform duration-200 ease-out motion-reduce:transition-none group-hover:translate-x-1 group-hover:rotate-12", over && "translate-x-1 rotate-12")}><Table2 className="h-4 w-4" /></span>
          <span className="absolute left-1/2 top-0 grid h-12 w-12 -translate-x-1/2 place-items-center rounded-xl border border-white/[0.16] bg-[#2a2c38] text-white"><Upload className="h-5 w-5" /></span>
        </span>
        <span className="text-[16px] font-semibold text-white">{over ? "Отпускайте" : title}</span>
        <span className="mt-1 text-[13.5px] text-white/55">{kinds}</span>
      </button>
      {wrong ? <p role="alert" className="mt-2 text-[13.5px] text-rose-300">Такой файл не подойдёт: нужен {kinds}.</p> : null}
    </div>
  );
}

/** Uploaded files, newest first. */
export function ImportList({ kind, items, loading, opening, deleting, onOpen, onDelete }: {
  kind: ImportKind;
  items: ImportItem[];
  loading: boolean;
  opening: string | null;
  deleting: string | null;
  onOpen: (id: string) => void;
  onDelete: (item: ImportItem) => void;
}) {
  const [all, setAll] = React.useState(false);
  const shown = all ? items : items.slice(0, 12);
  return (
    <section className={cn(card, "overflow-hidden")}>
      <h2 className="px-5 pb-3 pt-5 text-[17px] font-semibold text-white">{kind === "finance" ? "Загруженные отчёты" : "Загруженные каталоги"}</h2>
      {items.length === 0 ? <p className="px-5 pb-6 text-[14px] text-white/55">{loading ? "Загружаем…" : "Пока ничего не загружали."}</p> : null}
      <ul>
        {shown.map((item) => (
          <li key={item.id} className="flex items-center border-t border-white/[0.06] hover:bg-white/[0.025]">
            <button type="button" disabled={opening !== null} onClick={() => onOpen(item.id)} className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 py-3.5 pl-5 text-left md:grid-cols-[minmax(0,1fr)_240px_110px]">
              <span className="min-w-0">
                <span className="block truncate text-[14.5px] font-medium text-white">{item.source_file_name}</span>
                <span className="block text-[13px] text-white/55">
                  {item.reportQuarter && item.reportYear ? `${item.reportQuarter} квартал ${item.reportYear} · ` : ""}загружен {when(item.created_at)}
                </span>
              </span>
              <span className="md:order-last md:justify-self-end">
                {opening === item.id ? <Loader2 className="h-4 w-4 animate-spin text-white/70" /> : <StatusBadge kind={kind} status={item.status} />}
              </span>
              <span className="col-span-2 text-[13px] tabular-nums text-white/60 md:col-span-1">
                {kind === "finance" ? (
                  <>
                    <span className="mr-2 text-[14.5px] font-medium text-white md:mr-0 md:block">артистам {money(item.net_amount_total)}</span>
                    {/* Once applied, the stored total holds only the money that found an artist. */}
                    {item.status === "PREVIEW" ? "всего в файле" : "вместе с комиссией"} {money(item.gross_amount_total)}
                  </>
                ) : (
                  `найдено ${count(item.matched_rows)} из ${count(item.total_rows)}`
                )}
              </span>
            </button>
            <button type="button" disabled={deleting !== null} aria-label={`Удалить ${item.source_file_name}`} title="Удалить" onClick={() => onDelete(item)} className="mx-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-white/45 hover:text-rose-300 disabled:opacity-50">
              {deleting === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            </button>
          </li>
        ))}
      </ul>
      {items.length > 12 ? (
        <button type="button" onClick={() => setAll(!all)} className="w-full border-t border-white/[0.06] px-5 py-3 text-left text-[14px] text-[#b9adff] hover:text-white">{all ? "Свернуть" : `Показать все (${items.length})`}</button>
      ) : null}
    </section>
  );
}
