import path from "node:path";
import { pathToFileURL } from "node:url";
import * as XLSX from "xlsx";

/** Reading a distributor's file into plain text tables, whatever it was saved as. */

export type ReportFileKind = "xlsx" | "ods" | "pdf" | "csv" | "tsv";

/** The kind is read from the content first: reports are often saved with a wrong or double extension. */
export function detectReportFileKind(fileName: string, buffer: Buffer): ReportFileKind {
  const lower = fileName.toLowerCase();
  if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03) {
    return buffer.subarray(0, 200).toString("latin1").includes("opendocument.spreadsheet") ? "ods" : "xlsx";
  }
  if (buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0) return "xlsx";
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) return "xlsx";
  return lower.endsWith(".tsv") ? "tsv" : "csv";
}

/** A number as text that can't be misread: 0.112 or 1.234 never looks like "1 thousand 234". */
function plainNumber(value: number): string {
  if (Number.isInteger(value)) return value.toFixed(0);
  const text = value.toFixed(10).replace(/0+$/u, "").replace(/\.$/u, "");
  return /\.\d{3}$/u.test(text) ? `${text}0` : text;
}

function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return "";
  if (cell.v instanceof Date) return cell.v.toISOString().slice(0, 10);
  if (typeof cell.v === "number") {
    const format = typeof cell.z === "string" ? cell.z : "";
    if (cell.t === "n" && format && XLSX.SSF.is_date(format)) {
      const date = XLSX.SSF.parse_date_code(cell.v);
      if (date) return `${date.y}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
    }
    // Shown differently on purpose: 80%, or a UPC padded with zeros.
    if (cell.w && (format.includes("%") || /^0{8,}$/u.test(format))) return cell.w.trim();
    return plainNumber(cell.v);
  }
  return String(cell.v).trim();
}

export function readWorkbookTables(buffer: Buffer): string[][][] {
  const workbook = XLSX.read(buffer, { type: "buffer", cellNF: true, cellText: true });
  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    if (!sheet?.["!ref"]) return [];
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    const table: string[][] = [];
    for (let r = range.s.r; r <= range.e.r; r += 1) {
      const row: string[] = [];
      for (let c = range.s.c; c <= range.e.c; c += 1) row.push(cellText(sheet[XLSX.utils.encode_cell({ r, c })]));
      if (row.some(Boolean)) table.push(row);
    }
    return table;
  });
}

type PdfText = { text: string; left: number; right: number; y: number };

/**
 * The biggest table of a PDF report. A row is anchored by its first column; text wrapped over
 * several lines goes to the nearest row, and a cell belongs to the column whose edge it touches.
 */
export async function readPdfTable(buffer: Buffer, isHeader: (cells: string[]) => number): Promise<string[][]> {
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  GlobalWorkerOptions.workerSrc = pathToFileURL(
    path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.mjs")
  ).href;
  const task = getDocument({ data: new Uint8Array(buffer) });
  try {
    const document = await task.promise;
    const pages: PdfText[][] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const content = await (await document.getPage(number)).getTextContent();
      pages.push(
        content.items.flatMap((item) => {
          if (!("str" in item) || !item.str.trim()) return [];
          const [left, y] = [Number(item.transform[4]), Number(item.transform[5])];
          return [{ text: item.str.trim(), left, right: left + item.width, y }];
        })
      );
    }

    const linesOf = (items: PdfText[]) => {
      const lines: PdfText[][] = [];
      for (const item of [...items].sort((a, b) => b.y - a.y || a.left - b.left)) {
        const line = lines.find((candidate) => Math.abs(candidate[0].y - item.y) < 2);
        if (line) line.push(item);
        else lines.push([item]);
      }
      return lines.map((line) => line.sort((a, b) => a.left - b.left));
    };

    let header: PdfText[] | null = null;
    let best = 0;
    for (const page of pages) {
      for (const line of linesOf(page)) {
        const score = isHeader(line.map((item) => item.text));
        if (score > best) [best, header] = [score, line];
      }
    }
    if (!header) return [];
    const columns = header;
    const headerKey = columns.map((item) => item.text).join("|");
    const table = [columns.map((item) => item.text)];
    let started = false;

    for (const page of pages) {
      const lines = linesOf(page);
      const headerLine = lines.find((line) => line.map((item) => item.text).join("|") === headerKey);
      if (!headerLine) continue;
      started = true;
      const body = lines.filter((line) => line[0].y < headerLine[0].y - 2).flat();
      const columnOf = (item: PdfText) =>
        columns
          .map((column, index) => ({ index, gap: Math.min(Math.abs(column.left - item.left), Math.abs(column.right - item.right)) }))
          .sort((a, b) => a.gap - b.gap)[0];
      const placed = body.map((item) => ({ item, ...columnOf(item) })).filter((entry) => entry.gap < 6);
      const anchors = placed.filter((entry) => entry.index === 0).map((entry) => ({ y: entry.item.y, cells: columns.map(() => "") }));
      if (anchors.length === 0) continue;
      for (const { item, index } of placed) {
        const row = anchors.reduce((near, anchor) => (Math.abs(anchor.y - item.y) < Math.abs(near.y - item.y) ? anchor : near));
        // A page number or a note under the table is not a part of its last row.
        if (Math.abs(row.y - item.y) > 20) continue;
        row.cells[index] = `${row.cells[index]} ${item.text}`.trim();
      }
      table.push(...anchors.map((anchor) => anchor.cells));
    }
    return started ? table : [];
  } finally {
    await task.destroy();
  }
}

/** Which sign separates kopecks in a file, judged by all its money cells together; null when they don't tell. */
export function detectDecimalSign(values: string[]): "." | "," | null {
  let dot = 0;
  let comma = 0;
  for (const raw of values) {
    const value = raw.replace(/[\s\u00a0\u202f]/gu, "").replace(/[^\d.,]/gu, "");
    const [lastDot, lastComma] = [value.lastIndexOf("."), value.lastIndexOf(",")];
    if (lastDot >= 0 && lastComma >= 0) {
      if (lastDot > lastComma) dot += 1;
      else comma += 1;
      continue;
    }
    const sign = lastDot >= 0 ? "." : lastComma >= 0 ? "," : null;
    if (!sign) continue;
    const parts = value.split(sign);
    // 1.234.567 is grouping; 0.112, 12.5 and 1.2345 can only be a fraction; 1.234 alone tells nothing.
    if (parts.length > 2) {
      if (sign === ".") comma += 1;
      else dot += 1;
    } else if (parts[1].length !== 3 || /^0*$/u.test(parts[0]) || parts[0].length > 3) {
      if (sign === ".") dot += 1;
      else comma += 1;
    }
  }
  if (dot === comma) return null;
  return dot > comma ? "." : ",";
}

/** The number in a cell of a file whose decimal sign is known, as text that can't be misread. */
export function readAmountText(raw: string, decimal: "." | ","): string {
  const negative = /^\s*[-−–]|^\s*\(.*\)\s*$/u.test(raw);
  const digits = raw.replace(/[^\d.,]/gu, "").split(decimal === "." ? "," : ".").join("").replace(",", ".");
  if (!/\d/u.test(digits)) return raw;
  const value = Number(digits);
  return Number.isFinite(value) ? plainNumber(negative ? -value : value) : raw;
}
