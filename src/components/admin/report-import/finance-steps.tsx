"use client";

import * as React from "react";
import { ChevronDown, Search } from "lucide-react";

import { COMMISSION_BASIS_KEY, describeCommissionBasis, readCommissionBasis } from "@/lib/commission-basis";
import { FINANCE_CHECK_RULE, FINANCE_RULE_LABELS, type FinanceBreakdownItem, type FinanceFileMeta, type FinanceImportOverview } from "@/lib/finance-import-overview";
import { cn } from "@/lib/utils";

import { card, count, field, isRounding, money, plain, plural, toNumber, type ImportRow } from "./shared";

const COLUMN_LABELS: Record<string, string> = {
  upc: "UPC",
  isrc: "ISRC",
  internal_code: "Код GUT",
  title: "Название",
  artist: "Артист",
  label: "Лейбл",
  platform: "Площадка",
  usage_type: "Тип использования",
  usage_period: "Период",
  release_date: "Начало периода",
  end_date: "Конец периода",
  quantity: "Количество",
  royalty_author: "Авторские",
  royalty_related: "Смежные",
  royalty_total: "Сумма",
  gross_amount: "Сумма до комиссии",
  territory: "Территория",
  rights_type: "Тип прав",
  content_type: "Тип контента"
};

const more = "mt-3 text-[14px] text-[#b9adff] hover:text-white";

