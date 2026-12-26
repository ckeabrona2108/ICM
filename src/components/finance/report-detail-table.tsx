"use client";

import { formatRubCurrency } from "@/lib/currency-format";
import { reportDateLabel, usageTypeLabel } from "@/lib/report-line-amounts";
import * as React from "react";

import { PlatformIcon } from "@/components/analytics/analytics-ui";
import { ReleaseCover } from "@/components/releases/release-covers";
import { releaseShareTone } from "@/components/releases/release-share-badge";
import { resolveNetReportRightsAmounts } from "@/lib/finance-client";
import type { ReleaseSharePercent } from "@/lib/release-share";

type ReportDetailItem = {
  id?: string;
  platformName?: string | null;
  upc?: string | null;
  releaseTitle?: string | null;
  amount: number;
  artistName?: string | null;
  labelName?: string | null;
  usagePeriod?: string | null;
  rightsType?: string | null;
  territory?: string | null;
  contentType?: string | null;
  usageType?: string | null;
  albumTitle?: string | null;
  lyricsAuthor?: string | null;
  musicAuthor?: string | null;
  isrc?: string | null;
  licenseeCode?: string | null;
  quantity?: number | null;
  streams?: number | null;
  paidStreams?: number | null;
  authorRightsShare?: number | null;
  relatedRightsShare?: number | null;
  authorAmount?: number | null;
  relatedAmount?: number | null;
  sharePercent?: ReleaseSharePercent | null;
  periodStart?: string | null;
  periodEnd?: string | null;
};

type DetailColumn = {
  label: string;
  value: (item: ReportDetailItem) => unknown;
  format?: "currency" | "date" | "number";
  align?: "right";
  className?: string;
  render?: (item: ReportDetailItem) => React.ReactNode;
  /** Shown only when every line has a value (a half-filled column would hint at the rest). */
  requireAll?: boolean;
};

function hasValue(value: unknown): boolean {
  return value !== null && value !== undefined && value !== "";
}

function formatValue(value: unknown, format?: DetailColumn["format"]): string {
  if (!hasValue(value)) return "";

  if (format === "currency" && typeof value === "number" && Number.isFinite(value)) {
    return formatRubCurrency(value);
  }
  if (format === "number" && typeof value === "number" && Number.isFinite(value)) {
    return value.toLocaleString("ru-RU");
  }
  if (format === "date" && typeof value === "string") {
    return reportDateLabel(value);
  }

  return String(value);
}

const detailColumns: DetailColumn[] = [
  { label: "Название трека", value: (item) => item.releaseTitle, className: "max-w-[240px] break-words font-semibold text-white", render: (item) => <span className="flex items-center gap-2.5"><ReleaseCover upc={item.upc} title={item.albumTitle} track={item.releaseTitle} className="size-9 rounded-lg" />{item.releaseTitle}</span> },
  { label: "Исполнитель", value: (item) => item.artistName, className: "max-w-[180px] break-words" },
  { label: "Релиз", value: (item) => item.albumTitle, className: "max-w-[220px] break-words" },
  { label: "Лейбл", value: (item) => item.labelName, className: "max-w-[180px] break-words" },
  { label: "Площадка", value: (item) => item.platformName, className: "max-w-[190px] break-words", render: (item) => <span className="flex items-center gap-2.5">{item.platformName ? <PlatformIcon platform={item.platformName} /> : null}{item.platformName}</span> },
  { label: "Вид использования", value: (item) => usageTypeLabel(item.usageType) },
  { label: "Период использования", value: (item) => item.usagePeriod, className: "text-white/[0.58]" },
  { label: "Тип прав", value: (item) => item.rightsType },
  { label: "Территория", value: (item) => item.territory },
  { label: "Тип контента", value: (item) => item.contentType },
  { label: "Автор слов", value: (item) => item.lyricsAuthor },
  { label: "Автор музыки", value: (item) => item.musicAuthor },
  { label: "Доля авторских прав", value: (item) => item.authorRightsShare, format: "number", align: "right" },
  { label: "Доля смежных прав", value: (item) => item.relatedRightsShare, format: "number", align: "right" },
  { label: "ISRC", value: (item) => item.isrc, className: "text-white/[0.54]" },
  { label: "UPC", value: (item) => item.upc, className: "text-white/[0.54]" },
  { label: "Период начала", value: (item) => item.periodStart, format: "date", className: "text-white/[0.58]" },
  { label: "Период окончания", value: (item) => item.periodEnd, format: "date", className: "text-white/[0.58]" },
  { label: "Кол-во", value: (item) => item.quantity, format: "number", align: "right" },
  { label: "Все прослушивания", value: (item) => item.streams, format: "number", align: "right" },
  { label: "Прослушивания >30 сек.", value: (item) => item.paidStreams, format: "number", align: "right" },
  {
    label: "Авторские права",
    value: (item) => resolveNetReportRightsAmounts(item).authorAmount,
    format: "currency",
    align: "right",
    className: "font-semibold text-white/[0.78]"
  },
  {
    label: "Смежные права",
    value: (item) => resolveNetReportRightsAmounts(item).relatedAmount,
    format: "currency",
    align: "right",
    className: "font-semibold text-white/[0.78]"
  },
  {
    label: "Ваша доля",
    value: (item) => item.sharePercent,
    align: "right",
    requireAll: true,
    render: (item) =>
      item.sharePercent ? (
        <span
          className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold ${releaseShareTone(item.sharePercent)}`}
        >
          {item.sharePercent}%
        </span>
      ) : null
  },
  { label: "К начислению", value: (item) => item.amount, format: "currency", align: "right", className: "font-semibold text-emerald-300" },
  { label: "Код лицензиара", value: (item) => item.licenseeCode, className: "text-white/[0.54]" }
];

export function ReportDetailTable({ items }: { items: ReportDetailItem[] }) {
  const visibleColumns = detailColumns.filter((column) =>
    column.requireAll
      ? items.length > 0 && items.every((item) => hasValue(column.value(item)))
      : items.some((item) => hasValue(column.value(item)))
  );

  // A text column right after a number starts where the number ends: it needs its own air.
  const gap = (index: number) =>
    index > 0 && visibleColumns[index].align !== "right" && visibleColumns[index - 1].align === "right" ? "pl-10" : "pl-3.5";

  return (
    // Scrolls inside its own box (both ways) with a sticky header, so long reports stay readable.
    <div className="mt-3 max-h-[460px] overflow-auto rounded-2xl border border-white/[0.07] bg-black/20">
      <table className="w-full text-left text-[13px]" style={{ minWidth: `${Math.max(960, visibleColumns.length * 150)}px` }}>
        <thead className="sticky top-0 z-[1] bg-[#1f1f20] text-[12px] text-white/60">
          <tr>
            {visibleColumns.map((column, columnIndex) => (
              <th
                key={column.label}
                className={`whitespace-nowrap border-b border-white/[0.07] pr-3.5 py-3 font-semibold ${gap(columnIndex)} ${column.align === "right" ? "text-right" : ""}`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05]">
          {items.map((item, index) => (
            <tr key={item.id ?? `report-line-${index}`} className="text-white/75 transition-colors hover:bg-white/[0.03]">
              {visibleColumns.map((column, columnIndex) => (
                <td
                  key={column.label}
                  className={`${gap(columnIndex)} pr-3.5 py-3 ${column.align === "right" ? "text-right tabular-nums" : ""} ${column.className ?? ""}`}
                >
                  {column.render ? column.render(item) : formatValue(column.value(item), column.format)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
