import type { Content, TDocumentDefinitions, TableCell } from "pdfmake/interfaces";

import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, expenseLineView, type ExpenseSettlement } from "@/lib/artist-expenses-shared";
import type { UserReportItem, UserReportLineItem } from "@/lib/report-service";

/**
 * The quarter report as an act to the artist's licence contract, laid out like the act Zvonko sends
 * us («Отчетная ведомость (Акт)»): reward by kind of use, platforms, our expenses withheld, what is
 * paid out, signatures. Amounts are the artist's own (already net): no gross income, no commission,
 * nothing internal. The line-by-line detail stays in the cabinet.
 */

export interface ArtistReportPdfInput {
  report: Pick<UserReportItem, "quarterLabel" | "amount" | "periodStart" | "periodEnd" | "items" | "createdAt">;
  /** The licensor as in his contract (full name), else the account name. */
  licensorName: string;
  contract: { number: number | null; signedAt: string | null } | null;
  expenses: ExpenseSettlement;
  /** PNG bytes of the licensee's signature; null leaves the line empty. */
  licenseeSignature: Buffer | null;
  /**
   * Set once the artist agreed the report in his cabinet: that is his signature of the act. The
   * image is the one he drew when signing his contract (null → only the agreement line).
   */
  licensorAgreement: { agreedAt: string; signature: Buffer | null } | null;
  generatedAt: Date;
  /** Our logo, PNG; null prints the act without it. */
  logo: Buffer | null;
}

/** pdfmake reads PNG and JPEG; the bytes say which. */
function imageType(bytes: Buffer): string {
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : "image/png";
}

export const LICENSEE_NAME = "ИП Шманцарь В.В.";
const PLATFORM_ROWS = 10;
const money = (value: number) => `${new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} р.`;
const count = (value: number) => new Intl.NumberFormat("ru-RU").format(Math.round(value));
const short = (value: Date | string) => new Date(value).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Moscow" });
/**
 * A report's period is stored as calendar dates in UTC (the quarter picked at upload: 01.01 00:00 to
 * 31.03 23:59:59.999), so it is printed in UTC; in Moscow time the end would read as the next day.
 */
export const periodDate = (value: Date | string) => new Date(value).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

export interface ReportRollup {
  releases: Array<{ title: string; upc: string; streams: number; amount: number }>;
  platforms: Array<{ name: string; streams: number; amount: number }>;
  streams: number;
}

function streamsOf(item: UserReportLineItem): number {
  const value = item.streams ?? item.quantity ?? 0;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Thousands of report rows (per territory, per rights type) folded into releases and platforms. */
export function rollupReport(items: UserReportLineItem[]): ReportRollup {
  const releases = new Map<string, { title: string; upc: string; streams: number; amount: number }>();
  const platforms = new Map<string, { name: string; streams: number; amount: number }>();
  let streams = 0;
  for (const item of items) {
    const title = (item.albumTitle || item.releaseTitle || "Без названия").trim();
    const key = item.upc?.trim() || title.toLowerCase();
    const release = releases.get(key) ?? { title, upc: item.upc?.trim() ?? "", streams: 0, amount: 0 };
    const platformName = item.platformName?.trim() || "Другие площадки";
    const platform = platforms.get(platformName) ?? { name: platformName, streams: 0, amount: 0 };
    const s = streamsOf(item);
    const amount = Number(item.amount) || 0;
    release.streams += s;
    release.amount += amount;
    platform.streams += s;
    platform.amount += amount;
    streams += s;
    releases.set(key, release);
    platforms.set(platformName, platform);
  }
  const byAmount = <T extends { amount: number; streams: number }>(a: T, b: T) => b.amount - a.amount || b.streams - a.streams;
  return { releases: [...releases.values()].sort(byAmount), platforms: [...platforms.values()].sort(byAmount), streams };
}

export function artistReportFileName(quarterLabel: string): string {
  const base = `Акт_ICECREAMMUSIC_${quarterLabel}`.replace(/[^\p{L}\p{N} _-]/gu, "").replace(/\s+/gu, "_").slice(0, 90);
  return `${base || "otchet"}.pdf`;
}

/** "Шманцарь Вячеслав Васильевич" → "Шманцарь В.В."; anything else is kept as written. */
export function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/u);
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !/^[\p{Lu}][\p{L}-]*$/u.test(part))) return fullName.trim();
  return `${parts[0]} ${parts.slice(1).map((part) => `${part[0]}.`).join("")}`;
}

