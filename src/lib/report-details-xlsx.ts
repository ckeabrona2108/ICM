import { DOCUMENT_LOGO_RATIO } from "@/lib/document-logo";
import { withNetReportRights } from "@/lib/finance-client";
import { reconcileReportItems, reportDateIso, reportDateLabel, usageTypeLabel } from "@/lib/report-line-amounts";
import type { UserReportItem, UserReportLineItem } from "@/lib/report-service";
import { periodDate, rollupReport } from "@/lib/report-statement-pdf";
import { breakdownByTracks, tracksWord } from "@/lib/report-track-breakdown";
import { columnLetter, excelDay, writeXlsx, type XlsxCell, type XlsxSheet, type XlsxStyle } from "@/lib/xlsx-writer";

/**
 * The artist's line-by-line report as he may see and download it: the columns of the distributor's
 * file, UPC in place of its code, and only his own money. Every sum adds up to what was credited.
 */

type DetailReport = Pick<UserReportItem, "quarterLabel" | "amount" | "periodStart" | "periodEnd" | "items">;
type DetailKind = "text" | "count" | "money" | "date";
export type ReportDetailColumn = { label: string; kind: DetailKind; width: number; value: (item: UserReportLineItem) => string | number | null | undefined };

const NO_PLATFORM = "Без площадки";

const COLUMNS: ReportDetailColumn[] = [
  { label: "UPC", kind: "text", width: 17, value: (item) => item.upc },
  { label: "Название", kind: "text", width: 32, value: (item) => item.releaseTitle },
  { label: "Исполнитель", kind: "text", width: 26, value: (item) => item.artistName },
  { label: "Релиз", kind: "text", width: 26, value: (item) => item.albumTitle },
  { label: "Лейбл", kind: "text", width: 20, value: (item) => item.labelName },
  { label: "ISRC", kind: "text", width: 16, value: (item) => item.isrc },
  { label: "Площадка", kind: "text", width: 24, value: (item) => (item.platformName === NO_PLATFORM ? null : item.platformName) },
  { label: "Вид использования", kind: "text", width: 20, value: (item) => usageTypeLabel(item.usageType) },
  { label: "Тип контента", kind: "text", width: 16, value: (item) => item.contentType },
  { label: "Тип прав", kind: "text", width: 16, value: (item) => item.rightsType },
  { label: "Территория", kind: "text", width: 16, value: (item) => item.territory },
  { label: "Автор слов", kind: "text", width: 24, value: (item) => item.lyricsAuthor },
  { label: "Автор музыки", kind: "text", width: 24, value: (item) => item.musicAuthor },
  { label: "Период использования", kind: "text", width: 16, value: (item) => (item.usagePeriod ? reportDateLabel(item.usagePeriod) : null) },
  { label: "Начало периода", kind: "date", width: 13, value: (item) => item.periodStart },
  { label: "Конец периода", kind: "date", width: 13, value: (item) => item.periodEnd },
  { label: "Количество", kind: "count", width: 13, value: (item) => item.quantity },
  { label: "Все прослушивания", kind: "count", width: 16, value: (item) => item.streams },
  { label: "Прослушивания больше 30 секунд", kind: "count", width: 18, value: (item) => item.paidStreams },
  { label: "Авторские права", kind: "money", width: 14, value: (item) => item.authorAmount },
  { label: "Смежные права", kind: "money", width: 14, value: (item) => item.relatedAmount },
  { label: "Ваше вознаграждение", kind: "money", width: 18, value: (item) => item.amount }
];

/** The lines the artist sees: net of everything, adding up to the credited amount. */
export function artistReportItems(report: DetailReport): UserReportLineItem[] {
  return reconcileReportItems(report.items, report.amount).map(withNetReportRights);
}

/** Columns that hold something in at least one line. */
export function reportDetailColumns(items: UserReportLineItem[]): ReportDetailColumn[] {
  return COLUMNS.filter((column) => items.some((item) => {
    const value = column.value(item);
    return value !== null && value !== undefined && value !== "";
  }));
}

/** A cell as text, for the page the artist opens in the browser. */
export function reportDetailText(column: ReportDetailColumn, item: UserReportLineItem): string {
  const value = column.value(item);
  if (value === null || value === undefined || value === "") return "—";
  if (column.kind === "date") return reportDateLabel(String(value));
  if (column.kind === "money") return Number(value).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (column.kind === "count") return Number(value).toLocaleString("ru-RU");
  return String(value);
}

