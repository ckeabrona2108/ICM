import type { Content, TDocumentDefinitions, TableCell } from "pdfmake/interfaces";

import type { PartnerAccount } from "@/lib/partner-account";
import { deliverMail, labelBaseUrlFor } from "@/lib/partner-platform-mail";
import { getPlatformMedia, parsePlatformMediaPath } from "@/lib/partner-platform-media";
import type { ArtistPayoutLine, LabelExpense } from "@/lib/partner-platform-payouts";

/**
 * The quarter statement a label sends its artist (or a participant): a PDF under the label's name
 * and logo — what each release earned on each platform, his part, what was taken back for the
 * label's expenses and what he gets. Nothing in it names us.
 */

export interface StatementInput {
  brandName: string;
  accentColor: string;
  /** PNG or JPEG bytes of the label's logo; null draws the first letter instead. */
  logo: Buffer | null;
  companyDetails: string | null;
  line: ArtistPayoutLine;
  expenses: LabelExpense[];
  generatedAt: Date;
}

const money = (value: number) => `${new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} ₽`;
const count = (value: number) => new Intl.NumberFormat("ru-RU").format(value);
const day = (value: Date | string) => new Date(value).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow" });

function safeColor(value: string): string {
  return /^#[0-9a-f]{6}$/iu.test(value) ? value : "#7c5cff";
}

export function statementFileName(line: Pick<ArtistPayoutLine, "quarterLabel" | "artistName">): string {
  const base = `Отчёт ${line.quarterLabel} ${line.artistName}`.replace(/[^\p{L}\p{N} _-]/gu, "").replace(/\s+/gu, "_").slice(0, 90);
  return `${base || "otchet"}.pdf`;
}

