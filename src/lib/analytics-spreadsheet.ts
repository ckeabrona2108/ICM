/**
 * The distributor's cabinet exports analytics as .xlsx; the import reads CSV. Turns the first sheet
 * into CSV text: dates become YYYY-MM-DD (also Excel day numbers in a date column), numbers stay raw.
 */
import * as XLSX from "xlsx";

const DATE_HEADERS = new Set(["date", "day", "report date", "дата", "день", "дата отчета", "дата отчёта"]);

export function isSpreadsheetFileName(fileName: string): boolean {
  return /\.(xlsx|xls|xlsm|ods)$/iu.test(fileName.trim());
}

function csvCell(value: string): string {
  return /[",\n\r]/u.test(value) ? `"${value.replace(/"/gu, '""')}"` : value;
}

function toIsoDate(date: Date): string {
  // xlsx builds dates in local time; shift by the offset so 2026-11-01 stays 2026-11-01.
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 10);
}

export function spreadsheetToAnalyticsCsv(buffer: ArrayBuffer | Buffer): string {
  const workbook = XLSX.read(buffer, { type: buffer instanceof ArrayBuffer ? "array" : "buffer", cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
  if (!sheet) return "";
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
  const headerIndex = matrix.findIndex((row) => row.filter((cell) => String(cell ?? "").trim()).length >= 2);
  if (headerIndex < 0) return "";
  const headers = matrix[headerIndex].map((cell) => String(cell ?? "").trim());
  const dateColumns = new Set(
    headers
      .map((header, index) => (DATE_HEADERS.has(header.toLowerCase().replace(/ё/gu, "е")) ? index : -1))
      .filter((index) => index >= 0)
  );

  const lines = [headers.map(csvCell).join(",")];
  for (let rowIndex = headerIndex + 1; rowIndex < matrix.length; rowIndex += 1) {
    const row = matrix[rowIndex];
    if (!row.some((cell) => String(cell ?? "").trim())) continue;
    const cells = headers.map((_header, index) => {
      const value = row[index];
      if (value instanceof Date) return toIsoDate(value);
      if (dateColumns.has(index) && typeof value === "number" && value > 30_000 && value < 80_000) {
        return new Date(Math.round((value - 25_569) * 86_400_000)).toISOString().slice(0, 10);
      }
      return csvCell(String(value ?? "").trim());
    });
    lines.push(cells.join(","));
  }
  return lines.join("\n");
}