const text = (value: string, style: XlsxCell["style"] = "text"): XlsxCell => ({ value, style });
const sum = (values: number[]) => Math.round(values.reduce((total, value) => total + value * 100, 0)) / 100;

function detailCell(column: ReportDetailColumn, item: UserReportLineItem): XlsxCell {
  const value = column.value(item);
  const empty = value === null || value === undefined || value === "";
  if (column.kind === "count" || column.kind === "money") return { value: empty ? null : Number(value), style: column.kind };
  if (empty) return text("");
  if (column.kind === "date") {
    const iso = reportDateIso(String(value));
    return iso ? { value: excelDay(iso), style: "date" } : text(String(value));
  }
  return text(String(value));
}

function detailSheet(reports: Array<{ report: DetailReport; items: UserReportLineItem[] }>, title: string): XlsxSheet {
  const all = reports.flatMap(({ items }) => items);
  const columns = reportDetailColumns(all);
  const many = reports.length > 1;
  const lead = many ? 1 : 0;
  const rows: XlsxCell[][] = [];
  for (const { report, items } of reports) {
    for (const item of items) rows.push([...(many ? [text(report.quarterLabel)] : []), ...columns.map((column) => detailCell(column, item))]);
  }
  const firstRow = 4;
  const lastRow = firstRow + rows.length - 1;
  const totals: XlsxCell[] = columns.map((column, index) => {
    if (column.kind !== "count" && column.kind !== "money") return text(index === 0 && !many ? "Итого" : "", "totalText");
    const letter = columnLetter(index + lead);
    return {
      value: sum(all.map((item) => Number(column.value(item) ?? 0))),
      style: column.kind === "count" ? "totalCount" : "totalMoney",
      // Counts only the lines left by the filter.
      formula: `SUBTOTAL(109,${letter}${firstRow}:${letter}${lastRow})`
    };
  });
  const numeric = (column: ReportDetailColumn) => column.kind === "count" || column.kind === "money";
  return {
    name: "Детализация",
    widths: [...(many ? [17] : []), ...columns.map((column) => column.width)],
    frozenRows: 3,
    filterRow: 3,
    rows: [
      [text(title, "title")],
      [...(many ? [text("Итого", "totalText")] : []), ...totals],
      [...(many ? [text("Квартал", "header")] : []), ...columns.map((column) => text(column.label, numeric(column) ? "headerRight" : "header"))],
      ...rows
    ]
  };
}

/** Release, its tracks, and under each track where and when it was played. Folds with +/−. */
function trackSheet(reports: Array<{ report: DetailReport; items: UserReportLineItem[] }>, title: string): XlsxSheet {
  const releases = breakdownByTracks(reports.flatMap(({ items }) => items));
  const rights = releases.some((release) => release.author !== null || release.related !== null);
  const figures = (sums: { count: number; amount: number; author: number | null; related: number | null }, count: XlsxStyle, amount: XlsxStyle): XlsxCell[] => [
    { value: sums.count, style: count },
    ...(rights ? [{ value: sums.author, style: amount }, { value: sums.related, style: amount }] : []),
    { value: sums.amount, style: amount }
  ];
  const day = (iso: string | null): XlsxCell => (iso ? { value: excelDay(iso), style: "date" } : text(""));
  const rows: XlsxCell[][] = [
    [text(title, "title")],
    [text("Итого", "totalText"), ...["", "", "", ""].map((value) => text(value, "totalText")), ...figures(
      {
        count: releases.reduce((total, release) => total + release.count, 0),
        amount: sum(reports.map(({ report }) => report.amount)),
        author: sum(releases.map((release) => release.author ?? 0)),
        related: sum(releases.map((release) => release.related ?? 0))
      },
      "totalCount",
      "totalMoney"
    )],
    [
      ...["Релиз, трек, площадка", "Вид использования", "Когда слушали", "С", "По"].map((label) => text(label, "header")),
      ...["Количество", ...(rights ? ["Авторские права", "Смежные права"] : []), "Ваше вознаграждение"].map((label) => text(label, "headerRight"))
    ]
  ];
  const levels = [0, 0, 0];
  for (const release of releases) {
    const name = [release.artist, release.title].filter(Boolean).join(" — ");
    rows.push([text(name, "totalText"), text(tracksWord(release.tracks.length), "totalText"), text(release.upc ? `UPC ${release.upc}` : "", "totalText"), text("", "totalText"), text("", "totalText"), ...figures(release, "totalCount", "totalMoney")]);
    levels.push(0);
    release.tracks.forEach((track, index) => {
      rows.push([text(`${index + 1}. ${track.title}`, "trackText"), text("", "trackText"), text(track.isrc ? `ISRC ${track.isrc}` : "", "trackText"), text("", "trackText"), text("", "trackText"), ...figures(track, "trackCount", "trackMoney")]);
      levels.push(1);
      for (const line of track.lines) {
        rows.push([text(line.platform ?? "Площадка не указана", "nested"), text(line.usage ?? ""), text(line.period), day(line.from), day(line.to), ...figures(line, "count", "money")]);
        levels.push(2);
      }
    });
  }
  return { name: "По трекам", widths: [48, 20, 24, 12, 12, 13, ...(rights ? [14, 14] : []), 21], frozenRows: 3, rows, levels };
}

