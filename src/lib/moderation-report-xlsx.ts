import { GROUP_LABELS, type PaymentGroup, type ReportMonth } from "@/lib/moderation-report";
import { columnLetter, excelDay, writeXlsx, type XlsxCell, type XlsxSheet } from "@/lib/xlsx-writer";

const text = (value: string | null): XlsxCell => ({ value, style: "text" });
const count = (value: number): XlsxCell => ({ value, style: "count" });

function monthSheet(month: ReportMonth, year: number, owner: string, withModerator: boolean): XlsxSheet {
  const columns: Array<[title: string, width: number]> = [
    ["№", 6], ["Дата", 13], ["День", 8], ["Взят в работу", 16], ["Отгружен", 12],
    ["Релиз", 38], ["Артист", 30], ["Как оплачен", 28], ...(withModerator ? [["Кто отгрузил", 24] as [string, number]] : [])
  ];
  let number = 0;
  return {
    name: month.title,
    widths: columns.map(([, width]) => width),
    frozenRows: 4,
    filterRow: 4,
    rows: [
      [{ value: `${month.title} ${year}: ${owner}`, style: "title" }],
      [{ value: [`Релизов: ${month.releases}`, ...month.totals.map((item) => `${item.label}: ${item.count}`), ...(month.edits ? [`Правки, не в счёт: ${month.edits}`] : [])].join("  ·  "), style: "muted" }],
      [{ value: "Время московское", style: "muted" }],
      columns.map(([title]) => ({ value: title, style: "header" })),
      // In a file the month reads from its first day.
      ...[...month.rows].reverse().map((row): XlsxCell[] => [
        row.isEdit ? text(null) : count((number += 1)),
        { value: excelDay(row.isoDate), style: "date" },
        text(row.weekday),
        text(row.from),
        text(row.to),
        { value: row.title, style: "bold" },
        text(row.artist),
        text(row.payment),
        ...(withModerator ? [text(row.moderator)] : [])
      ])
    ]
  };
}

function yearSheet(months: ReportMonth[], year: number, owner: string): XlsxSheet {
  const groups = Object.keys(GROUP_LABELS) as PaymentGroup[];
  const first = 3;
  const last = first + months.length - 1;
  const numbers = months.map((month) => [
    ...groups.map((group) => month.totals.find((item) => item.group === group)?.count ?? 0),
    month.releases,
    month.edits
  ]);
  return {
    name: "Итоги года",
    widths: [18, ...groups.map(() => 17), 14, 17],
    frozenRows: 2,
    rows: [
      [{ value: `${year} год: ${owner}`, style: "title" }],
      [
        { value: "Месяц", style: "header" },
        ...[...groups.map((group) => GROUP_LABELS[group]), "Всего релизов", "Правки, не в счёт"].map((value): XlsxCell => ({ value, style: "headerRight" }))
      ],
      ...months.map((month, index): XlsxCell[] => [text(month.title), ...numbers[index]!.map(count)]),
      [
        { value: "За год", style: "totalText" },
        ...[...groups, "all", "edits"].map((_, column): XlsxCell => ({
          value: numbers.reduce((sum, row) => sum + row[column]!, 0),
          style: "totalCount",
          formula: `SUM(${columnLetter(column + 1)}${first}:${columnLetter(column + 1)}${last})`
        }))
      ]
    ]
  };
}

/** One month as one sheet, or (`month` null) the year: totals first, then a sheet for each month. */
export function buildModerationReportXlsx(params: {
  months: ReportMonth[];
  year: number;
  month: number | null;
  owner: string;
  withModerator: boolean;
}): Buffer {
  const { year, owner, withModerator } = params;
  const months = params.months.filter((item) => params.month === null || item.month === params.month).sort((a, b) => a.month - b.month);
  const sheets = months.map((month) => monthSheet(month, year, owner, withModerator));
  return writeXlsx(params.month === null ? [yearSheet(months, year, owner), ...sheets] : sheets);
}