export function statementDocument(input: StatementInput): TDocumentDefinitions {
  const { line } = input;
  const accent = safeColor(input.accentColor);
  const head = (text: string): TableCell => ({ text, bold: true, color: "#ffffff", fillColor: accent, fontSize: 8.5 });
  const body: TableCell[][] = [[head("Релиз"), head("Площадка"), head("Прослушивания"), head("Доход"), head(line.role === "owner" ? "Ваша часть" : "Ваша доля")]];
  for (const row of line.platforms) {
    body.push([row.releaseTitle, row.platform, { text: count(row.streams), alignment: "right" }, { text: money(row.income), alignment: "right" }, { text: money(row.amount), alignment: "right", bold: true }]);
  }
  body.push([{ text: "Итого", bold: true, colSpan: 3 }, {}, {}, { text: money(line.income), alignment: "right", bold: true }, { text: money(line.gross), alignment: "right", bold: true }]);

  const logo: Content = input.logo
    ? { image: `data:image/png;base64,${input.logo.toString("base64")}`, fit: [44, 44] }
    : {
        table: { widths: [44], heights: [44], body: [[{ text: input.brandName.slice(0, 1).toUpperCase(), color: "#ffffff", fillColor: accent, bold: true, fontSize: 20, alignment: "center", margin: [0, 9, 0, 0] }]] },
        layout: "noBorders"
      };

  const terms: Content[] = [];
  if (line.role === "owner") {
    terms.push({ text: `Доля по договору: ${line.share}% дохода от ваших релизов. Если в релизе есть участники, их проценты берутся из этой доли.`, margin: [0, 0, 0, 3] });
  } else {
    terms.push({ text: "Вы участник релизов: ваш процент берётся из доли артиста по договору с лейблом.", margin: [0, 0, 0, 3] });
  }

  // How it was counted, release by release: income → the artist's share → participants → yours.
  const sub = (text: string): TableCell => ({ text, color: "#555555" });
  const sumCell = (value: number, minus = false, bold = false): TableCell => ({ text: `${minus ? "− " : ""}${money(value)}`, alignment: "right", bold });
  const calc: TableCell[][] = [];
  for (const entry of line.breakdown) {
    calc.push([{ text: `«${entry.title}»${line.role === "participant" ? ` — ${entry.ownerName}` : ""}`, bold: true, fillColor: "#f1eefc" }, { text: `доход ${money(entry.income)}`, alignment: "right", fillColor: "#f1eefc" }]);
    if (line.role === "owner") {
      calc.push([sub(`Ваши ${entry.share}% по договору`), sumCell(entry.shareAmount)]);
      for (const part of entry.participants) {
        calc.push([sub(`${part.name}${part.role ? ` (${part.role})` : ""} — ${part.percent}% от вашей доли`), sumCell(part.amount, true)]);
      }
      calc.push([{ text: entry.participants.length ? `Вам с релиза (${entry.percent}% от вашей доли)` : "Вам с релиза", bold: true }, sumCell(entry.amount, false, true)]);
    } else {
      calc.push([sub(`Доля артиста ${entry.share}% по договору`), sumCell(entry.shareAmount)]);
      calc.push([{ text: `Ваши ${entry.percent}% от доли артиста`, bold: true }, sumCell(entry.amount, false, true)]);
    }
  }

  const expenseRows: TableCell[][] = line.recoupedItems.length
    ? [
        [head("Расход"), head("Сумма"), head("Удержано раньше"), head("В этом квартале"), head("Осталось")],
        ...line.recoupedItems.map((item): TableCell[] => [
          { text: [item.title, { text: `\n${day(item.createdAt)}`, fontSize: 7.5, color: "#777777" }] },
          { text: money(item.amount), alignment: "right" },
          { text: item.before > 0 ? money(item.before) : "—", alignment: "right" },
          { text: item.now > 0 ? `− ${money(item.now)}` : "—", alignment: "right", bold: item.now > 0 },
          { text: item.left > 0 ? money(item.left) : "возвращён", alignment: "right", color: item.left > 0 ? "#1b1b1f" : "#1f8f5f" }
        ])
      ]
    : [];

  const summary: TableCell[][] = [
    [line.role === "owner" ? "Начислено с релизов" : "Начислено", { text: money(line.gross), alignment: "right" }],
    ...(line.recouped > 0 ? [["Удержано в счёт расходов лейбла", { text: `− ${money(line.recouped)}`, alignment: "right" }] as TableCell[]] : []),
    [{ text: "К выплате", bold: true }, { text: money(line.amount), alignment: "right", bold: true, fontSize: 12 }]
  ];
  const tableLayout = {
    hLineColor: () => "#dddddd",
    vLineColor: () => "#ffffff",
    paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 6, paddingRight: () => 6
  };
  const section = (text: string): Content => ({ text, bold: true, fontSize: 10.5, margin: [0, 14, 0, 6] });

  return {
    pageSize: "A4",
    pageMargins: [48, 44, 48, 56],
    defaultStyle: { font: "Roboto", fontSize: 9.5, lineHeight: 1.2, color: "#1b1b1f" },
    info: { title: `Отчёт ${line.quarterLabel} — ${line.artistName}`, author: input.brandName, creator: input.brandName, producer: input.brandName },
    footer: (page, pages) => ({
      columns: [
        { text: `${input.brandName} · отчёт сформирован ${day(input.generatedAt)}`, fontSize: 7.5, color: "#777777" },
        { text: `стр. ${page} из ${pages}`, alignment: "right", fontSize: 7.5, color: "#777777" }
      ],
      margin: [48, 24, 48, 0]
    }),
    content: [
      {
        columns: [
          { width: 52, stack: [logo] },
          { width: "*", stack: [{ text: input.brandName, bold: true, fontSize: 15 }, { text: "Отчёт о начислениях", color: "#666666", margin: [0, 2, 0, 0] }], margin: [0, 6, 0, 0] },
          { width: "auto", stack: [{ text: line.quarterLabel, bold: true, fontSize: 12, alignment: "right" }, { text: line.paidAt ? `выплачено ${day(line.paidAt)}` : "к выплате", alignment: "right", color: line.paidAt ? "#1f8f5f" : "#666666", margin: [0, 2, 0, 0] }], margin: [0, 6, 0, 0] }
        ],
        margin: [0, 0, 0, 22]
      },
      { text: "Получатель", color: "#777777", fontSize: 8.5 },
      { text: line.artistName, bold: true, fontSize: 12 },
      ...(line.artistEmail ? [{ text: line.artistEmail, color: "#555555", margin: [0, 0, 0, 0] } as Content] : []),
      { text: "", margin: [0, 0, 0, 12] },
      ...terms,
      section("Как посчитано"),
      { table: { widths: ["*", 120], body: calc }, layout: tableLayout },
      section("По площадкам"),
      {
        table: { headerRows: 1, widths: ["*", "*", 72, 72, 76], body },
        layout: { ...tableLayout, fillColor: (row: number) => (row > 0 && row % 2 === 0 ? "#f6f6f8" : null) }
      },
      ...(expenseRows.length
        ? [
            section("Удержания в счёт расходов лейбла"),
            { table: { headerRows: 1, widths: ["*", 64, 70, 74, 64], body: expenseRows }, layout: tableLayout } as Content,
            { text: "Расходы лейбла на вас возвращаются из ваших начислений, самые старые первыми, пока не будут покрыты полностью. Доли участников релизов не уменьшаются.", color: "#777777", fontSize: 8, margin: [0, 4, 0, 0] } as Content
          ]
        : []),
      {
        columns: [
          { width: "*", text: "" },
          { width: 260, table: { widths: ["*", 100], body: summary }, layout: { hLineColor: () => "#dddddd", vLineColor: () => "#ffffff", paddingTop: () => 5, paddingBottom: () => 5 } }
        ],
        margin: [0, 16, 0, 0]
      },
      ...(input.companyDetails ? [{ text: input.companyDetails, color: "#777777", fontSize: 8, margin: [0, 26, 0, 0] } as Content] : [])
    ]
  };
}

