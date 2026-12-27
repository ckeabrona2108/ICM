"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

import { card, count, primary, plain, type ImportItem } from "./shared";

const ACTION: Record<string, string> = {
  MATCH: "Совпал",
  UPDATE: "Обновим",
  CREATE: "Создадим",
  CONFLICT: "Расхождение",
  SKIP: "Пропустим",
  ERROR: "Ошибка",
  NEEDS_REVIEW: "Проверить"
};
const RULE: Record<string, string> = {
  UPC: "по UPC",
  UPC_TITLE: "по UPC и названию",
  UPC_TRACK_NUMBER: "по UPC и номеру трека",
  ISRC: "по ISRC",
  TITLE_ARTIST: "по названию и артисту",
  FUZZY_TITLE_ARTIST: "по похожему названию"
};
const PAGE = 100;

export function CatalogImportView({ item, busy, onAction }: { item: ImportItem; busy: "apply" | "rollback" | null; onAction: (action: "apply" | "rollback") => void }) {
  const [shown, setShown] = React.useState(PAGE);
  const rows = item.rows ?? [];
  const conflicts = item.conflicts ?? [];
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  return (
    <div className="space-y-4">
      <section className={cn(card, "p-5")}>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Всего строк", item.total_rows],
            ["Совпало", item.matched_rows],
            ["Обновим", item.update_rows],
            [item.create_missing ? "Создадим" : "Нет на сайте", item.create_rows],
            ["Расхождений", item.conflict_rows],
            ["Ошибок", item.error_rows]
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-[13px] text-white/55">{label}</dt>
              <dd className="mt-0.5 text-[20px] font-semibold tabular-nums text-white">{count(value)}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 flex flex-wrap gap-2">
          {item.status !== "CONFIRMED" ? <button type="button" disabled={busy !== null} onClick={() => onAction("apply")} className={primary}>{busy === "apply" ? "Применяем…" : "Применить к каталогу"}</button> : null}
          {item.status === "CONFIRMED" ? <button type="button" disabled={busy !== null} onClick={() => onAction("rollback")} className={plain}>{busy === "rollback" ? "Отменяем…" : "Отменить изменения"}</button> : null}
        </div>
      </section>

      {conflicts.length > 0 ? (
        <section className={cn(card, "p-5")}>
          <h2 className="text-[17px] font-semibold text-white">В файле не так, как на сайте</h2>
          <ul className="mt-3 divide-y divide-white/[0.07]">
            {conflicts.slice(0, 20).map((conflict) => (
              <li key={conflict.id} className="grid gap-1 py-3 text-[14px] text-white/75 sm:grid-cols-[160px_1fr_1fr]">
                <span className="font-medium text-white">{conflict.field_name}</span>
                <span>На сайте: {conflict.existing_value ?? "—"}</span>
                <span>В файле: {conflict.incoming_value ?? "—"}</span>
              </li>
            ))}
          </ul>
          {conflicts.length > 20 ? <p className="mt-2 text-[13px] text-white/55">Показаны первые 20 из {count(conflicts.length)}.</p> : null}
        </section>
      ) : null}

      <section className={cn(card, "overflow-hidden")}>
        <h2 className="px-5 pb-3 pt-5 text-[17px] font-semibold text-white">Строки файла</h2>
        <ul>
          {rows.slice(0, shown).map((row) => {
            const title = row.matched_release?.title ?? text(row.normalized_data?.title) ?? "Без названия";
            return (
              <li key={row.id} className="grid gap-x-4 gap-y-1 border-t border-white/[0.06] px-5 py-3 text-[14px] sm:grid-cols-[40px_minmax(0,1fr)_minmax(0,220px)]">
                <span className="text-[13px] tabular-nums text-white/45">{row.row_number}</span>
                <span className="min-w-0">
                  <span className="block truncate text-white">{title}</span>
                  <span className="block truncate text-[13px] text-white/55">{[text(row.normalized_data?.artist), text(row.normalized_data?.upc)].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="text-white/75">
                  {row.action === "CREATE" && !item.create_missing ? "Нет на сайте, пропустим" : (ACTION[row.action] ?? row.action)}{row.detected_match_rule && RULE[row.detected_match_rule] ? `, ${RULE[row.detected_match_rule]}` : ""}
                  {row.error_message ? <span className="block text-[13px] text-rose-300">{row.error_message}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
        {rows.length > shown ? <button type="button" onClick={() => setShown(shown + PAGE)} className="w-full border-t border-white/[0.06] px-5 py-3 text-left text-[14px] text-[#b9adff] hover:text-white">Показать ещё (осталось {count(rows.length - shown)})</button> : null}
      </section>
    </div>
  );
}