export function artistReportDocument(input: ArtistReportPdfInput): TDocumentDefinitions {
  const { report, expenses } = input;
  const rollup = rollupReport(report.items);
  const reward = Math.round(report.amount * 100) / 100;
  const line = (label: string, value: string, bold = false): TableCell[] => [{ text: label, bold }, { text: value, alignment: "right", bold }];
  const boxed = { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => "#000000", vLineColor: () => "#000000", paddingTop: () => 1.2, paddingBottom: () => 1.2, paddingLeft: () => 3, paddingRight: () => 3 };
  const section = (text: string): Content => ({ text, bold: true, margin: [0, 9, 0, 4] });
  const contractLine = input.contract?.number
    ? `К Лицензионному договору № ${input.contract.number}${input.contract.signedAt ? ` от ${short(input.contract.signedAt)}` : ""}`
    : "К Лицензионному договору с ICECREAMMUSIC";

  const income: TableCell[][] = [
    [{ text: "" }, { text: "Кол-во", alignment: "center" }, { text: "Сумма", alignment: "center" }],
    [{ text: "От использования объектов в форме контента" }, { text: count(rollup.streams), alignment: "right" }, { text: money(reward), alignment: "right" }],
    [{ text: "От лицензий на использование объектов" }, { text: "0", alignment: "right" }, { text: money(0), alignment: "right" }],
    [{ text: "От использования объектов на механических носителях" }, { text: "0", alignment: "right" }, { text: money(0), alignment: "right" }],
    [{ text: "От реализации сувенирной продукции" }, { text: "0", alignment: "right" }, { text: money(0), alignment: "right" }],
    [{ text: "Итого вознаграждение Лицензиара", bold: true, alignment: "right", colSpan: 2 }, {}, { text: money(reward), alignment: "right", bold: true }]
  ];

  const platforms: TableCell[][] = [[{ text: "Площадка" }, { text: "Кол-во", alignment: "center" }, { text: "Сумма", alignment: "center" }]];
  // The act stays one page: the biggest platforms by name, the tail as one line (all of them are in the cabinet).
  const shown = rollup.platforms.length > PLATFORM_ROWS ? rollup.platforms.slice(0, PLATFORM_ROWS - 1) : rollup.platforms;
  const rest = rollup.platforms.slice(shown.length);
  for (const row of shown) platforms.push([row.name, { text: count(row.streams), alignment: "right" }, { text: money(row.amount), alignment: "right" }]);
  if (rest.length > 0) {
    platforms.push([
      `Другие площадки (${rest.length})`,
      { text: count(rest.reduce((sum, row) => sum + row.streams, 0)), alignment: "right" },
      { text: money(rest.reduce((sum, row) => sum + row.amount, 0)), alignment: "right" }
    ]);
  }

  const costs: TableCell[][] = EXPENSE_CATEGORIES.map((category) => line(EXPENSE_CATEGORY_LABEL[category], money(expenses.charges[category])));
  costs.push([{ text: "Итого расходов Лицензиата", bold: true, alignment: "right" }, { text: money(expenses.charged), alignment: "right", bold: true }]);

  const balance: TableCell[][] = [
    line("Остаток расходов Лицензиата на начало отчётного периода", money(expenses.opening)),
    line("Расходы за отчётный период", money(expenses.charged)),
    line("Списано расходов за отчётный период", money(expenses.writtenOff)),
    line("Остаток расходов Лицензиата на конец отчётного периода", money(expenses.closing))
  ];

  // Which expenses the withheld sum went to: the numbers are the ones the artist sees in the cabinet.
  const breakdown: TableCell[][] = expenses.lines
    .filter((item) => item.withheld > 0)
    .map(expenseLineView)
    .map((item) => [
      [item.kind ? `${item.title} · ${item.kind}` : item.title, item.date ? `от ${short(item.date)}` : ""].filter(Boolean).join(" "),
      { text: money(item.amount), alignment: "right" },
      { text: money(item.withheld), alignment: "right" },
      { text: money(item.left), alignment: "right" }
    ]);
  if (breakdown.length) {
    breakdown.unshift([{ text: "Списано в счёт" }, { text: "Сумма расхода", alignment: "center" }, { text: "Списано", alignment: "center" }, { text: "Остаток", alignment: "center" }]);
  }

  const total = (label: string, value: string, bold: boolean): Content => ({
    columns: [
      { width: "*", text: label, bold },
      { width: 150, table: { widths: ["*"], body: [[{ text: value, alignment: "right", bold }]] }, layout: boxed }
    ],
    margin: [0, 3, 0, 0]
  });

  const signature = (role: string, name: string, image: Buffer | null, note: string | null = null): Content => ({
    stack: [
      { text: role, margin: [0, 0, 0, 6] },
      { text: name, bold: true, fontSize: 8 },
      image
        ? { image: `data:${imageType(image)};base64,${image.toString("base64")}`, fit: [110, 36], margin: [10, 2, 0, 0] }
        : { text: " ", margin: [0, 2, 0, 0], fontSize: 26 },
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: 150, y2: 0, lineWidth: 0.6 }] },
      ...(note ? [{ text: note, fontSize: 7, color: "#333333", margin: [0, 4, 0, 0] } as Content] : [])
    ]
  });
  const agreement = input.licensorAgreement;
  const agreedNote = agreement
    ? `Согласовано в личном кабинете ${short(agreement.agreedAt)} в ${new Date(agreement.agreedAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" })} (МСК), простая электронная подпись`
    : "Подписывается при согласовании отчёта в личном кабинете";

  return {
    pageSize: "A4",
    pageMargins: [40, 30, 40, 34],
    defaultStyle: { font: "Roboto", fontSize: 8.5, lineHeight: 1.05, color: "#000000" },
    info: { title: `Отчетная ведомость (Акт) — ${report.quarterLabel} — ${input.licensorName}`, author: "ICECREAMMUSIC", creator: "ICECREAMMUSIC", producer: "ICECREAMMUSIC" },
    footer: (page, pages) =>
      pages > 1 ? { text: `стр. ${page} из ${pages}`, alignment: "right", fontSize: 7, color: "#666666", margin: [40, 14, 40, 0] } : { text: "" },
    content: [
      {
        // Equal sides keep the title in the middle of the page.
        columns: [
          input.logo
            ? { width: 120, columns: [{ width: 36, image: `data:image/png;base64,${input.logo.toString("base64")}`, fit: [36, 44] }, { width: "*", text: "ICECREAMMUSIC", bold: true, fontSize: 9, margin: [6, 17, 0, 0] }] }
            : { width: 120, text: "" },
          { width: "*", stack: [{ text: "Отчетная ведомость (Акт)", bold: true, fontSize: 12, alignment: "center" }, { text: contractLine, alignment: "center", margin: [0, 3, 0, 0] }], margin: [0, 8, 0, 0] },
          { width: 120, text: "" }
        ],
        margin: [0, 0, 0, 12]
      } as Content,
      {
        columns: [
          { width: "*", stack: ["Лицензиат", "Лицензиар", "Отчётный период"] },
          {
            width: "auto",
            stack: [
              { text: LICENSEE_NAME, bold: true, alignment: "right" },
              { text: initialsOf(input.licensorName), bold: true, alignment: "right" },
              { text: `с ${periodDate(report.periodStart)} по ${periodDate(report.periodEnd)}`, bold: true, alignment: "right" }
            ]
          }
        ]
      },
      { text: `Дата формирования: ${short(report.createdAt || input.generatedAt)}`, color: "#444444", fontSize: 8, margin: [0, 4, 0, 0] },

      section("Вознаграждение Лицензиара от использования Прав за отчётный период составило:"),
      { table: { widths: ["*", 70, 90], body: income }, layout: boxed },

      section("В том числе по площадкам:"),
      { table: { headerRows: 1, widths: ["*", 70, 90], body: platforms }, layout: boxed },

      section("Дополнительные расходы Лицензиата за отчётный период составили:"),
      { table: { widths: ["*", 90], body: costs }, layout: boxed },
      { table: { widths: ["*", 90], body: balance }, layout: boxed, margin: [0, 6, 0, 0] },
      ...(breakdown.length ? [{ table: { headerRows: 1, widths: ["*", 80, 80, 80], body: breakdown }, layout: boxed, margin: [0, 6, 0, 0] } as Content] : []),

      { text: "", margin: [0, 6, 0, 0] },
      total("Вознаграждение Лицензиара", money(reward), false),
      ...(expenses.writtenOff > 0 ? [total("Удержано в счёт расходов Лицензиата", `− ${money(expenses.writtenOff)}`, false)] : []),
      { text: "", margin: [0, 4, 0, 0] },
      total("К выплате Лицензиару за период", money(expenses.payable), true),
      { text: "НДС не облагается", margin: [0, 3, 0, 0] },
      { text: "Построчная детализация по трекам, площадкам и территориям — в личном кабинете, раздел «Кошелёк».", color: "#444444", fontSize: 8, margin: [0, 8, 0, 0] },

      {
        // The heading and both signatures stay together: never a lonely "Подписи сторон:".
        stack: [
          { text: "Подписи сторон:", alignment: "center", margin: [0, 10, 0, 6] },
          {
            columns: [
              { width: "*", stack: [signature("Лицензиат", LICENSEE_NAME, input.licenseeSignature)] },
              { width: "*", stack: [signature("Лицензиар", initialsOf(input.licensorName), agreement?.signature ?? null, agreedNote)], margin: [60, 0, 0, 0] }
            ]
          }
        ],
        unbreakable: true
      } as Content
    ]
  };
}