function summarySheet(reports: Array<{ report: DetailReport; items: UserReportLineItem[] }>, title: string): XlsxSheet {
  const all = reports.flatMap(({ items }) => items);
  const rollup = rollupReport(all);
  const total = sum(reports.map(({ report }) => report.amount));
  const rows: XlsxCell[][] = [[text(title, "title")]];
  if (reports.length === 1) rows.push([text(`Отчётный период с ${periodDate(reports[0].report.periodStart)} по ${periodDate(reports[0].report.periodEnd)}`, "muted")]);
  rows.push([text("Суммы на всех листах сходятся с начисленным вам вознаграждением.", "muted")], []);

  const table = (label: string, lines: Array<{ name: string; count: number; amount: number }>) => {
    rows.push([text(label, "header"), text("Количество", "headerRight"), text("Ваше вознаграждение", "headerRight")]);
    for (const line of lines) rows.push([text(line.name), { value: line.count, style: "count" }, { value: sum([line.amount]), style: "money" }]);
    rows.push([text("Итого", "totalText"), { value: lines.reduce((value, line) => value + line.count, 0), style: "totalCount" }, { value: total, style: "totalMoney" }], []);
  };
  if (reports.length > 1) {
    table("Квартал", reports.map(({ report, items }) => ({ name: report.quarterLabel, count: rollupReport(items).streams, amount: report.amount })));
  }
  if (all.length > 0) {
    if (rollup.platforms.some((item) => item.name !== NO_PLATFORM)) {
      table("Площадка", rollup.platforms.map((item) => ({ name: item.name, count: item.streams, amount: item.amount })));
    }
    const releases = new Map<string, { name: string; count: number; amount: number }>();
    for (const item of all) {
      const name = [item.artistName, item.releaseTitle].filter(Boolean).join(" — ");
      const line = releases.get(name) ?? { name, count: 0, amount: 0 };
      line.count += item.streams ?? item.quantity ?? 0;
      line.amount += item.amount;
      releases.set(name, line);
    }
    table("Трек", [...releases.values()].sort((a, b) => b.amount - a.amount || b.count - a.count));
  }
  return { name: "Итоги", widths: [58, 16, 24], rows };
}

/** One quarter, or several in one file. Null when there are no lines to show. */
export function reportDetailsWorkbook(reports: DetailReport[], logo: Buffer | null = null): { filename: string; content: Buffer } | null {
  const filled = reports.filter((report) => report.items.length > 0).map((report) => ({ report, items: artistReportItems(report) }));
  if (filled.length === 0) return null;
  const label = filled.length === 1 ? filled[0].report.quarterLabel : "все кварталы";
  const title = `Детализация ICECREAMMUSIC · ${label}`;
  const sheets = [trackSheet(filled, title), detailSheet(filled, title), summarySheet(filled, title)];
  // Spaces leave room for the logo: the Mac preview and Numbers ignore a cell's own indent.
  if (logo) for (const sheet of sheets) sheet.rows[0][0] = text(`${" ".repeat(13)}${title}`, "logoTitle");
  return {
    filename: `Детализация_ICECREAMMUSIC_${label.replace(/[^\p{L}\p{N}]+/gu, "_")}.xlsx`,
    content: writeXlsx(sheets, logo ? { png: logo, width: 56 * DOCUMENT_LOGO_RATIO, height: 56 } : null)
  };
}