function Section({ title, hint, children, className }: { title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn(card, "p-5", className)}>
      <h2 className="text-[17px] font-semibold text-white">{title}</h2>
      {hint ? <p className="mt-1 max-w-[70ch] text-[14px] leading-relaxed text-white/60">{hint}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Breakdown({ items, total, limit = 6 }: { items: FinanceBreakdownItem[]; total: number; limit?: number }) {
  const [all, setAll] = React.useState(false);
  const max = items.reduce((top, item) => Math.max(top, item.amount), 0);
  return (
    <>
      <ul className="space-y-3">
        {(all ? items : items.slice(0, limit)).map((item) => (
          <li key={item.name}>
            <div className="flex items-baseline justify-between gap-3 text-[14px]">
              <span className="min-w-0 truncate text-white/85">{item.name}</span>
              <span className="shrink-0 tabular-nums text-white">
                {money(item.amount)}
                <span className="ml-2 text-[13px] text-white/50">{total > 0 ? Math.round((item.amount / total) * 100) : 0}%</span>
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
              <div className="h-full rounded-full bg-[#7b61ff]" style={{ width: `${max > 0 ? Math.max(1, (item.amount / max) * 100) : 0}%` }} />
            </div>
          </li>
        ))}
      </ul>
      {items.length > limit ? <button type="button" onClick={() => setAll(!all)} className={more}>{all ? "Свернуть" : `Показать все (${items.length})`}</button> : null}
    </>
  );
}

/** Step 1: how the file was read and whether its own total agrees. */
export function FileStep({ overview, meta, columns }: { overview: FinanceImportOverview; meta: FinanceFileMeta | null; columns: Record<string, string> | null }) {
  const found = Object.entries(columns ?? {});
  return (
    <div className="space-y-4">
      {meta?.notes?.length ? (
        <ul className="space-y-1.5 rounded-2xl border border-amber-400/25 bg-amber-500/[0.08] px-5 py-4 text-[14px] leading-relaxed text-amber-100">
          {meta.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      ) : null}
      <Section title="Сходится ли сумма" hint="Слева строка «Итого» из самого файла, рядом сумма всех строк, которые мы прочитали. Копейки разницы бывают из-за округления.">
        {overview.reconciliation.some((line) => line.fileTotal !== null) ? (
          <ul className="divide-y divide-white/[0.07]">
            {overview.reconciliation.map((line) => {
              const format = line.label === "Количество" ? count : money;
              const ok = line.difference !== null && Math.abs(line.difference) < 0.01;
              const rounding = !ok && line.label !== "Количество" && line.difference !== null && isRounding(line.difference, line.readTotal);
              return (
                <li key={line.label} className="grid grid-cols-2 gap-x-4 gap-y-1 py-3 text-[14px] tabular-nums sm:grid-cols-[120px_1fr_1fr_1fr]">
                  <span className="text-white/60">{line.label}</span>
                  <span className={cn("text-right sm:order-last", line.difference === null || rounding ? "text-white/60" : ok ? "text-emerald-300" : "text-amber-300")}>
                    {line.difference === null ? "сверить не с чем" : ok ? "сходится" : rounding ? `округление ${format(line.difference)}` : `разница ${format(line.difference)}`}
                  </span>
                  <span className="text-white/80"><span className="text-white/50">в файле </span>{line.fileTotal === null ? "—" : format(line.fileTotal)}</span>
                  <span className="text-right text-white sm:text-left"><span className="text-white/50">у нас </span>{format(line.readTotal)}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[14px] text-white/65">В файле нет строки «Итого», сверить не с чем. Мы насчитали {money(overview.totalAmount)}: сравните с суммой от дистрибьютора.</p>
        )}
      </Section>

      <Section title="Как прочитали файл" hint="Проверьте, что сумма, название и код взяты из правильных колонок.">
        <div className="flex flex-wrap gap-2">
          {found.map(([canonical, header]) => (
            <span key={canonical} className="rounded-lg bg-black/25 px-3 py-2 text-[13.5px] text-white">
              {COLUMN_LABELS[canonical] ?? canonical}
              <span className="text-white/50"> из «{header}»</span>
            </span>
          ))}
        </div>
        <p className="mt-4 text-[14px] text-white/60">
          {plural(overview.sourceRows, "строка", "строки", "строк")}, {plural(overview.quantity, "прослушивание", "прослушивания", "прослушиваний")}
          {meta?.preamble?.length ? `. ${meta.preamble.map((item) => `${item.label}: ${item.value || "—"}`).join(". ")}` : ""}
        </p>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="По площадкам"><Breakdown items={overview.byPlatform} total={overview.totalAmount} /></Section>
        <Section title="По месяцам"><Breakdown items={overview.byPeriod} total={overview.totalAmount} limit={12} /></Section>
      </div>
    </div>
  );
}

const RULE_NOTE: Record<string, string> = {
  FINANCIAL_CODE: "Номер GUT и название или UPC совпали",
  FINANCIAL_UPC: "UPC в отчёте такой же, как у релиза",
  FINANCIAL_ISRC: "ISRC трека совпал",
  FINANCIAL_TITLE_ARTIST: "Кодов в строке нет, совпали название и артист",
  FINANCIAL_CONFIRMED: "Вы сами подтвердили релиз",
  FINANCIAL_CODE_CHECK: "Номер GUT спорит с названием или UPC"
};

/** Step 2: what tied the rows to releases, and what was not found. */
export function MatchStep({ overview, checkRowIds, onCheck }: { overview: FinanceImportOverview; checkRowIds: Set<string>; onCheck: () => void }) {
  const [all, setAll] = React.useState(false);
  const lost = overview.unmatchedItems.filter((item) => !checkRowIds.has(item.key));
  const tied = overview.byRule.filter((rule) => RULE_NOTE[rule.rule]);
  const lostAmount = lost.reduce((sum, item) => sum + item.amount, 0);
  return (
    <div className="space-y-4">
      {tied.length > 0 ? <Section title="По какому признаку нашли релизы">
        <ul className="divide-y divide-white/[0.07]">
          {tied.map((rule) => (
            <li key={rule.rule} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-3">
              <span className="min-w-0">
                <span className="block text-[14.5px] font-medium text-white">{rule.label}</span>
                <span className="block text-[13.5px] text-white/55">{RULE_NOTE[rule.rule]}</span>
              </span>
              <span className="text-right tabular-nums">
                <span className="block text-[14.5px] text-white">{money(rule.amount)}</span>
                <span className="block text-[13px] text-white/55">{plural(rule.groups, "позиция", "позиции", "позиций")}</span>
              </span>
              {rule.rule === FINANCE_CHECK_RULE ? <button type="button" onClick={onCheck} className="col-span-2 mt-1 justify-self-start text-[14px] text-amber-200 hover:text-white">Перейти к подтверждению</button> : null}
            </li>
          ))}
        </ul>
      </Section> : null}

      {lost.length > 0 ? (
        <Section title={`Не нашли: ${count(lost.length)} на ${money(lostAmount)}`} hint="Эти деньги никому не уйдут, а останутся в «Нераспределённом». Когда релиз появится на сайте, их можно начислить оттуда.">
          <ul className="divide-y divide-white/[0.07]">
            {(all ? lost : lost.slice(0, 15)).map((item) => (
              <li key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 py-3 text-[14px]">
                <span className="min-w-0 break-words text-white">{item.artist} — {item.title}</span>
                <span className="tabular-nums text-white">{money(item.amount)}</span>
                <span className="col-span-2 text-[13.5px] text-white/55"><span className="font-mono">{item.identifier}</span> · {item.reason}</span>
              </li>
            ))}
          </ul>
          {lost.length > 15 ? <button type="button" onClick={() => setAll(!all)} className={more}>{all ? "Свернуть" : `Показать все (${lost.length})`}</button> : null}
        </Section>
      ) : (
        <p className={cn(card, "p-5 text-[14.5px] text-white/75")}>{checkRowIds.size > 0 ? "Остальные строки нашли свой релиз." : "Все строки нашли свой релиз."}</p>
      )}
    </div>
  );
}

export type DoubtfulRow = { row: ImportRow; reason: string; label: string };

/** Step 3: the admin compares the names and agrees with the suggested release. */
export function CheckStep({ items, editable, busy, onConfirm }: { items: DoubtfulRow[]; editable: boolean; busy: string | null; onConfirm: (rowId: string) => void }) {
  if (items.length === 0) return <p className={cn(card, "p-5 text-[14.5px] text-white/75")}>Подтверждать нечего: спорных строк нет.</p>;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return (
    <Section title="Это тот же трек?" hint="Номер GUT нашёлся, но название или UPC в отчёте другие. Если это один и тот же трек, подтвердите. Если нет, ничего не нажимайте: деньги останутся в «Нераспределённом».">
      <ul className="space-y-3">
        {items.map(({ row, reason, label }) => (
          <li key={row.id} className="rounded-xl border border-amber-400/25 bg-amber-500/[0.05] p-4">
            <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
              <div className="min-w-0">
                <p className="text-[13px] text-white/55">В отчёте</p>
                <p className="break-words text-[15px] font-medium text-white">«{text(row.normalized_data?.title) || "без названия"}» — {text(row.normalized_data?.artist) || "без артиста"}</p>
                <p className="mt-0.5 text-[13.5px] text-white/60"><span className="font-mono">{[text(row.normalized_data?.internal_code), text(row.normalized_data?.upc)].filter(Boolean).join(" · ")}</span></p>
              </div>
              <div className="min-w-0">
                <p className="text-[13px] text-white/55">На сайте</p>
                <p className="break-words text-[15px] font-medium text-white">{label}</p>
              </div>
            </div>
            <p className="mt-3 text-[13.5px] leading-relaxed text-amber-200">{reason}</p>
            {editable ? <button type="button" disabled={busy !== null} onClick={() => onConfirm(row.id)} className={cn(plain, "mt-3 border-amber-300/40 text-white")}>{busy === row.id ? "Сохраняем…" : `Да, тот же трек: ${money(row.gross_amount)}`}</button> : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export type ArtistShare = { userId: string; name: string; email: string; rows: ImportRow[]; releases: number; gross: number; net: number };

function basisText(row: ImportRow): string {
  const basis = readCommissionBasis(row.normalized_data?.[COMMISSION_BASIS_KEY]);
  return basis ? describeCommissionBasis(basis) : "основание не записано";
}

/** Step 4: who gets how much; the amount of any track can be corrected by hand. */
export function ArtistsStep({ artists, editable, edits, shareOf, onEdit }: {
  artists: ArtistShare[];
  editable: boolean;
  edits: Record<string, string>;
  shareOf: (row: ImportRow) => { gross: number; net: number };
  onEdit: (rowId: string, value: string) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState<string | null>(null);
  const [shown, setShown] = React.useState(50);
  const wanted = query.trim().toLowerCase();
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const found = wanted
    ? artists.filter((artist) => [artist.name, artist.email, ...artist.rows.flatMap((row) => [row.matched_release?.title, row.matched_track?.title, text(row.normalized_data?.internal_code), text(row.normalized_data?.upc)])].some((value) => value?.toLowerCase().includes(wanted)))
    : artists;

  if (artists.length === 0) return <p className={cn(card, "p-5 text-[14.5px] text-white/75")}>Пока начислять некому: ни одна строка не нашла артиста.</p>;
  return (
    <section className={cn(card, "overflow-hidden")}>
      <div className="flex flex-wrap items-end justify-between gap-3 p-5">
        <div className="min-w-0 flex-1 basis-[300px]">
          <h2 className="text-[17px] font-semibold text-white">Кому сколько</h2>
          <p className="mt-1 text-[14px] text-white/60">Нажмите на артиста, чтобы увидеть треки{editable ? " и поправить сумму" : ""}.</p>
        </div>
        <label className="relative w-full sm:w-[280px]">
          <span className="sr-only">Поиск</span>
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-white/45" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Артист, релиз, GUT или UPC" className={cn(field, "w-full pl-9")} />
        </label>
      </div>
      {found.length === 0 ? <p className="border-t border-white/[0.06] px-5 py-5 text-[14px] text-white/60">Никого не нашли.</p> : null}
      <ul>
        {found.slice(0, shown).map((artist) => {
          const opened = open === artist.userId;
          return (
            <li key={artist.userId} className="border-t border-white/[0.06]">
              <button type="button" aria-expanded={opened} onClick={() => setOpen(opened ? null : artist.userId)} className="grid w-full grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-x-4 px-5 py-3.5 text-left hover:bg-white/[0.025] md:grid-cols-[minmax(0,1fr)_110px_170px_150px_16px]">
                <span className="min-w-0">
                  <span className="block truncate text-[14.5px] font-medium text-white">{artist.name || artist.email}</span>
                  {artist.name && artist.email ? <span className="block truncate text-[13px] text-white/50">{artist.email}</span> : null}
                </span>
                <span className="hidden text-[13.5px] text-white/60 md:block">{plural(artist.releases, "релиз", "релиза", "релизов")}</span>
                <span className="hidden text-right text-[13.5px] tabular-nums text-white/60 md:block">комиссия {money(artist.gross - artist.net)}</span>
                <span className="text-right text-[15px] font-semibold tabular-nums text-emerald-300">{money(artist.net)}</span>
                <ChevronDown className={cn("h-4 w-4 text-white/45 transition-transform duration-150", opened && "rotate-180")} />
              </button>
              {opened ? (
                <ul className="mx-3 mb-3 rounded-xl bg-black/20 sm:mx-5">
                  {artist.rows.map((row) => {
                    const share = shareOf(row);
                    const release = row.matched_release?.title?.trim() || text(row.normalized_data?.title) || "Без названия";
                    const track = row.matched_track?.title?.trim() || text(row.normalized_data?.title);
                    const rate = edits[row.id] === undefined && row.commission_rate != null ? Math.round(toNumber(row.commission_rate) * 1000) / 10 : share.gross > 0 ? Math.round(((share.gross - share.net) / share.gross) * 1000) / 10 : 0;
                    return (
                      <li key={row.id} className="grid gap-x-4 gap-y-2 border-t border-white/[0.05] px-4 py-3 first:border-t-0 md:grid-cols-[minmax(0,1fr)_230px_140px] md:items-center">
                        <span className="min-w-0">
                          <span className="block break-words text-[14px] text-white">{track && track !== release ? `${track} · ${release}` : release}</span>
                          <span className="block break-words text-[13px] text-white/50">
                            <span className="font-mono">{[text(row.normalized_data?.internal_code), text(row.normalized_data?.upc) || row.matched_release?.upc].filter(Boolean).join(" · ")}</span>
                            {row.detected_match_rule ? ` · ${(FINANCE_RULE_LABELS[row.detected_match_rule] ?? row.detected_match_rule).toLowerCase().replace("upc", "UPC").replace("isrc", "ISRC").replace("gut", "GUT")}` : ""}
                          </span>
                        </span>
                        <span className="text-[13px] tabular-nums text-white/60">
                          {money(share.gross)}, комиссия {String(rate).replace(".", ",")}%
                          <span className="block text-white/45">{basisText(row)}</span>
                        </span>
                        {editable ? (
                          <label className="flex items-center gap-2 md:justify-end">
                            <span className="text-[13px] text-white/55 md:sr-only">Артисту</span>
                            <input inputMode="decimal" value={edits[row.id] ?? String(toNumber(row.net_amount)).replace(".", ",")} onChange={(event) => onEdit(row.id, event.target.value)} className={cn(field, "w-[110px] text-right tabular-nums text-emerald-300")} />
                            <span className="text-[14px] text-white/55">₽</span>
                          </label>
                        ) : (
                          <span className="text-[14px] font-medium tabular-nums text-emerald-300 md:text-right">{money(share.net)}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {found.length > shown ? <button type="button" onClick={() => setShown(shown + 50)} className="w-full border-t border-white/[0.06] px-5 py-3 text-left text-[14px] text-[#b9adff] hover:text-white">Показать ещё (осталось {count(found.length - shown)})</button> : null}
    </section>
  );
}