/** The label's logo for the PDF: only PNG and JPEG embed; anything else falls back to the letter. */
export async function loadStatementLogo(logoUrl: string | null): Promise<Buffer | null> {
  if (!logoUrl) return null;
  try {
    let bytes: Buffer | null = null;
    const media = parsePlatformMediaPath(logoUrl);
    if (media) {
      const file = await getPlatformMedia(media.partnerId, media.fileName);
      bytes = file ? Buffer.from(await new Response(file.body).arrayBuffer()) : null;
    } else if (/^https:\/\//u.test(logoUrl)) {
      const response = await fetch(logoUrl, { signal: AbortSignal.timeout(5000) });
      if (response.ok) bytes = Buffer.from(await response.arrayBuffer());
    } else if (logoUrl.startsWith("/")) {
      const base = process.env.INTERNAL_APP_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
      const response = await fetch(`${base}${logoUrl}`, { signal: AbortSignal.timeout(5000) });
      if (response.ok) bytes = Buffer.from(await response.arrayBuffer());
    }
    if (!bytes || bytes.length > 5 * 1024 * 1024) return null;
    const png = bytes[0] === 0x89 && bytes[1] === 0x50;
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    return png || jpeg ? bytes : null;
  } catch {
    return null;
  }
}

export async function renderStatementPdf(input: StatementInput): Promise<Buffer> {
  return renderPdfDocument(statementDocument(input));
}

/** Any pdfmake document with the bundled Roboto (Cyrillic included) as a PDF buffer. */
export async function renderPdfDocument(definition: TDocumentDefinitions): Promise<Buffer> {
  const [{ default: PdfPrinter }, vfsModule] = await Promise.all([import("pdfmake"), import("pdfmake/build/vfs_fonts")]);
  const fonts = ((vfsModule as { default?: unknown }).default ?? vfsModule) as { pdfMake?: { vfs: Record<string, string> } } & Record<string, string>;
  const vfs: Record<string, string> = fonts.pdfMake?.vfs ?? fonts;
  const font = (name: string) => Buffer.from(vfs[name], "base64");
  const printer = new PdfPrinter({
    Roboto: { normal: font("Roboto-Regular.ttf"), bold: font("Roboto-Medium.ttf"), italics: font("Roboto-Italic.ttf"), bolditalics: font("Roboto-MediumItalic.ttf") }
  });
  const document = printer.createPdfKitDocument(definition);
  const chunks: Buffer[] = [];
  return new Promise<Buffer>((resolve, reject) => {
    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
    document.end();
  });
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/gu, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

/** Emails the statement from the label (its mail server when connected), the PDF attached. */
export async function mailStatement(params: { partner: PartnerAccount; line: ArtistPayoutLine; pdf: Buffer; cabinet: boolean }): Promise<boolean> {
  const { partner, line } = params;
  if (!line.artistEmail) return false;
  const base = await labelBaseUrlFor(partner.id);
  const status = line.paidAt ? `Выплачено: ${money(line.amount)}.` : `К выплате: ${money(line.amount)}.`;
  const text = [
    `Здравствуйте, ${line.artistName}!`,
    "",
    `Отчёт о начислениях за ${line.quarterLabel} — во вложении.`,
    `Начислено: ${money(line.gross)}.${line.recouped > 0 ? ` Удержано в счёт расходов лейбла: ${money(line.recouped)}.` : ""}`,
    status,
    ...(params.cabinet && base ? ["", `Все начисления — в кабинете: ${base}/dashboard/label`] : []),
    "",
    partner.brandName
  ].join("\n");
  const html = text
    .split("\n")
    .map((row) => (row ? `<p style="margin:0 0 8px">${escapeHtml(row)}</p>` : ""))
    .join("");
  return deliverMail({
    to: line.artistEmail,
    subject: `Отчёт за ${line.quarterLabel} — ${partner.brandName}`,
    text,
    html,
    attachments: [{ filename: statementFileName(line), content: params.pdf, contentType: "application/pdf" }],
    brandPartnerId: partner.id
  });
}

/** Builds one person's PDF for one quarter from the live statement; null when there is no such line. */
export async function statementPdfFor(
  prisma: import("@prisma/client").PrismaClient,
  params: { partner: PartnerAccount; reportId: string; partyKey: string; role?: "owner" | "participant" }
): Promise<{ line: ArtistPayoutLine; pdf: Buffer } | null> {
  const { buildPayoutStatement } = await import("@/lib/partner-platform-payouts");
  const { readPartnerPlatformSettings } = await import("@/lib/partner-platform");
  const [statement, settings] = await Promise.all([
    buildPayoutStatement(prisma, { partnerId: params.partner.id, partnerUserId: params.partner.userId }),
    readPartnerPlatformSettings(prisma, params.partner.id)
  ]);
  const lines = statement.quarters.find((quarter) => quarter.reportId === params.reportId)?.lines.filter((item) => item.partyKey === params.partyKey) ?? [];
  const line = lines.find((item) => !params.role || item.role === params.role) ?? null;
  if (!line) return null;
  const pdf = await renderStatementPdf({
    brandName: params.partner.brandName,
    accentColor: params.partner.accentColor,
    logo: await loadStatementLogo(params.partner.logoUrl),
    companyDetails: settings.liveContract?.template ? `${settings.liveContract.template.companyName}. ${settings.liveContract.template.companyDetails}` : null,
    line,
    expenses: line.artistUserId ? statement.expenses.filter((expense) => expense.artistUserId === line.artistUserId) : [],
    generatedAt: new Date()
  });
  return { line, pdf };
}
