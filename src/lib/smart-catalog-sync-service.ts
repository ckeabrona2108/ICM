// @ts-nocheck
import { markLegacyStale } from "@/lib/legacy/stale";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import * as XLSX from "xlsx";

import { distributeAmount, reportDateIso } from "@/lib/report-line-amounts";
import {
  detectDecimalSign,
  detectReportFileKind,
  readAmountText,
  readPdfTable,
  readWorkbookTables,
  type ReportFileKind
} from "@/lib/royalty-report-file";

import {
  SMART_CATALOG_UPDATABLE_FIELDS,
  SMART_COLUMN_PRIORITY,
  SMART_COLUMN_SYNONYMS,
  SMART_DEFAULT_PLATFORM_COMMISSION_RATE,
  type SmartCanonicalColumn
} from "@/lib/smart-catalog-sync-config";
import { createAdminLog } from "@/lib/admin-log-service";
import { readGlobalCommissionRate } from "@/lib/commission-settings";
import {
  COMMISSION_BASIS_KEY,
  describeCommissionBasis,
  readCommissionBasis,
  readGlobalCommissionPayment,
  resolveReleasePartnerCommission,
  resolveReleaseTariffCommission,
  type ResolvedCommission
} from "@/lib/tariff-commission";
import { normalizeAnalyticsUpc } from "@/lib/analytics-upc";
import { isReleaseCopyClosed } from "@/lib/release-deletion-state";
import { readReleaseCopySourceId } from "@/lib/release-resubmission";
import { prisma } from "@/lib/prisma";
import {
  SUPPLEMENT_FILE_FORMAT,
  SUPPLEMENT_KIND,
  SUPPLEMENT_RULES,
  collectClaimedSourceRowIds,
  describeSourceRollbackBlock,
  findActiveSupplementsOf,
  groupSupplementCandidates,
  groupUnallocatedRows,
  readSupplementSummary,
  summarizeUnallocated,
  supplementReportComment,
  type CandidateRow
} from "@/lib/finance-unallocated";
import {
  describeReportPayoutConflicts,
  findReportPayoutConflicts,
  getPayoutPeriods,
  isActivePayoutStatus
} from "@/lib/payout-request";
import { isPrismaTableMissingError } from "@/lib/prisma-errors";
import {
  REPORT_PAYLOAD_DESCRIPTION,
  buildStoredUserReportPayload,
  type UserReportLineItem
} from "@/lib/report-service";

const iconvLite = require("iconv-lite") as {
  decode: (buffer: Buffer, encoding: string) => string;
};

type SmartImportKind = "catalog" | "finance";

type ParsedSheet = {
  fileFormat: ReportFileKind;
  encoding: string | null;
  delimiter: string | null;
  headerRowIndex: number;
  headers: string[];
  rows: Array<Record<string, string>>;
  meta?: ParsedSheetMeta;
};

/** What surrounds the table itself: label/value lines above the header and the totals line under it. */
type ParsedSheetMeta = {
  preamble: Array<{ label: string; value: string }>;
  footerTotals: Record<string, number>;
  skippedFooterRows: number;
  /** What the admin must check before applying: the file has no per-platform lines, and the like. */
  notes?: string[];
};

type DetectedColumnMap = Partial<Record<SmartCanonicalColumn, string>>;

type MatchOutcome = {
  action:
    | "MATCH"
    | "UPDATE"
    | "CREATE"
    | "CONFLICT"
    | "SKIP"
    | "ERROR"
    | "NEEDS_REVIEW";
  confidence: number;
  reason: string;
  rule?: string | null;
  matchedReleaseId?: string | null;
  matchedTrackId?: string | null;
  release?: Record<string, unknown> | null;
  track?: Record<string, unknown> | null;
  ownerUserId?: string | null;
  /** Who the row most likely belongs to, when only a person can tell. */
  suggestion?: FinanceSuggestion;
};

type SmartMatchContext = {
  isrcMatches: Map<string, Promise<any[]>>;
  upcTrackMatches: Map<string, Promise<any | null>>;
  upcTitleMatches: Map<string, Promise<any[]>>;
  titleMatches: Map<string, Promise<any[]>>;
  ownerMatches: Map<string, Promise<any | null>>;
  releaseByUpc: Map<string, Promise<any | null>>;
  matchResults: Map<string, Promise<MatchOutcome>>;
};

type NormalizedRow = Partial<Record<SmartCanonicalColumn, string>> & {
  row_number: number;
  entity_type?: "release" | "track";
};

type PreviewRow = {
  row_number: number;
  action: MatchOutcome["action"];
  confidence_score: number;
  raw_data: Record<string, unknown>;
  normalized_data: Record<string, unknown>;
  detected_match_rule?: string | null;
  error_message?: string | null;
  matched_release_id?: string | null;
  matched_track_id?: string | null;
  owner_user_id?: string | null;
};

type FinancialApplyState = {
  previousBalances: Record<string, number>;
  financeReportIds: string[];
  transactionIds: string[];
  royaltyIds: string[];
  royaltyTransactionIds: string[];
  commissionIds: string[];
  balanceTransactionIds: string[];
  reportQuarter?: number | null;
  reportYear?: number | null;
};

type FinancialApplyContext = {
  commissionRates: Map<string, ResolvedCommission>;
};

type FinancialAllocationAdjustment = {
  rowId: string;
  netAmount: number;
};

type FinancialReportSelection = {
  reportQuarter: number | null;
  reportYear: number | null;
};

function normalizeReportQuarter(value: unknown): number | null {
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 4) {
    return null;
  }
  return numeric;
}

function normalizeReportYear(value: unknown): number | null {
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < 2000 || numeric > 3000) {
    return null;
  }
  return numeric;
}

export function resolveSelectedReportQuarterPeriod(input: {
  quarter?: number | null;
  year?: number | null;
}): { periodStart: Date; periodEnd: Date } | null {
  const quarter = normalizeReportQuarter(input.quarter);
  const year = normalizeReportYear(input.year);
  if (!quarter || !year) return null;

  const startMonth = (quarter - 1) * 3;
  return {
    periodStart: new Date(Date.UTC(year, startMonth, 1, 0, 0, 0, 0)),
    periodEnd: new Date(Date.UTC(year, startMonth + 3, 0, 23, 59, 59, 999))
  };
}

/** Confirmed finance imports that created a report for these users in the given quarter, by user. */
async function findConfirmedImportsForReportPeriod(params: {
  userIds: string[];
  quarter: number | null;
  year: number | null;
  excludeImportId: string;
}): Promise<Map<string, string[]>> {
  const imports = await prisma.financial_imports.findMany({
    where: {
      id: { not: params.excludeImportId },
      status: "CONFIRMED",
      rows: { some: { user_id: { in: params.userIds } } }
    },
    select: {
      id: true,
      source_file_name: true,
      rows: { where: { user_id: { in: params.userIds } }, select: { user_id: true } }
    }
  });
  const selections = await resolveFinancialReportSelections(imports.map((item) => item.id));
  const byUser = new Map<string, string[]>();
  for (const item of imports) {
    const selection = selections.get(item.id);
    if (selection && (selection.reportQuarter !== params.quarter || selection.reportYear !== params.year)) continue;
    for (const row of item.rows) {
      if (!row.user_id) continue;
      const files = byUser.get(row.user_id) ?? [];
      if (!files.includes(item.source_file_name)) files.push(item.source_file_name);
      byUser.set(row.user_id, files);
    }
  }
  return byUser;
}

export function describeDuplicateFinancialReports(params: {
  quarter: number | null;
  year: number | null;
  reports: Array<{ userLabel: string; amount: number; createdAt: Date; sourceFiles: string[] }>;
}): string {
  const period = params.quarter && params.year ? `${params.quarter} квартал ${params.year}` : "выбранный период";
  const lines = params.reports.slice(0, 10).map((report) => {
    const amount = report.amount.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const date = report.createdAt.toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });
    const source = report.sourceFiles.length
      ? `импорт «${report.sourceFiles.join("», «")}»`
      : "не из импорта — загружен вручную";
    return `${report.userLabel} — ${amount} ₽, создан ${date}, ${source}`;
  });
  const more = params.reports.length > 10 ? ` И ещё ${params.reports.length - 10}.` : "";
  return (
    `За ${period} отчёт уже есть: ${lines.join("; ")}.${more} ` +
    "Откатите тот импорт (или удалите отчёт на странице /admin/reports) либо выберите другой квартал."
  );
}

export function getDuplicateFinancialReportUserIds(
  importedUserIds: string[],
  existingReports: Array<{ userId: string }>
): string[] {
  const importedIds = new Set(importedUserIds);
  return Array.from(
    new Set(existingReports.map((report) => report.userId).filter((userId) => importedIds.has(userId)))
  );
}

function readFinancialReportSelection(metadata: unknown): FinancialReportSelection | null {
  if (!metadata || typeof metadata !== "object") return null;
  const record = metadata as Record<string, unknown>;
  const reportQuarter = normalizeReportQuarter(record.reportQuarter);
  const reportYear = normalizeReportYear(record.reportYear);
  if (!reportQuarter || !reportYear) return null;
  return { reportQuarter, reportYear };
}

async function resolveFinancialReportSelections(importIds: string[]): Promise<Map<string, FinancialReportSelection>> {
  if (!importIds.length) return new Map();

  const history = await prisma.import_history.findMany({
    where: {
      import_type: "finance",
      import_id: { in: importIds },
      action: { in: ["APPLY", "ROLLBACK"] }
    },
    orderBy: { created_at: "desc" },
    select: {
      import_id: true,
      metadata: true
    }
  });

  const selections = new Map<string, FinancialReportSelection>();
  for (const item of history) {
    if (selections.has(item.import_id)) continue;
    const selection = readFinancialReportSelection(item.metadata);
    if (selection) selections.set(item.import_id, selection);
  }
  return selections;
}

function attachFinancialReportSelection<T extends { id: string }>(
  item: T,
  selections: Map<string, FinancialReportSelection>
): T & Partial<FinancialReportSelection> {
  const selection = selections.get(item.id);
  return selection ? { ...item, ...selection } : item;
}

const CATALOG_IMPORT_INCLUDE = {
  rows: {
    orderBy: { row_number: "asc" }
  },
  conflicts: {
    orderBy: { created_at: "asc" }
  },
  logs: {
    orderBy: { created_at: "asc" }
  }
} as const;

const FINANCIAL_IMPORT_INCLUDE = {
  rows: {
    orderBy: { row_number: "asc" },
    include: {
      matched_release: true,
      matched_track: true,
      user: true
    }
  },
  matching_logs: {
    orderBy: { created_at: "asc" }
  }
} as const;

const SMART_IMPORT_DELETE_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 60_000
} as const;

export function shouldRollbackFinancialImportBeforeDelete(status: unknown): boolean {
  return status === "CONFIRMED";
}

function createSmartMatchContext(): SmartMatchContext {
  return {
    isrcMatches: new Map(),
    upcTrackMatches: new Map(),
    upcTitleMatches: new Map(),
    titleMatches: new Map(),
    ownerMatches: new Map(),
    releaseByUpc: new Map(),
    matchResults: new Map()
  };
}

function createFinancialApplyContext(): FinancialApplyContext {
  return {
    commissionRates: new Map()
  };
}

function normalizeToken(input: string | null | undefined): string {
  return String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[_\-./]+/g, " ")
    .replace(/\s+/g, " ");
}

function normalizeCompact(input: string | null | undefined): string {
  return normalizeToken(input).replace(/\s+/g, "");
}

function titleSimilarity(left: string | null | undefined, right: string | null | undefined): number {
  const a = normalizeToken(left);
  const b = normalizeToken(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (normalizeCompact(a) === normalizeCompact(b)) return 0.98;

  const leftTokens = new Set(a.split(" ").filter(Boolean));
  const rightTokens = new Set(b.split(" ").filter(Boolean));
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  const union = new Set([...leftTokens, ...rightTokens]).size || 1;
  const jaccard = intersection / union;

  if (a.includes(b) || b.includes(a)) {
    return Math.max(jaccard, 0.86);
  }

  return jaccard;
}

function confidenceFromSimilarity(similarity: number): number {
  return Math.max(0, Math.min(100, Math.round(similarity * 100)));
}

function detectDelimiter(text: string): string {
  const sample = text
    .split(/\r?\n/)
    .slice(0, 5)
    .join("\n");

  const delimiters = [",", ";", "\t", "|"];
  let winner = ",";
  let score = -1;

  for (const delimiter of delimiters) {
    const delimiterScore = sample.split("\n").reduce((sum, line) => {
      return sum + Math.max(0, line.split(delimiter).length - 1);
    }, 0);
    if (delimiterScore > score) {
      score = delimiterScore;
      winner = delimiter;
    }
  }

  return winner;
}

function decodeBuffer(buffer: Buffer): { text: string; encoding: string } {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return {
      text: buffer.toString("utf8").replace(/^\uFEFF/, ""),
      encoding: "utf-8-bom"
    };
  }

  const utf8 = buffer.toString("utf8");
  const replacementCharCount = (utf8.match(/\uFFFD/g) ?? []).length;
  if (replacementCharCount === 0) {
    return {
      text: utf8,
      encoding: "utf-8"
    };
  }

  return {
    text: iconvLite.decode(buffer, "win1251"),
    encoding: "windows-1251"
  };
}

function parseDelimitedRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const nextChar = text[index + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        cell += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (!inQuotes && char === delimiter) {
      row.push(cell.trim());
      cell = "";
      continue;
    }

    if (!inQuotes && (char === "\n" || char === "\r")) {
      if (char === "\r" && nextChar === "\n") {
        index += 1;
      }
      row.push(cell.trim());
      cell = "";
      if (row.some((entry) => entry !== "")) {
        rows.push(row);
      }
      row = [];
      continue;
    }

    cell += char;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((entry) => entry !== "")) {
      rows.push(row);
    }
  }

  return rows.filter((entries) => entries.some((entry) => entry.trim() !== ""));
}

const FOOTER_TOTAL_CELL = /^(итого|всего|total|grand total)\s*:?$/i;
const HEADER_SCAN_ROWS = 30;
const MIN_DETECTED_HEADER_COLUMNS = 3;

/**
 * Distributor reports often start with a few "Контрагент: …" lines before the real table header.
 * Picks the first row (within the first 30) that looks most like a header; -1 when nothing does.
 */
export function findHeaderRowIndex(matrix: string[][]): number {
  let bestIndex = -1;
  let bestCount = 0;
  const limit = Math.min(matrix.length, HEADER_SCAN_ROWS);
  for (let index = 0; index < limit; index += 1) {
    const count = Object.keys(detectSmartColumns(matrix[index] ?? [])).length;
    if (count >= MIN_DETECTED_HEADER_COLUMNS && count > bestCount) {
      bestIndex = index;
      bestCount = count;
    }
  }
  return bestIndex;
}

function isFooterTotalRow(cells: string[]): boolean {
  return cells.some((cell) => FOOTER_TOTAL_CELL.test(String(cell ?? "").trim()));
}

function readPreamble(rows: string[][]): ParsedSheetMeta["preamble"] {
  const preamble: ParsedSheetMeta["preamble"] = [];
  for (const cells of rows) {
    const filled = cells.map((cell) => String(cell ?? "").trim()).filter(Boolean);
    if (filled.length === 0) continue;
    const [first, ...rest] = filled;
    const label = first.replace(/:\s*$/, "").trim();
    const value = rest.join(" ").trim();
    if (label) preamble.push({ label, value });
  }
  return preamble;
}

function buildRecordsFromMatrix(matrix: string[][], delimiter: string | null): ParsedSheet {
  const detectedHeaderIndex = findHeaderRowIndex(matrix);
  const headerIndex = detectedHeaderIndex > 0 ? detectedHeaderIndex : 0;
  const firstRow = matrix[headerIndex] ?? [];
  const hasHeaders =
    detectedHeaderIndex >= 0 ||
    (firstRow.length > 0 &&
      new Set(firstRow.map((value) => normalizeToken(value)).filter(Boolean)).size >=
        Math.max(1, Math.floor(firstRow.length / 2)));

  const headers = hasHeaders
    ? firstRow.map((header, index) => header || `Column ${index + 1}`)
    : firstRow.map((_, index) => `Column ${index + 1}`);
  const bodyRows = hasHeaders ? matrix.slice(headerIndex + 1) : matrix;
  const footerTotals: Record<string, number> = {};
  let skippedFooterRows = 0;
  const dataRows = bodyRows.filter((cells) => {
    if (!isFooterTotalRow(cells)) return true;
    skippedFooterRows += 1;
    headers.forEach((header, headerIndex) => {
      const value = String(cells[headerIndex] ?? "").trim();
      if (!value || FOOTER_TOTAL_CELL.test(value)) return;
      const numeric = numberFromLoose(value);
      if (numeric || /^0+([.,]0+)?$/.test(value)) {
        footerTotals[header] = Number(((footerTotals[header] ?? 0) + numeric).toFixed(2));
      }
    });
    return false;
  });

  const rows = dataRows.map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, headerIndex) => {
      record[header] = String(cells[headerIndex] ?? "").trim();
    });
    return record;
  });

  return {
    fileFormat: delimiter === "\t" ? "tsv" : "csv",
    encoding: null,
    delimiter,
    headerRowIndex: hasHeaders ? headerIndex : -1,
    headers,
    rows,
    meta: {
      preamble: hasHeaders ? readPreamble(matrix.slice(0, headerIndex)) : [],
      footerTotals,
      skippedFooterRows
    }
  };
}

function headerScore(cells: string[]): number {
  const columns = detectSmartColumns(cells);
  const count = Object.keys(columns).length;
  // A table of sales names what was sold and has a number to add up; a cover page or a rate list doesn't.
  const sold = columns.title || columns.upc || columns.isrc || columns.internal_code;
  const measured = columns.quantity || columns.streams || columns.royalty_total || columns.royalty_author || columns.royalty_related || columns.gross_amount;
  return sold && measured ? count + 10 : count;
}

/**
 * The report's own table among the sheets: the act may come first and the details second. Sheets
 * with exactly the same header (one per month or label) are read together.
 */
function pickWorkbookTable(tables: string[][][]): string[][] {
  const ranked = tables.map((table) => {
    const index = findHeaderRowIndex(table);
    return { table, index, score: index < 0 ? 0 : headerScore(table[index] ?? []), key: (table[index] ?? []).map(normalizeToken).join("|") };
  });
  const best = ranked.reduce((left, right) => (right.score > left.score ? right : left), ranked[0]);
  if (!best || best.score === 0) return tables[0] ?? [];
  const same = ranked.filter((item) => item !== best && item.index >= 0 && item.key === best.key);
  return [...best.table, ...same.flatMap((item) => item.table.slice(item.index + 1))];
}

export async function parseInputFile(fileName: string, arrayBuffer: ArrayBuffer | Buffer): Promise<ParsedSheet> {
  const buffer = Buffer.isBuffer(arrayBuffer) ? arrayBuffer : Buffer.from(arrayBuffer);
  const fileFormat = detectReportFileKind(fileName, buffer);

  if (fileFormat === "pdf") {
    const table = await readPdfTable(buffer, headerScore);
    if (table.length < 2) throw new Error("В этом PDF не нашлась таблица с начислениями. Загрузите отчёт в Excel.");
    const parsed = buildRecordsFromMatrix(table, null);
    const columns = detectSmartColumns(parsed.headers);
    const notes: string[] = [];
    if (!columns.platform) {
      notes.push("В этом PDF только итоги по трекам: нет площадок, видов использования и месяцев. Для полной детализации загрузите Excel за тот же квартал.");
    }
    if (parsed.headers.some((header) => /^вал(\s|$)/iu.test(header.trim()))) {
      notes.push("Суммы в файле подписаны «Вал». Проверьте, что это уже ваше вознаграждение, а не сбор до удержания дистрибьютора: иначе артистам начислится больше, чем вы получили.");
    }
    return { ...parsed, fileFormat, delimiter: null, meta: { ...parsed.meta, notes } };
  }

  if (fileFormat === "xlsx" || fileFormat === "ods") {
    return { ...buildRecordsFromMatrix(pickWorkbookTable(readWorkbookTables(buffer)), null), fileFormat, encoding: null, delimiter: null };
  }

  const decoded = decodeBuffer(buffer);
  const delimiter = fileFormat === "tsv" ? "\t" : detectDelimiter(decoded.text);
  const matrix = parseDelimitedRows(decoded.text, delimiter);
  const parsed = buildRecordsFromMatrix(matrix, delimiter);

  return {
    ...parsed,
    fileFormat,
    encoding: decoded.encoding,
    delimiter,
    headerRowIndex: parsed.headerRowIndex < 0 ? 0 : parsed.headerRowIndex
  };
}

export function detectSmartColumns(headers: string[]): DetectedColumnMap {
  const candidatesByHeader = new Map<
    string,
    Array<{ canonical: SmartCanonicalColumn; score: number }>
  >();

  for (const canonical of SMART_COLUMN_PRIORITY) {
    let bestHeader: string | null = null;
    let bestScore = 0;

    for (const header of headers) {
      const normalizedHeader = normalizeToken(header);
      if (!normalizedHeader) continue;

      for (const candidate of SMART_COLUMN_SYNONYMS[canonical]) {
        const normalizedCandidate = normalizeToken(candidate);
        let score = 0;

        if (canonical === "isrc" && !/\bisrc\b|код трека/.test(normalizedHeader)) {
          continue;
        }

        if (canonical === "upc" && !/\bupc\b|\bean\b|штрихкод|barcode/.test(normalizedHeader)) {
          continue;
        }

        if (normalizedHeader === normalizedCandidate) {
          score = 1;
        } else if (normalizedHeader.includes(normalizedCandidate)) {
          score = 0.92;
        } else if (normalizedCandidate.includes(normalizedHeader)) {
          score = 0.88;
        } else {
          score = titleSimilarity(normalizedHeader, normalizedCandidate) * 0.9;
        }

        if (score > bestScore) {
          bestScore = score;
          bestHeader = header;
        }
      }
    }

    if (bestHeader && bestScore >= 0.8) {
      const current = candidatesByHeader.get(bestHeader) ?? [];
      current.push({ canonical, score: bestScore });
      candidatesByHeader.set(bestHeader, current);
    }
  }

  const map: DetectedColumnMap = {};
  for (const [header, candidates] of candidatesByHeader.entries()) {
    const winner = candidates.sort((left, right) => right.score - left.score)[0];
    if (winner) {
      map[winner.canonical] = header;
    }
  }

  return map;
}

function normalizeBoolean(value: string | undefined): string | undefined {
  const normalized = normalizeToken(value);
  if (!normalized) return undefined;
  if (["true", "yes", "1", "explicit", "да", "цензура", "нецензурный"].includes(normalized)) {
    return "true";
  }
  if (["false", "no", "0", "clean", "нет"].includes(normalized)) {
    return "false";
  }
  return undefined;
}

/** A row whose code and names disagree: it waits for a person. */
export const FINANCE_CHECK_RULE = "FINANCIAL_CODE_CHECK";

const ISRC_PATTERN = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/i;

function isGutInUpcColumn(upc: string | null | undefined): boolean {
  return /^GUT\s*\d{4,6}$/iu.test(String(upc ?? "").trim());
}

function withGutFromUpcColumn(row: NormalizedRow): NormalizedRow {
  return { ...row, internal_code: row.internal_code || String(row.upc).replace(/\s+/gu, "").toUpperCase(), upc: undefined };
}

function normalizeRow(
  raw: Record<string, string>,
  detectedColumns: DetectedColumnMap,
  rowNumber: number
): NormalizedRow {
  const normalized: NormalizedRow = { row_number: rowNumber };

  for (const [canonical, sourceColumn] of Object.entries(detectedColumns)) {
    const key = canonical as SmartCanonicalColumn;
    const value = String(raw[sourceColumn] ?? "").trim();
    if (!value) continue;

    if (key === "explicit") {
      normalized[key] = normalizeBoolean(value) ?? value;
      continue;
    }

    normalized[key] = value;
  }

  // Mixed "code/ISRC" columns: keep real ISRCs as ISRC and distributor codes (GUT12980) as the internal code.
  if (normalized.isrc && !ISRC_PATTERN.test(normalized.isrc.replace(/[\s-]/g, ""))) {
    normalized.internal_code ??= normalized.isrc;
    delete normalized.isrc;
  }
  if (normalized.internal_code && !normalized.isrc && ISRC_PATTERN.test(normalized.internal_code.replace(/[\s-]/g, ""))) {
    normalized.isrc = normalized.internal_code.replace(/[\s-]/g, "").toUpperCase();
  }

  // The other way round: our GUT code standing in the UPC column.
  if (isGutInUpcColumn(normalized.upc)) Object.assign(normalized, withGutFromUpcColumn(normalized));

  // "Код" may hold the UPC itself instead of a distributor code.
  if (!normalized.upc && normalized.internal_code) {
    const digits = normalizeAnalyticsUpc(normalized.internal_code);
    if (/^\d{12,14}$/u.test(digits)) {
      normalized.upc = digits;
      delete normalized.internal_code;
    }
  }
  for (const key of ["release_date", "end_date", "usage_period"] as const) {
    const iso = normalized[key] ? reportDateIso(normalized[key]) : null;
    if (iso) normalized[key] = iso;
  }

  const hasTrackSignals = Boolean(normalized.isrc || normalized.track_number || normalized.title);
  normalized.entity_type = hasTrackSignals ? "track" : "release";
  return normalized;
}

function rowPreviewPayload(
  normalized: NormalizedRow,
  match: MatchOutcome,
  currentValues: Record<string, unknown>,
  incomingValues: Record<string, unknown>,
  extra: Record<string, unknown> = {}
) {
  return {
    ...normalized,
    __preview: {
      status: match.action,
      confidence: match.confidence,
      reason: match.reason,
      current_values: currentValues,
      incoming_values: incomingValues,
      ...extra
    }
  };
}

function numberFromLoose(value: string | number | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (!value) return 0;

  const compact = String(value)
    .trim()
    .replace(/[\s\u00a0\u202f]/g, "")
    .replace(/[−–]/g, "-")
    .replace(/[^\d,.-]/g, "");
  if (!compact) return 0;

  const lastComma = compact.lastIndexOf(",");
  const lastDot = compact.lastIndexOf(".");
  let normalized = compact;

  if (lastComma !== -1 && lastDot !== -1) {
    // The rightmost separator is decimal: 78.885,00 and 78,885.00 are both valid.
    normalized = lastComma > lastDot
      ? compact.replace(/\./g, "").replace(",", ".")
      : compact.replace(/,/g, "");
  } else if (lastComma !== -1) {
    normalized = /^-?(?!0)\d{1,3}(?:,\d{3})+$/.test(compact)
      ? compact.replace(/,/g, "")
      : compact.replace(",", ".");
  } else if (/^-?(?!0)\d{1,3}(?:\.\d{3})+$/.test(compact)) {
    normalized = compact.replace(/\./g, "");
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function optionalNumberFromLoose(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
    return null;
  }

  return roundPart(numberFromLoose(value));
}

/** Parts of a kopeck are kept on single lines: thousands of 0.004 lines add up to real money. */
function roundPart(value: number): number {
  return Number(value.toFixed(6));
}

function resolveFinancialNetAmount(source: Record<string, unknown>): number {
  const royaltyTotal = numberFromLoose(source.royalty_total as string | number | null | undefined);
  if (royaltyTotal) return royaltyTotal;

  const royaltyAuthor = numberFromLoose(source.royalty_author as string | number | null | undefined);
  const royaltyRelated = numberFromLoose(source.royalty_related as string | number | null | undefined);
  const combinedRoyalty = roundPart(royaltyAuthor + royaltyRelated);
  if (combinedRoyalty) return combinedRoyalty;

  return numberFromLoose(source.gross_amount as string | number | null | undefined);
}

function getTransactionRepo<T = unknown>(tx: Prisma.TransactionClient, key: string): T | null {
  const repo = (tx as unknown as Record<string, unknown>)[key];
  return repo ? (repo as T) : null;
}

function getClientRepo<T = unknown>(client: unknown, key: string): T | null {
  const repo = (client as Record<string, unknown>)[key];
  return repo ? (repo as T) : null;
}

async function hasIcecreamTable(
  tx: Prisma.TransactionClient,
  tableName: string
): Promise<boolean> {
  try {
    const rows = await tx.$queryRaw<Array<{ exists: boolean }>>`
      select exists (
        select 1
        from information_schema.tables
        where table_schema = 'icecream' and table_name = ${tableName}
      ) as "exists"
    `;
    return Boolean(rows[0]?.exists);
  } catch (error) {
    if (isPrismaTableMissingError(error)) {
      return false;
    }
    throw error;
  }
}

function requireClientRepo<T = unknown>(client: unknown, key: string, context: string): T {
  const repo = getClientRepo<T>(client, key);
  if (!repo) {
    throw new Error(`Finance module is unavailable in current schema/client: missing ${key} for ${context}.`);
  }
  return repo;
}

function parseFinancialSourceRowsData(input: unknown): GroupedFinancialSourceRow[] {
  if (!Array.isArray(input)) return [];

  return input
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const source = item as Record<string, unknown>;
      const amount = roundPart(numberFromLoose(source.amount as string | number | null | undefined));
      // Listens that earned nothing yet still belong to the details.
      if (!amount && !numberFromLoose(source.quantity) && !numberFromLoose(source.streams)) return null;

      return {
        rowNumber: Math.max(1, Math.trunc(numberFromLoose(source.rowNumber as string | number | null | undefined))),
        platformName: String(source.platformName ?? "").trim() || "Без площадки",
        title: String(source.title ?? "").trim() || null,
        amount,
        artistName: String(source.artistName ?? "").trim() || null,
        labelName: String(source.labelName ?? "").trim() || null,
        usagePeriod: String(source.usagePeriod ?? "").trim() || null,
        rightsType: String(source.rightsType ?? "").trim() || null,
        territory: String(source.territory ?? "").trim() || null,
        contentType: String(source.contentType ?? "").trim() || null,
        usageType: String(source.usageType ?? "").trim() || null,
        quantity: numberFromLoose(source.quantity as string | number | null | undefined) || null,
        streams: numberFromLoose(source.streams as string | number | null | undefined) || null,
        paidStreams: numberFromLoose(source.paidStreams as string | number | null | undefined) || null,
        authorAmount: optionalNumberFromLoose(source.authorAmount as string | number | null | undefined),
        relatedAmount: optionalNumberFromLoose(source.relatedAmount as string | number | null | undefined),
        albumTitle: String(source.albumTitle ?? "").trim() || null,
        lyricsAuthor: String(source.lyricsAuthor ?? "").trim() || null,
        musicAuthor: String(source.musicAuthor ?? "").trim() || null,
        authorRightsShare: optionalNumberFromLoose(source.authorRightsShare as string | number | null | undefined),
        relatedRightsShare: optionalNumberFromLoose(source.relatedRightsShare as string | number | null | undefined),
        isrc: String(source.isrc ?? "").trim() || null,
        licenseeCode: String(source.licenseeCode ?? "").trim() || null,
        periodStart: String(source.periodStart ?? "").trim() || null,
        periodEnd: String(source.periodEnd ?? "").trim() || null
      } satisfies GroupedFinancialSourceRow;
    })
    .filter((item): item is GroupedFinancialSourceRow => Boolean(item));
}

function resolveNetRightsAmounts(params: {
  netAmount: number;
  authorAmount: number | null;
  relatedAmount: number | null;
}) {
  const grossRightsAmount = (params.authorAmount ?? 0) + (params.relatedAmount ?? 0);
  if (grossRightsAmount <= 0) {
    return { authorAmount: params.authorAmount, relatedAmount: params.relatedAmount };
  }

  if (params.authorAmount !== null && params.relatedAmount !== null) {
    const authorAmount = Number((params.authorAmount * params.netAmount / grossRightsAmount).toFixed(2));
    return {
      authorAmount,
      relatedAmount: Number((params.netAmount - authorAmount).toFixed(2))
    };
  }

  return params.authorAmount !== null
    ? { authorAmount: params.netAmount, relatedAmount: null }
    : { authorAmount: null, relatedAmount: params.netAmount };
}

export function buildFinancialImportDetailsExportRows(rows: Array<Record<string, unknown>>) {
  const detailRows = rows.flatMap((row) => {
    const rawData = row.raw_data as Record<string, unknown> | null;
    const normalizedData = row.normalized_data as Record<string, unknown> | null;
    const incoming = (normalizedData?.__preview as Record<string, unknown> | undefined)?.incoming_values as
      | Record<string, unknown>
      | undefined;
    const sourceRows = parseFinancialSourceRowsData(rawData?.SourceRowsData);
    const grossAmount = Number(numberFromLoose(row.gross_amount as string | number | null | undefined).toFixed(2));
    const storedNetAmount = Number(numberFromLoose(row.net_amount as string | number | null | undefined).toFixed(2));
    const commissionAmount = Number(numberFromLoose(row.commission_amount as string | number | null | undefined).toFixed(2));
    const commissionRate = Number(numberFromLoose(row.commission_rate as string | number | null | undefined).toFixed(4));
    const canApply = Boolean(row.user_id && ["MATCH", "UPDATE", "NEEDS_REVIEW"].includes(String(row.action ?? "")));
    const effectiveGrossAmount = grossAmount || resolveFinancialNetAmount(incoming ?? {});
    const effectiveNetAmount = canApply ? storedNetAmount : effectiveGrossAmount;
    const details = sourceRows.length > 0
      ? sourceRows
      : [{
          rowNumber: 1,
          platformName: String((incoming?.platform as string | undefined) ?? "").trim() || "Без площадки",
          title: String((incoming?.title as string | undefined) ?? "").trim() || null,
          amount: effectiveGrossAmount,
          artistName: String((incoming?.artist as string | undefined) ?? "").trim() || null,
          labelName: String((incoming?.label as string | undefined) ?? "").trim() || null,
          usagePeriod: String((incoming?.usage_period as string | undefined) ?? "").trim() || null,
          rightsType: String((incoming?.rights_type as string | undefined) ?? "").trim() || null,
          territory: String((incoming?.territory as string | undefined) ?? "").trim() || null,
          contentType: String((incoming?.content_type as string | undefined) ?? "").trim() || null,
          usageType: String((incoming?.usage_type as string | undefined) ?? "").trim() || null,
          quantity: optionalNumberFromLoose(incoming?.quantity as string | number | null | undefined),
          streams: optionalNumberFromLoose(incoming?.streams as string | number | null | undefined),
          paidStreams: optionalNumberFromLoose(incoming?.paid_streams as string | number | null | undefined),
          authorAmount: optionalNumberFromLoose(incoming?.royalty_author as string | number | null | undefined),
          relatedAmount: optionalNumberFromLoose(incoming?.royalty_related as string | number | null | undefined),
          albumTitle: String((incoming?.album_title as string | undefined) ?? "").trim() || null,
          lyricsAuthor: String((incoming?.lyrics_author as string | undefined) ?? "").trim() || null,
          musicAuthor: String((incoming?.music_author as string | undefined) ?? "").trim() || null,
          authorRightsShare: optionalNumberFromLoose(incoming?.author_rights_share as string | number | null | undefined),
          relatedRightsShare: optionalNumberFromLoose(incoming?.related_rights_share as string | number | null | undefined),
          isrc: String((incoming?.isrc as string | undefined) ?? "").trim() || null,
          licenseeCode: String((incoming?.licensee_code as string | undefined) ?? "").trim() || null,
          periodStart: String((incoming?.release_date as string | undefined) ?? "").trim() || null,
          periodEnd: String((incoming?.end_date as string | undefined) ?? "").trim() || null
        } satisfies GroupedFinancialSourceRow];
    const netAmounts = distributeAmount(effectiveNetAmount, details.map((source) => source.amount));

    return details.map((source, index) => {
      const netAmount = netAmounts[index];
      const rowCommissionAmount = roundPart(source.amount - netAmount);
      const rights = resolveNetRightsAmounts({
        netAmount,
        authorAmount: source.authorAmount,
        relatedAmount: source.relatedAmount
      });

      return {
        UPC: String((incoming?.upc as string | undefined) ?? "").trim(),
        Название: source.title ?? "",
        Исполнитель: source.artistName ?? "",
        Лейбл: source.labelName ?? "",
        "Период использования": source.usagePeriod ?? "",
        "Тип прав": source.rightsType ?? "",
        Территория: source.territory ?? "",
        "Тип контента": source.contentType ?? "",
        Площадка: source.platformName,
        "Вид использования": source.usageType ?? "",
        "Период начала": source.periodStart ?? "",
        "Период окончания": source.periodEnd ?? "",
        Количество: source.quantity ?? "",
        "Все прослушивания": source.streams ?? "",
        "Прослушивания >30 секунд": source.paidStreams ?? "",
        "Название альбома": source.albumTitle ?? "",
        "Автор слов": source.lyricsAuthor ?? "",
        "Автор музыки": source.musicAuthor ?? "",
        "Доля авторских прав Лицензиара": source.authorRightsShare ?? "",
        "Доля смежных прав Лицензиара": source.relatedRightsShare ?? "",
        ISRC: source.isrc ?? "",
        "Код лицензиара": source.licenseeCode ?? "",
        "Вознаграждение Лицензиара (Авторские)": rights.authorAmount ?? "",
        "Вознаграждение Лицензиара (Смежные)": rights.relatedAmount ?? "",
        "Сумма до комиссии": source.amount,
        "Комиссия ICECREAMMUSIC": rowCommissionAmount,
        "Комиссия ICECREAMMUSIC, %": canApply ? Number((commissionRate * 100).toFixed(2)) : 0,
        "Основание комиссии": canApply ? describeCommissionBasis(readCommissionBasis(normalizedData?.[COMMISSION_BASIS_KEY])) : "",
        "К начислению": netAmount,
        "Статус сопоставления": String(row.action ?? "")
      };
    });
  });

  const visibleColumns = new Set<string>();
  for (const row of detailRows) {
    for (const [column, value] of Object.entries(row)) {
      if (value !== null && value !== undefined && value !== "") {
        visibleColumns.add(column);
      }
    }
  }

  return detailRows.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([column]) => visibleColumns.has(column)))
  );
}

export async function buildFinancialImportDetailsWorkbook(params: { importId: string }) {
  let item = await prisma.financial_imports.findUnique({
    where: { id: params.importId },
    include: { rows: { orderBy: { row_number: "asc" } } }
  });
  if (!item) throw new Error("Financial import not found");

  if (item.status === "PREVIEW") {
    item = await recomputeFinancialPreviewSnapshot(params.importId);
  }
  if (!item) throw new Error("Financial import not found");

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(buildFinancialImportDetailsExportRows(item.rows as Array<Record<string, unknown>>));
  worksheet["!cols"] = [
    { wch: 18 }, { wch: 32 }, { wch: 28 }, { wch: 24 }, { wch: 20 }, { wch: 20 },
    { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 30 }, { wch: 30 }, { wch: 20 },
    { wch: 24 }, { wch: 26 }, { wch: 18 }, { wch: 22 }
  ];
  XLSX.utils.book_append_sheet(workbook, worksheet, "Детализация");

  return {
    buffer: XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer,
    fileName: `financial-details-${params.importId}.xlsx`
  };
}

async function mapWithConcurrency<TInput, TOutput>(
  items: TInput[],
  concurrency: number,
  mapper: (item: TInput, index: number) => Promise<TOutput>
): Promise<TOutput[]> {
  if (items.length === 0) return [];

  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array<TOutput>(items.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) {
        return;
      }
      results[index] = await mapper(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}

function parseDateLoose(value: string | null | undefined): Date | null {
  if (!value) return null;
  // 01.04.2025 is the 1st of April; Date would read it as the 4th of January.
  const iso = reportDateIso(value);
  const parsed = new Date(iso ? `${iso}T00:00:00.000Z` : value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function findCatalogMatch(normalized: NormalizedRow): Promise<MatchOutcome> {
  return findCatalogMatchWithContext(normalized, createSmartMatchContext());
}

async function getMemoized<T>(map: Map<string, Promise<T>>, key: string, factory: () => Promise<T>): Promise<T> {
  const cached = map.get(key);
  if (cached) return cached;
  const created = factory();
  map.set(key, created);
  return created;
}

async function findCatalogMatchWithContext(
  normalized: NormalizedRow,
  context: SmartMatchContext
): Promise<MatchOutcome> {
  const title = normalized.title ?? "";
  const artist = normalized.artist ?? "";
  const label = normalized.label ?? "";
  const resultKey = JSON.stringify({
    isrc: normalized.isrc ?? null,
    upc: normalized.upc ?? null,
    track_number: normalized.track_number ?? null,
    title,
    artist,
    label
  });

  return getMemoized(context.matchResults, resultKey, async () => {
    if (normalized.isrc) {
      const candidates = withoutReleaseCopies(await getMemoized(context.isrcMatches, String(normalized.isrc), () =>
        prisma.track.findMany({
          where: { isrc: normalized.isrc },
          include: { release: { include: { user: true } } },
          take: 20
        })
      ));

      if (candidates.length === 1) {
        return {
          action: "MATCH",
          confidence: 100,
          reason: "Matched by ISRC",
          rule: "ISRC",
          matchedReleaseId: candidates[0].releaseId,
          matchedTrackId: candidates[0].id,
          release: candidates[0].release,
          track: candidates[0],
          ownerUserId: candidates[0].release.userId
        };
      }

      if (candidates.length > 1) {
        return {
          action: "CONFLICT",
          confidence: 96,
          reason: "Multiple tracks found by ISRC",
          rule: "ISRC"
        };
      }
    }

    if (normalized.upc && normalized.track_number) {
      const upcTrackKey = `${normalized.upc}::${Math.max(1, Math.trunc(numberFromLoose(normalized.track_number)))}`;
      const candidate = await getMemoized(context.upcTrackMatches, upcTrackKey, () =>
        prisma.track.findFirst({
          where: {
            index: Math.max(1, Math.trunc(numberFromLoose(normalized.track_number))),
            release: { upc: normalized.upc }
          },
          include: { release: true }
        })
      );

      if (candidate) {
        return {
          action: "MATCH",
          confidence: 99,
          reason: "Matched by UPC + Track Number",
          rule: "UPC_TRACK_NUMBER",
          matchedReleaseId: candidate.releaseId,
          matchedTrackId: candidate.id,
          release: candidate.release,
          track: candidate,
          ownerUserId: candidate.release.userId
        };
      }
    }

    if (normalized.upc && title) {
      const upcTitleKey = `${normalized.upc}::${normalizeCompact(title)}`;
      const candidates = await getMemoized(context.upcTitleMatches, upcTitleKey, () =>
        prisma.track.findMany({
          where: {
            release: { upc: normalized.upc },
            title: { contains: title, mode: "insensitive" }
          },
          include: { release: true },
          take: 5
        })
      );
      const best = candidates
        .map((candidate) => ({
          candidate,
          score: titleSimilarity(title, candidate.title)
        }))
        .sort((left, right) => right.score - left.score)[0];

      if (best && best.score >= 0.95) {
        return {
          action: "MATCH",
          confidence: confidenceFromSimilarity(best.score),
          reason: "Matched by UPC + Title",
          rule: "UPC_TITLE",
          matchedReleaseId: best.candidate.releaseId,
          matchedTrackId: best.candidate.id,
          release: best.candidate.release,
          track: best.candidate,
          ownerUserId: best.candidate.release.userId
        };
      }
    }

    if (title) {
      const titleKey = `${normalizeCompact(title.slice(0, 80))}::${normalizeCompact(artist)}::${normalizeCompact(label)}`;
      const candidates = await getMemoized(context.titleMatches, titleKey, () =>
        prisma.track.findMany({
          where: {
            title: { contains: title.slice(0, 80), mode: "insensitive" }
          },
          include: { release: true },
          take: 20
        })
      );

      const scored = candidates
        .map((candidate) => {
          const titleScore = titleSimilarity(title, candidate.title);
          const artistScore = titleSimilarity(artist, candidate.release.performer ?? candidate.release.userId);
          const labelScore = titleSimilarity(label, candidate.release.labelName ?? "");
          const combined = titleScore * 0.65 + artistScore * 0.25 + labelScore * 0.1;
          return { candidate, combined };
        })
        .sort((left, right) => right.combined - left.combined);

      if (scored[0]?.combined >= 0.95 && (!scored[1] || scored[0].combined - scored[1].combined > 0.05)) {
        return {
          action: "MATCH",
          confidence: confidenceFromSimilarity(scored[0].combined),
          reason: "Matched by fuzzy Title + Artist",
          rule: "TITLE_ARTIST",
          matchedReleaseId: scored[0].candidate.releaseId,
          matchedTrackId: scored[0].candidate.id,
          release: scored[0].candidate.release,
          track: scored[0].candidate,
          ownerUserId: scored[0].candidate.release.userId
        };
      }

      if (scored[0]?.combined >= 0.8) {
        return {
          action: "NEEDS_REVIEW",
          confidence: confidenceFromSimilarity(scored[0].combined),
          reason: "Fuzzy match found but needs review",
          rule: "FUZZY_TITLE_ARTIST",
          matchedReleaseId: scored[0].candidate.releaseId,
          matchedTrackId: scored[0].candidate.id,
          release: scored[0].candidate.release,
          track: scored[0].candidate,
          ownerUserId: scored[0].candidate.release.userId
        };
      }
    }

    const ownerKey = `${normalizeCompact(label)}::${normalizeCompact(artist || label)}`;
    const ownerByLabel = label
      ? await getMemoized(context.ownerMatches, ownerKey, () =>
          prisma.user.findFirst({
            where: {
              OR: [
                { label: { equals: label, mode: "insensitive" } },
                { name: { equals: artist || label, mode: "insensitive" } }
              ]
            },
            select: { id: true, label: true, name: true }
          })
        )
      : null;

    return {
      action: "CREATE",
      confidence: ownerByLabel ? 82 : 60,
      reason: ownerByLabel
        ? "No exact catalog match found. A plausible owner was resolved for create flow."
        : "No match found in catalog.",
      rule: ownerByLabel ? "CREATE_MISSING" : "NOT_FOUND",
      ownerUserId: ownerByLabel?.id ?? null
    };
  });
}

function extractComparableValues(normalized: NormalizedRow) {
  return {
    title: normalized.title ?? null,
    artist: normalized.artist ?? null,
    label: normalized.label ?? null,
    upc: normalized.upc ?? null,
    isrc: normalized.isrc ?? null,
    release_date: normalized.release_date ?? null,
    genre: normalized.genre ?? null,
    language: normalized.language ?? null,
    explicit: normalized.explicit ?? null,
    track_number: normalized.track_number ?? null
  };
}

function extractFinancialIncomingValues(normalized: NormalizedRow) {
  return {
    ...extractComparableValues(normalized),
    platform: normalized.platform ?? null,
    usage_period: normalized.usage_period ?? null,
    rights_type: normalized.rights_type ?? null,
    territory: normalized.territory ?? null,
    content_type: normalized.content_type ?? null,
    usage_type: normalized.usage_type ?? null,
    quantity: normalized.quantity ?? null,
    streams: normalized.streams ?? null,
    paid_streams: normalized.paid_streams ?? null,
    gross_amount: normalized.gross_amount ?? null,
    album_title: normalized.album_title ?? null,
    lyrics_author: normalized.lyrics_author ?? null,
    music_author: normalized.music_author ?? null,
    author_rights_share: normalized.author_rights_share ?? null,
    related_rights_share: normalized.related_rights_share ?? null,
    licensee_code: normalized.licensee_code ?? null,
    internal_code: normalized.internal_code ?? null,
    royalty_author: normalized.royalty_author ?? null,
    royalty_related: normalized.royalty_related ?? null,
    royalty_total: normalized.royalty_total ?? null
  };
}

function getExistingComparableValues(match: MatchOutcome) {
  const release = (match.release ?? {}) as Record<string, unknown>;
  const track = (match.track ?? {}) as Record<string, unknown>;

  return {
    title: (track.title as string) ?? (release.title as string) ?? null,
    artist: (release.performer as string) ?? null,
    label: (release.labelName as string) ?? null,
    upc: (release.upc as string) ?? null,
    isrc: (track.isrc as string) ?? null,
    release_date: release.date instanceof Date ? release.date.toISOString().slice(0, 10) : null,
    genre: (release.genre as string) ?? null,
    language: (track.language as string) ?? (release.language as string) ?? null,
    explicit: typeof track.explicit === "boolean" ? String(track.explicit) : null,
    track_number: typeof track.index === "number" ? String(track.index) : null
  };
}

function buildCatalogRowPreview(raw: Record<string, string>, normalized: NormalizedRow, match: MatchOutcome): PreviewRow {
  const currentValues = getExistingComparableValues(match);
  const incomingValues = extractComparableValues(normalized);

  return {
    row_number: normalized.row_number,
    action: match.action,
    confidence_score: match.confidence,
    raw_data: raw,
    normalized_data: rowPreviewPayload(normalized, match, currentValues, incomingValues, {
      entity_type: normalized.entity_type,
      owner_user_id: match.ownerUserId ?? null
    }),
    detected_match_rule: match.rule ?? null,
    error_message: match.action === "ERROR" ? match.reason : null,
    matched_release_id: match.matchedReleaseId ?? null,
    matched_track_id: match.matchedTrackId ?? null,
    owner_user_id: match.ownerUserId ?? null
  };
}

async function findFinancialMatch(normalized: NormalizedRow): Promise<MatchOutcome> {
  return findFinancialMatchWithContext(normalized, createSmartMatchContext());
}

export function pickFinancialReleaseMatchByNormalizedUpc(params: {
  normalizedUpc: string;
  title: string | null | undefined;
  candidates: Array<{
    id: string;
    upc?: string | null;
    title?: string | null;
    userId?: string | null;
    confirmed?: boolean | null;
    roles?: unknown;
    track?: Array<{ id: string; title?: string | null }>;
  }>;
}): {
  release: {
    id: string;
    upc?: string | null;
    title?: string | null;
    userId?: string | null;
    confirmed?: boolean | null;
    track?: Array<{ id: string; title?: string | null }>;
  };
  track: { id: string; title?: string | null } | null;
} | null {
  const normalizedUpc = normalizeAnalyticsUpc(params.normalizedUpc);
  if (!normalizedUpc) return null;

  const title = params.title ?? "";
  const ranked = params.candidates
    .map((candidate) => {
      if (normalizeAnalyticsUpc(candidate.upc ?? "") !== normalizedUpc) {
        return null;
      }

      const releaseScore = titleSimilarity(candidate.title ?? "", title);
      const bestTrack =
        (candidate.track ?? [])
          .map((track) => ({
            track,
            score: titleSimilarity(track.title ?? "", title)
          }))
          .sort((left, right) => right.score - left.score)[0] ?? null;

      return {
        release: candidate,
        track: bestTrack?.track ?? null,
        score: Math.max(releaseScore, bestTrack?.score ?? 0),
        // A hidden or merged copy never takes money from the live release with the same UPC.
        openPriority: 2 - releaseMatchRank(candidate.roles),
        confirmedPriority: candidate.confirmed ? 1 : 0
      };
    })
    .filter(Boolean)
    .sort((left, right) => {
      if (right.openPriority !== left.openPriority) {
        return right.openPriority - left.openPriority;
      }
      if (right.confirmedPriority !== left.confirmedPriority) {
        return right.confirmedPriority - left.confirmedPriority;
      }
      return right.score - left.score;
    });

  const best = ranked[0];
  if (!best) return null;
  if (title.trim() && best.score < 0.8 && !best.release.confirmed) return null;
  return {
    release: best.release,
    track: best.track
  };
}

async function findFinancialMatchWithContext(
  normalized: NormalizedRow,
  context: SmartMatchContext
): Promise<MatchOutcome> {
  // Rows kept from earlier imports still have the GUT code where the UPC should be.
  if (isGutInUpcColumn(normalized.upc)) normalized = withGutFromUpcColumn(normalized);
  const upc = normalizeAnalyticsUpc(normalized.upc ?? "");
  const title = String(normalized.title ?? "").trim();

  if (!upc) {
    return findFinancialMatchWithoutUpc(normalized, context);
  }

  const release = await getMemoized(context.releaseByUpc, upc, () =>
    prisma.release.findMany({
      where: { upc },
      include: { track: true },
      orderBy: { date: "desc" }
    })
  );

  const primaryUpcMatch = Array.isArray(release)
    ? pickFinancialReleaseMatchByNormalizedUpc({
        normalizedUpc: upc,
        title,
        candidates: release
      })
    : null;

  let matchedRelease = primaryUpcMatch?.release ?? null;
  let matchedTrack =
    primaryUpcMatch?.track ??
    matchedRelease?.track.find((item) => titleSimilarity(item.title, title) >= 0.8) ??
    null;

  if (!matchedRelease && title) {
    const titleKey = `finance-release::${normalizeCompact(title.slice(0, 80))}::${upc}`;
    const candidates = await getMemoized(context.titleMatches, titleKey, () =>
      prisma.release.findMany({
        where: {
          OR: [
            { title: { contains: title.slice(0, 80), mode: "insensitive" } },
            {
              track: {
                some: {
                  title: { contains: title.slice(0, 80), mode: "insensitive" }
                }
              }
            }
          ]
        },
        include: { track: true },
        orderBy: { date: "desc" },
        take: 30
      })
    );

    const fallback = pickFinancialReleaseMatchByNormalizedUpc({
      normalizedUpc: upc,
      title,
      candidates
    });
    if (fallback) {
      matchedRelease = fallback.release;
      matchedTrack = fallback.track;
    }
  }

  const byCode = await findTrackByPartnerCode(normalized, context);
  if (!matchedRelease) {
    if (byCode) return financeCodeOutcome(byCode, normalized);
    return {
      action: "SKIP",
      confidence: 0,
      reason: "UPC was not found in catalog.",
      rule: "NOT_FOUND"
    };
  }

  // The UPC and the code must speak of one release; two different ones are for a person to settle.
  if (byCode && byCode.releaseId !== matchedRelease.id && normalizeAnalyticsUpc(byCode.release.upc ?? "") !== upc) {
    const suggested = matchedTrack ?? matchedRelease.track[0] ?? null;
    return financeDoubt({
      reason: `UPC ведёт на «${matchedRelease.title}», а код ${normalized.internal_code} на ${describeFinanceCandidate(byCode)}.`,
      releaseId: matchedRelease.id,
      trackId: matchedTrack?.id ?? null,
      userId: matchedRelease.userId,
      label: `«${suggested?.title ?? matchedRelease.title}» — ${matchedRelease.performer?.trim() || "без артиста"} (UPC ${matchedRelease.upc})`
    });
  }

  return {
    action: "MATCH",
    confidence: 100,
    reason:
      release != null
        ? "Matched for financial import by UPC"
        : "Matched for financial import by normalized UPC + Title",
    rule: "FINANCIAL_UPC",
    matchedReleaseId: matchedRelease.id,
    matchedTrackId: matchedTrack?.id ?? null,
    release: matchedRelease,
    track: matchedTrack,
    ownerUserId: matchedRelease.userId
  };
}

type FinancialTrackCandidate = {
  id: string;
  title: string;
  isrc?: string | null;
  partner_code?: string | null;
  releaseId: string;
  release: {
    id: string;
    title: string;
    upc?: string | null;
    userId: string;
    performer?: string | null;
    feat?: string | null;
    labelName?: string | null;
    confirmed?: boolean | null;
    roles?: unknown;
    user?: { name?: string | null; label?: string | null } | null;
  };
};

/** The release itself first, then an edit of it still under way (it carries the same codes), then a closed copy. */
function releaseMatchRank(roles: unknown): number {
  if (isReleaseCopyClosed(roles)) return 2;
  return readReleaseCopySourceId(roles) ? 1 : 0;
}

/** The track of the live release before one of its edits or of a hidden copy (same ISRC or code). */
export function pickOpenFinanceTrack<T extends { release: { roles?: unknown } }>(candidates: readonly T[]): T | undefined {
  const rank = Math.min(...candidates.map((candidate) => releaseMatchRank(candidate.release.roles)));
  return candidates.find((candidate) => releaseMatchRank(candidate.release.roles) === rank);
}

/** Tracks with one ISRC without the edits and hidden copies of the release that stands on its own. */
export function withoutReleaseCopies<T extends { release: { roles?: unknown } }>(candidates: T[]): T[] {
  const own = candidates.filter((candidate) => releaseMatchRank(candidate.release.roles) === 0);
  return own.length > 0 ? own : candidates;
}

const FINANCE_TRACK_INCLUDE = {
  release: { include: { user: { select: { name: true, label: true } } } }
} as const;

function financeArtistScore(artist: string, candidate: FinancialTrackCandidate): number {
  if (!artist.trim()) return 0;
  const names = [
    candidate.release.performer,
    [candidate.release.performer, candidate.release.feat].filter(Boolean).join(", "),
    candidate.release.user?.name,
    candidate.release.user?.label
  ].filter((value): value is string => Boolean(value?.trim()));
  // "Artist A, Artist B" in the report matches a release whose performer is either of them.
  const parts = artist.split(/\s*(?:,|&|feat\.?|ft\.?|\bx\b)\s*/i).filter(Boolean);
  let best = 0;
  for (const name of names) {
    best = Math.max(best, titleSimilarity(artist, name));
    for (const part of parts) best = Math.max(best, titleSimilarity(part, name) * 0.95);
  }
  return best;
}

function financeTrackOutcome(
  candidate: FinancialTrackCandidate,
  rule: string,
  confidence: number,
  reason: string
): MatchOutcome {
  return {
    action: "MATCH",
    confidence,
    reason,
    rule,
    matchedReleaseId: candidate.releaseId,
    matchedTrackId: candidate.id,
    release: candidate.release,
    track: candidate,
    ownerUserId: candidate.release.userId
  };
}

function describeFinanceCandidate(candidate: FinancialTrackCandidate): string {
  const performer = candidate.release.performer?.trim() || "без артиста";
  return `«${candidate.title}» — ${performer}${candidate.release.upc ? ` (UPC ${candidate.release.upc})` : ""}`;
}

export interface FinanceSuggestion {
  releaseId: string;
  trackId: string | null;
  userId: string;
  label: string;
}

/** Nothing is paid until an admin confirms the suggestion (confirmFinanceRow). */
function financeDoubt(params: FinanceSuggestion & { reason: string }): MatchOutcome {
  const { reason, ...suggestion } = params;
  return { action: "SKIP", confidence: 0, reason, rule: FINANCE_CHECK_RULE, suggestion };
}

/**
 * A code alone is not enough: a number may be mistyped, or given out again after its release was
 * deleted. The UPC or the title of the row must say the same. Returns what is wrong, or null.
 */
export function checkFinanceCode(params: { code: string; title: string; upc: string; candidate: FinancialTrackCandidate }): string | null {
  const { candidate } = params;
  const upc = normalizeAnalyticsUpc(params.upc);
  const ownUpc = normalizeAnalyticsUpc(candidate.release.upc ?? "");
  if (upc && ownUpc) return upc === ownUpc ? null : `Код ${params.code} записан за ${describeFinanceCandidate(candidate)}, а в отчёте другой UPC: ${upc}.`;
  if (!params.title.trim()) return `Код ${params.code} записан за ${describeFinanceCandidate(candidate)}, но в отчёте нет названия, сверить не с чем.`;
  if (Math.max(titleSimilarity(params.title, candidate.title), titleSimilarity(params.title, candidate.release.title)) >= 0.6) return null;
  return `Код ${params.code} записан за ${describeFinanceCandidate(candidate)}, а в отчёте название «${params.title.trim()}».`;
}

async function findTrackByPartnerCode(normalized: NormalizedRow, context: SmartMatchContext): Promise<FinancialTrackCandidate | null> {
  const code = String(normalized.internal_code ?? "").trim();
  if (!code) return null;
  const found = (await getMemoized(context.isrcMatches, `finance-code::${code.toUpperCase()}`, () =>
    prisma.track.findMany({ where: { partner_code: { equals: code, mode: "insensitive" } }, include: FINANCE_TRACK_INCLUDE, take: 20 })
  )) as FinancialTrackCandidate[];
  const owners = new Set(found.map((candidate) => candidate.release.userId));
  return found.length > 0 && owners.size === 1 ? (pickOpenFinanceTrack(found) ?? found[0]) : null;
}

function financeCodeOutcome(candidate: FinancialTrackCandidate, normalized: NormalizedRow): MatchOutcome {
  const problem = checkFinanceCode({
    code: String(normalized.internal_code ?? "").trim(),
    title: String(normalized.title ?? ""),
    upc: String(normalized.upc ?? ""),
    candidate
  });
  if (!problem) return financeTrackOutcome(candidate, "FINANCIAL_CODE", 100, "Совпал код партнёра у трека");
  return financeDoubt({ reason: problem, releaseId: candidate.releaseId, trackId: candidate.id, userId: candidate.release.userId, label: describeFinanceCandidate(candidate) });
}

/**
 * Reports keyed by a distributor code instead of UPC: code → ISRC → partner code → exact title + artist.
 * Only confident matches become MATCH; anything doubtful is SKIP with a hint, so money never lands on a guess.
 */
export function pickFinancialTrackByTitleArtist(params: {
  title: string;
  artist: string;
  candidates: FinancialTrackCandidate[];
}): { outcome: "match"; candidate: FinancialTrackCandidate; confidence: number; reason: string }
  | { outcome: "ambiguous" | "weak"; hint: string }
  | { outcome: "none" } {
  const titleKey = normalizeCompact(params.title);
  const sameTitle = params.candidates.filter((candidate) => normalizeCompact(candidate.title) === titleKey);
  if (sameTitle.length === 0) return { outcome: "none" };

  const scored = sameTitle
    .map((candidate) => ({ candidate, artistScore: financeArtistScore(params.artist, candidate) }))
    .sort(
      (left, right) =>
        right.artistScore - left.artistScore ||
        releaseMatchRank(left.candidate.release.roles) - releaseMatchRank(right.candidate.release.roles) ||
        Number(Boolean(right.candidate.release.confirmed)) - Number(Boolean(left.candidate.release.confirmed)) ||
        Number(Boolean(right.candidate.release.upc)) - Number(Boolean(left.candidate.release.upc))
    );
  const best = scored[0];
  const owners = new Set(scored.filter((item) => item.artistScore >= best.artistScore - 0.05).map((item) => item.candidate.release.userId));

  if (best.artistScore >= 0.8 && owners.size === 1) {
    return {
      outcome: "match",
      candidate: best.candidate,
      confidence: confidenceFromSimilarity(0.5 + best.artistScore / 2),
      reason: "Совпали название трека и артист"
    };
  }

  const hint = scored.slice(0, 3).map((item) => describeFinanceCandidate(item.candidate)).join("; ");
  if (best.artistScore >= 0.8) {
    return { outcome: "ambiguous", hint: `Несколько артистов с таким треком: ${hint}` };
  }
  return { outcome: "weak", hint: `Название совпало, артист — нет. Возможно: ${hint}` };
}

async function findFinancialMatchWithoutUpc(
  normalized: NormalizedRow,
  context: SmartMatchContext
): Promise<MatchOutcome> {
  const code = String(normalized.internal_code ?? "").trim();
  const isrc = String(normalized.isrc ?? "").trim().toUpperCase();
  const title = String(normalized.title ?? "").trim();
  const artist = String(normalized.artist ?? "").trim();

  if (!code && !isrc && !title) {
    return { action: "SKIP", confidence: 0, reason: "В строке нет ни UPC, ни кода, ни названия.", rule: "MISSING_UPC" };
  }

  if (isrc) {
    const byIsrc = (await getMemoized(context.isrcMatches, `finance::${isrc}`, () =>
      prisma.track.findMany({ where: { isrc: { equals: isrc, mode: "insensitive" } }, include: FINANCE_TRACK_INCLUDE, take: 20 })
    )) as FinancialTrackCandidate[];
    const owners = new Set(byIsrc.map((candidate) => candidate.release.userId));
    if (byIsrc.length > 0 && owners.size === 1) {
      return financeTrackOutcome(pickOpenFinanceTrack(byIsrc) ?? byIsrc[0], "FINANCIAL_ISRC", 100, "Совпал ISRC");
    }
  }

  const byCode = await findTrackByPartnerCode(normalized, context);
  if (byCode) return financeCodeOutcome(byCode, normalized);

  if (!title) {
    return { action: "SKIP", confidence: 0, reason: "Код не найден в каталоге, а названия в строке нет.", rule: "NOT_FOUND" };
  }

  const candidates = (await getMemoized(context.titleMatches, `finance-title::${normalizeCompact(title)}`, () =>
    prisma.track.findMany({
      where: { title: { equals: title, mode: "insensitive" } },
      include: FINANCE_TRACK_INCLUDE,
      take: 50
    })
  )) as FinancialTrackCandidate[];
  const picked = pickFinancialTrackByTitleArtist({ title, artist, candidates });

  if (picked.outcome === "match") {
    return financeTrackOutcome(picked.candidate, "FINANCIAL_TITLE_ARTIST", picked.confidence, picked.reason);
  }
  if (picked.outcome === "none") {
    return { action: "SKIP", confidence: 0, reason: "Трек с таким названием не найден в каталоге.", rule: "NOT_FOUND" };
  }
  return {
    action: "SKIP",
    confidence: 0,
    reason: picked.hint,
    rule: picked.outcome === "ambiguous" ? "AMBIGUOUS" : "ARTIST_MISMATCH"
  };
}

function buildFinancialRowPreview(raw: Record<string, string>, normalizedInput: NormalizedRow, match: MatchOutcome): PreviewRow {
  // Code-keyed rows carry the matched release's UPC so artist reports still show it.
  const releaseUpc = typeof match.release?.upc === "string" ? match.release.upc.trim() : "";
  const normalized: NormalizedRow =
    !normalizedInput.upc && releaseUpc && match.action === "MATCH" ? { ...normalizedInput, upc: releaseUpc } : normalizedInput;
  const grossAmount = resolveFinancialNetAmount(normalized as Record<string, unknown>);

  return {
    row_number: normalized.row_number,
    action: match.action,
    confidence_score: match.confidence,
    raw_data: raw,
    normalized_data: rowPreviewPayload(normalized, match, getExistingComparableValues(match), {
      ...extractFinancialIncomingValues(normalized),
      gross_amount: grossAmount
    }, match.suggestion ? { suggestion: match.suggestion } : {}),
    detected_match_rule: match.rule ?? null,
    error_message: match.action === "ERROR" ? match.reason : null,
    matched_release_id: match.matchedReleaseId ?? null,
    matched_track_id: match.matchedTrackId ?? null,
    owner_user_id: match.ownerUserId ?? null
  };
}

function summarizePreviewRows(rows: PreviewRow[]) {
  const summary = {
    total_rows: rows.length,
    matched_rows: 0,
    update_rows: 0,
    create_rows: 0,
    conflict_rows: 0,
    skipped_rows: 0,
    error_rows: 0,
    needs_review_rows: 0
  };

  for (const row of rows) {
    if (row.action === "MATCH") summary.matched_rows += 1;
    else if (row.action === "UPDATE") summary.update_rows += 1;
    else if (row.action === "CREATE") summary.create_rows += 1;
    else if (row.action === "CONFLICT") summary.conflict_rows += 1;
    else if (row.action === "ERROR") summary.error_rows += 1;
    else if (row.action === "NEEDS_REVIEW") summary.needs_review_rows += 1;
    else summary.skipped_rows += 1;
  }

  return summary;
}

async function writeCatalogPreviewImport(params: {
  adminId: string;
  sourceFileName: string;
  parsed: ParsedSheet;
  detectedColumns: DetectedColumnMap;
  rows: PreviewRow[];
  createMissing: boolean;
}) {
  const summary = summarizePreviewRows(params.rows);

  const created = await prisma.catalog_imports.create({
    data: {
      kind: "catalog",
      source_file_name: params.sourceFileName,
      file_format: params.parsed.fileFormat,
      detected_encoding: params.parsed.encoding,
      detected_delimiter: params.parsed.delimiter,
      header_row_index: params.parsed.headerRowIndex,
      status: "PREVIEW",
      total_rows: summary.total_rows,
      matched_rows: summary.matched_rows,
      update_rows: summary.update_rows,
      create_rows: summary.create_rows,
      conflict_rows: summary.conflict_rows,
      skipped_rows: summary.skipped_rows + summary.needs_review_rows,
      error_rows: summary.error_rows,
      create_missing: params.createMissing,
      auto_detected_map: params.detectedColumns,
      summary,
      started_at: new Date(),
      created_by_admin_id: params.adminId,
      rows: {
        createMany: {
          data: params.rows.map((row) => ({
            row_number: row.row_number,
            action: row.action,
            confidence_score: row.confidence_score,
            raw_data: row.raw_data,
            normalized_data: row.normalized_data,
            detected_match_rule: row.detected_match_rule ?? null,
            error_message: row.error_message ?? null,
            matched_release_id: row.matched_release_id ?? null,
            matched_track_id: row.matched_track_id ?? null
          }))
        }
      },
      logs: {
        create: [
          {
            level: "info",
            message: "Catalog import preview created",
            metadata: {
              sourceFileName: params.sourceFileName,
              detectedColumns: params.detectedColumns
            }
          }
        ]
      }
    },
    include: CATALOG_IMPORT_INCLUDE
  });

  for (const row of params.rows) {
    const preview = (row.normalized_data?.__preview ?? {}) as Record<string, unknown>;
    const currentValues = (preview.current_values ?? {}) as Record<string, unknown>;
    const incomingValues = (preview.incoming_values ?? {}) as Record<string, unknown>;

    for (const fieldName of SMART_CATALOG_UPDATABLE_FIELDS) {
      const currentValue = currentValues[fieldName] ?? null;
      const incomingValue = incomingValues[fieldName] ?? null;
      if (!incomingValue || currentValue === incomingValue) continue;
      if (currentValue !== null && currentValue !== "") {
        await prisma.catalog_conflicts.create({
          data: {
            import_id: created.id,
            row_id: created.rows.find((item) => item.row_number === row.row_number)?.id ?? null,
            field_name: fieldName,
            existing_value: String(currentValue),
            incoming_value: String(incomingValue),
            matched_release_id: row.matched_release_id ?? null,
            matched_track_id: row.matched_track_id ?? null,
            notes: row.action === "NEEDS_REVIEW" ? "Needs review before overwrite" : null
          }
        });
      }
    }
  }

  await prisma.import_history.create({
    data: {
      import_type: "catalog",
      import_id: created.id,
      action: "PREVIEW_CREATED",
      actor_id: params.adminId,
      description: "Catalog import preview created",
      metadata: {
        detectedColumns: params.detectedColumns,
        summary
      }
    }
  });

  return prisma.catalog_imports.findUniqueOrThrow({
    where: { id: created.id },
    include: CATALOG_IMPORT_INCLUDE
  });
}

async function writeFinancialPreviewImport(params: {
  adminId: string;
  sourceFileName: string;
  parsed: ParsedSheet;
  detectedColumns: DetectedColumnMap;
  rows: PreviewRow[];
  commissionAlreadyDeducted: boolean;
}) {
  const financialImportsRepo = requireClientRepo<{
    create: typeof prisma.financial_imports.create;
    findUniqueOrThrow: typeof prisma.financial_imports.findUniqueOrThrow;
  }>(prisma, "financial_imports", "financial preview import");
  const importHistoryRepo = requireClientRepo<{
    create: typeof prisma.import_history.create;
  }>(prisma, "import_history", "financial preview import history");

  const summary = summarizePreviewRows(params.rows);
  let grossAmountTotal = 0;
  let netAmountTotal = 0;
  let commissionTotal = 0;
  const previewContext = createFinancialApplyContext();

  const rowPayloads = await Promise.all(params.rows.map(async (row) => {
    const preview = row.normalized_data?.__preview ?? {};
    const incoming = preview.incoming_values ?? {};
    const grossAmount = resolveFinancialNetAmount(incoming);
    const matchedRelease =
      row.matched_release_id
        ? await prisma.release.findUnique({
            where: { id: row.matched_release_id },
            select: { id: true, labelName: true, roles: true }
          })
        : null;
    const canApplyCommission =
      !params.commissionAlreadyDeducted &&
      row.owner_user_id && ["MATCH", "UPDATE", "NEEDS_REVIEW"].includes(row.action);
    const commission = canApplyCommission
      ? await resolvePlatformCommissionCached(row.owner_user_id, matchedRelease, previewContext)
      : null;
    const commissionRate = commission?.rate ?? 0;
    const commissionAmount =
      canApplyCommission
        ? Number((grossAmount * commissionRate).toFixed(2))
        : 0;
    const netAmount =
      row.owner_user_id && ["MATCH", "UPDATE", "NEEDS_REVIEW"].includes(row.action)
        ? Number((grossAmount - commissionAmount).toFixed(2))
        : 0;

    grossAmountTotal += grossAmount;
    commissionTotal += commissionAmount;
    netAmountTotal += netAmount;
    return {
      row_number: row.row_number,
      action: row.action,
      confidence_score: row.confidence_score,
      raw_data: row.raw_data,
      normalized_data: withCommissionBasis(row.normalized_data, commission),
      detected_match_rule: row.detected_match_rule ?? null,
      error_message: row.error_message ?? null,
      matched_release_id: row.matched_release_id ?? null,
      matched_track_id: row.matched_track_id ?? null,
      user_id: row.owner_user_id ?? null,
      gross_amount: grossAmount,
      net_amount: netAmount,
      commission_amount: commissionAmount,
      commission_rate: commissionRate
    };
  }));

  const created = await financialImportsRepo.create({
    data: {
      source_file_name: params.sourceFileName,
      file_format: params.parsed.fileFormat,
      detected_encoding: params.parsed.encoding,
      detected_delimiter: params.parsed.delimiter,
      header_row_index: params.parsed.headerRowIndex,
      status: "PREVIEW",
      total_rows: summary.total_rows,
      matched_rows: summary.matched_rows,
      update_rows: summary.update_rows,
      create_rows: summary.create_rows,
      conflict_rows: summary.conflict_rows,
      skipped_rows: summary.skipped_rows + summary.needs_review_rows,
      error_rows: summary.error_rows,
      gross_amount_total: grossAmountTotal,
      net_amount_total: netAmountTotal,
      commission_total: commissionTotal,
      auto_detected_map: params.detectedColumns,
      summary: {
        ...summary,
        commissionAlreadyDeducted: params.commissionAlreadyDeducted,
        fileMeta: {
          headerRowIndex: params.parsed.headerRowIndex,
          sourceRows: params.parsed.rows.length,
          headers: params.parsed.headers,
          preamble: params.parsed.meta?.preamble ?? [],
          footerTotals: params.parsed.meta?.footerTotals ?? {},
          skippedFooterRows: params.parsed.meta?.skippedFooterRows ?? 0,
          notes: params.parsed.meta?.notes ?? []
        }
      },
      started_at: new Date(),
      created_by_admin_id: params.adminId,
      rows: {
        createMany: {
          data: rowPayloads
        }
      }
    },
    include: FINANCIAL_IMPORT_INCLUDE
  });

  await importHistoryRepo.create({
    data: {
      import_type: "finance",
      import_id: created.id,
      action: "PREVIEW_CREATED",
      actor_id: params.adminId,
      description: "Financial import preview created",
      metadata: {
        detectedColumns: params.detectedColumns,
        summary: { ...summary, commissionAlreadyDeducted: params.commissionAlreadyDeducted },
        grossAmountTotal
      }
    }
  });

  return financialImportsRepo.findUniqueOrThrow({
    where: { id: created.id },
    include: FINANCIAL_IMPORT_INCLUDE
  });
}

/** «Да, это он»: the admin has compared the names, the row goes to the suggested release. */
export async function confirmFinanceRow(params: { importId: string; rowId: string; adminId: string }) {
  const row = await prisma.financial_import_rows.findFirst({
    where: { id: params.rowId, import_id: params.importId },
    select: { id: true, action: true, detected_match_rule: true, normalized_data: true, import: { select: { status: true } } }
  });
  if (!row) throw new Error("Строка не найдена.");
  if (row.import.status !== "PREVIEW") throw new Error("Отчёт уже применён. Чтобы подтвердить строку, сначала откатите его.");
  const normalized = (row.normalized_data ?? {}) as Record<string, unknown>;
  const preview = (normalized.__preview ?? {}) as Record<string, unknown>;
  const suggestion = preview.suggestion as FinanceSuggestion | undefined;
  if (row.action !== "SKIP" || row.detected_match_rule !== FINANCE_CHECK_RULE || !suggestion) throw new Error("Эту строку уже подтвердили.");
  const release = await prisma.release.findUnique({ where: { id: suggestion.releaseId }, select: { id: true, upc: true, userId: true } });
  if (!release || release.userId !== suggestion.userId) throw new Error("Релиз с тех пор изменился. Загрузите отчёт заново.");
  const { suggestion: _confirmed, ...rest } = preview;
  await prisma.$transaction([
    prisma.financial_import_rows.update({
      where: { id: row.id },
      data: {
        action: "MATCH",
        confidence_score: 100,
        detected_match_rule: "FINANCIAL_CONFIRMED",
        matched_release_id: release.id,
        matched_track_id: suggestion.trackId,
        user_id: release.userId,
        normalized_data: {
          ...normalized,
          upc: normalized.upc || release.upc || null,
          __preview: { ...rest, status: "MATCH", confidence: 100, reason: "Подтверждено вручную" }
        } as Prisma.InputJsonValue
      }
    }),
    prisma.financial_imports.update({ where: { id: params.importId }, data: { matched_rows: { increment: 1 }, skipped_rows: { decrement: 1 } } }),
    prisma.import_history.create({
      data: {
        import_type: "finance",
        import_id: params.importId,
        action: "ROW_CONFIRMED",
        actor_id: params.adminId,
        description: `Строка подтверждена вручную: ${suggestion.label}`.slice(0, 500),
        metadata: { rowId: row.id, releaseId: release.id, trackId: suggestion.trackId }
      }
    })
  ]);
  return recomputeFinancialPreviewSnapshot(params.importId);
}

async function recomputeFinancialPreviewSnapshot(importId: string) {
  const item = await prisma.financial_imports.findUnique({
    where: { id: importId },
    include: FINANCIAL_IMPORT_INCLUDE
  });

  if (!item || item.status !== "PREVIEW") {
    return item;
  }

  const previewContext = createFinancialApplyContext();
  const commissionAlreadyDeducted =
    Boolean(item.summary) &&
    typeof item.summary === "object" &&
    !Array.isArray(item.summary) &&
    (item.summary as Record<string, unknown>).commissionAlreadyDeducted === true;
  let grossAmountTotal = 0;
  let netAmountTotal = 0;
  let commissionTotal = 0;

  const rowUpdates = await Promise.all(
    item.rows.map(async (row) => {
      const preview = (row.normalized_data as Record<string, unknown> | null)?.__preview as
        | Record<string, unknown>
        | undefined;
      const incoming = (preview?.incoming_values as Record<string, unknown> | undefined) ?? {};
      const grossAmount = resolveFinancialNetAmount(incoming);
      const canApply = Boolean(row.user_id && ["MATCH", "UPDATE", "NEEDS_REVIEW"].includes(row.action));
      const commission = canApply && !commissionAlreadyDeducted
        ? await resolvePlatformCommissionCached(row.user_id, row.matched_release, previewContext)
        : null;
      const commissionRate = commission?.rate ?? 0;
      const commissionAmount = canApply && !commissionAlreadyDeducted
        ? Number((grossAmount * commissionRate).toFixed(2))
        : 0;
      const netAmount = canApply ? Number((grossAmount - commissionAmount).toFixed(2)) : 0;

      grossAmountTotal += grossAmount;
      commissionTotal += commissionAmount;
      netAmountTotal += netAmount;

      return {
        id: row.id,
        gross_amount: grossAmount,
        commission_rate: commissionRate,
        commission_amount: commissionAmount,
        net_amount: netAmount,
        normalized_data: withCommissionBasis(row.normalized_data, commission)
      };
    })
  );

  const operations = rowUpdates.map((row) =>
    prisma.financial_import_rows.update({
      where: { id: row.id },
      data: {
        gross_amount: row.gross_amount,
        commission_rate: row.commission_rate,
        commission_amount: row.commission_amount,
        net_amount: row.net_amount,
        normalized_data: row.normalized_data as Prisma.InputJsonValue
      }
    })
  );

  operations.push(
    prisma.financial_imports.update({
      where: { id: item.id },
      data: {
        gross_amount_total: grossAmountTotal,
        commission_total: commissionTotal,
        net_amount_total: netAmountTotal
      }
    })
  );

  await prisma.$transaction(operations);

  return prisma.financial_imports.findUnique({
    where: { id: importId },
    include: FINANCIAL_IMPORT_INCLUDE
  });
}

export async function previewCatalogImport(params: {
  adminId: string;
  sourceFileName: string;
  arrayBuffer: ArrayBuffer | Buffer;
  createMissing?: boolean;
}) {
  const parsed = await parseInputFile(params.sourceFileName, params.arrayBuffer);
  const detectedColumns = detectSmartColumns(parsed.headers);
  const matchContext = createSmartMatchContext();

  const rows: PreviewRow[] = [];
  for (let index = 0; index < parsed.rows.length; index += 1) {
    const raw = parsed.rows[index];
    const normalized = normalizeRow(raw, detectedColumns, index + 1);
    const match = await findCatalogMatchWithContext(normalized, matchContext);
    rows.push(buildCatalogRowPreview(raw, normalized, match));
  }

  return writeCatalogPreviewImport({
    adminId: params.adminId,
    sourceFileName: params.sourceFileName,
    parsed,
    detectedColumns,
    rows,
    createMissing: Boolean(params.createMissing)
  });
}

type GroupedFinancialPreviewInput = {
  raw: Record<string, unknown>;
  normalized: NormalizedRow;
};

type GroupedFinancialSourceRow = {
  rowNumber: number;
  platformName: string;
  title: string | null;
  amount: number;
  artistName: string | null;
  labelName: string | null;
  usagePeriod: string | null;
  rightsType: string | null;
  territory: string | null;
  contentType: string | null;
  usageType: string | null;
  quantity: number | null;
  streams: number | null;
  paidStreams: number | null;
  authorAmount: number | null;
  relatedAmount: number | null;
  albumTitle: string | null;
  lyricsAuthor: string | null;
  musicAuthor: string | null;
  authorRightsShare: number | null;
  relatedRightsShare: number | null;
  isrc: string | null;
  licenseeCode: string | null;
  periodStart: string | null;
  periodEnd: string | null;
};

/** The release a track belongs to, unless it is a single named like the track. */
function albumTitleOf(row: GroupedFinancialSourceRow, releaseTitle: unknown): string | null {
  if (row.albumTitle) return row.albumTitle;
  const release = typeof releaseTitle === "string" ? releaseTitle.trim() : "";
  return release && row.title && normalizeCompact(release) !== normalizeCompact(row.title) ? release : null;
}

function buildGroupedFinancialSourceRow(
  rowNumber: number,
  normalized: NormalizedRow,
  amount: number
): GroupedFinancialSourceRow {
  return {
    rowNumber,
    platformName: normalized.platform?.trim() || "Без площадки",
    title: normalized.title?.trim() || null,
    amount: roundPart(amount),
    artistName: normalized.artist?.trim() || null,
    labelName: normalized.label?.trim() || null,
    usagePeriod: normalized.usage_period?.trim() || null,
    rightsType: normalized.rights_type?.trim() || null,
    territory: normalized.territory?.trim() || null,
    contentType: normalized.content_type?.trim() || null,
    usageType: normalized.usage_type?.trim() || null,
    quantity: numberFromLoose(normalized.quantity) || null,
    streams: numberFromLoose(normalized.streams) || null,
    paidStreams: numberFromLoose(normalized.paid_streams) || null,
    authorAmount: optionalNumberFromLoose(normalized.royalty_author),
    relatedAmount: optionalNumberFromLoose(normalized.royalty_related),
    albumTitle: normalized.album_title?.trim() || null,
    lyricsAuthor: normalized.lyrics_author?.trim() || null,
    musicAuthor: normalized.music_author?.trim() || null,
    authorRightsShare: optionalNumberFromLoose(normalized.author_rights_share),
    relatedRightsShare: optionalNumberFromLoose(normalized.related_rights_share),
    isrc: normalized.isrc?.trim() || null,
    licenseeCode: normalized.licensee_code?.trim() || null,
    periodStart: normalized.release_date?.trim() || null,
    periodEnd: normalized.end_date?.trim() || null
  };
}

const MONEY_COLUMNS = ["royalty_total", "royalty_author", "royalty_related", "gross_amount"] as const;
const COUNT_COLUMNS = ["quantity", "streams", "paid_streams"] as const;

/** "1.234" is a thousand in one file and a rouble with kopecks in another: the whole file decides. */
function withPlainAmounts(rows: Array<Record<string, string>>, columns: DetectedColumnMap): Array<Record<string, string>> {
  const headersOf = (keys: readonly SmartCanonicalColumn[]) => keys.map((key) => columns[key]).filter((header): header is string => Boolean(header));
  const money = headersOf(MONEY_COLUMNS);
  const decimal = detectDecimalSign(rows.flatMap((row) => money.map((header) => row[header] ?? "")));
  if (!decimal) return rows;
  const headers = [...money, ...headersOf(COUNT_COLUMNS)];
  return rows.map((row) => {
    const next = { ...row };
    for (const header of headers) if (next[header]) next[header] = readAmountText(next[header], decimal);
    return next;
  });
}

export function buildGroupedFinancialPreviewInputs(
  sourceRows: Array<Record<string, string>>,
  detectedColumns: DetectedColumnMap
): GroupedFinancialPreviewInput[] {
  const rows = withPlainAmounts(sourceRows, detectedColumns);
  const grouped = new Map<
    string,
    {
      upc: string;
      code: string;
      quantity: number;
      authorAmount: number;
      relatedAmount: number;
      hasAuthor: boolean;
      hasRelated: boolean;
      firstRowNumber: number;
      rowNumbers: number[];
      rowsCount: number;
      grossAmount: number;
      titles: string[];
      platforms: string[];
      releaseDates: Date[];
      endDates: Date[];
      sourceRows: GroupedFinancialSourceRow[];
      sample: NormalizedRow;
    }
  >();
  const previewInputs: GroupedFinancialPreviewInput[] = [];

  for (let index = 0; index < rows.length; index += 1) {
    const raw = rows[index];
    const normalized = normalizeRow(raw, detectedColumns, index + 1);
    const grossAmount = resolveFinancialNetAmount(normalized as Record<string, unknown>);
    const sourceRow = buildGroupedFinancialSourceRow(index + 1, normalized, grossAmount);
    const upc = normalizeAnalyticsUpc(normalized.upc ?? "");
    // Reports without UPC (e.g. "ПО КОД/ISRC" = GUT12980) are grouped by that code instead.
    const code = upc ? "" : String(normalized.internal_code ?? normalized.isrc ?? "").trim().toUpperCase();
    const groupKey = upc ? `upc:${upc}` : code ? `code:${code}` : "";
    const quantity = numberFromLoose(normalized.quantity);
    const authorAmount = optionalNumberFromLoose(normalized.royalty_author);
    const relatedAmount = optionalNumberFromLoose(normalized.royalty_related);

    if (!groupKey) {
      previewInputs.push({
        raw: {
          ...raw,
          SourceRowsData: [sourceRow]
        },
        normalized
      });
      continue;
    }

    const existing = grouped.get(groupKey);
    if (existing) {
      existing.rowNumbers.push(index + 1);
      existing.rowsCount += 1;
      existing.quantity += quantity;
      existing.authorAmount += authorAmount ?? 0;
      existing.relatedAmount += relatedAmount ?? 0;
      existing.hasAuthor ||= authorAmount !== null;
      existing.hasRelated ||= relatedAmount !== null;
      existing.grossAmount = roundPart(existing.grossAmount + grossAmount);
      existing.sourceRows.push(sourceRow);
      if (normalized.title?.trim()) existing.titles.push(normalized.title.trim());
      if (normalized.platform?.trim()) existing.platforms.push(normalized.platform.trim());
      const releaseDate = parseDateLoose(normalized.release_date ?? null);
      const endDate = parseDateLoose(normalized.end_date ?? null);
      if (releaseDate) existing.releaseDates.push(releaseDate);
      if (endDate) existing.endDates.push(endDate);
      continue;
    }

    const releaseDate = parseDateLoose(normalized.release_date ?? null);
    const endDate = parseDateLoose(normalized.end_date ?? null);

    grouped.set(groupKey, {
      upc,
      code,
      quantity,
      authorAmount: authorAmount ?? 0,
      relatedAmount: relatedAmount ?? 0,
      hasAuthor: authorAmount !== null,
      hasRelated: relatedAmount !== null,
      firstRowNumber: index + 1,
      rowNumbers: [index + 1],
      rowsCount: 1,
      grossAmount,
      titles: normalized.title?.trim() ? [normalized.title.trim()] : [],
      platforms: normalized.platform?.trim() ? [normalized.platform.trim()] : [],
      releaseDates: releaseDate ? [releaseDate] : [],
      endDates: endDate ? [endDate] : [],
      sourceRows: [sourceRow],
      sample: normalized
    });
  }

  const groupedInputs = [...grouped.values()]
    .sort((left, right) => left.firstRowNumber - right.firstRowNumber)
    .map((group) => {
      const normalized: NormalizedRow = {
        ...group.sample,
        row_number: group.firstRowNumber,
        gross_amount: group.grossAmount.toFixed(2),
        royalty_total: group.grossAmount.toFixed(2)
      };
      if (group.upc) normalized.upc = group.upc;
      if (group.quantity) normalized.quantity = String(group.quantity);
      if (group.hasAuthor) normalized.royalty_author = group.authorAmount.toFixed(2);
      if (group.hasRelated) normalized.royalty_related = group.relatedAmount.toFixed(2);
      const uniqueTitles = [...new Set(group.titles.filter(Boolean))];
      const uniquePlatforms = [...new Set(group.platforms.filter(Boolean))];
      if (uniqueTitles.length > 0) {
        normalized.title = uniqueTitles[0];
      }
      if (uniquePlatforms.length > 0) {
        normalized.platform = uniquePlatforms.join(", ");
      }
      if (group.releaseDates.length > 0) {
        normalized.release_date = new Date(Math.min(...group.releaseDates.map((item) => item.getTime())))
          .toISOString()
          .slice(0, 10);
      }
      if (group.endDates.length > 0) {
        normalized.end_date = new Date(Math.max(...group.endDates.map((item) => item.getTime())))
          .toISOString()
          .slice(0, 10);
      }

      return {
        raw: {
          ...(group.upc ? { UPC: group.upc } : { Код: group.code }),
          Rows: String(group.rowsCount),
          SourceRows: group.rowNumbers.join(", "),
          SourceRowsData: group.sourceRows,
          Title: uniqueTitles.join(" / ") || normalized.title || "",
          Platform: normalized.platform || ""
        },
        normalized
      } satisfies GroupedFinancialPreviewInput;
    });

  return [...previewInputs, ...groupedInputs].sort(
    (left, right) => left.normalized.row_number - right.normalized.row_number
  );
}

export async function previewFinancialImport(params: {
  adminId: string;
  sourceFileName: string;
  arrayBuffer: ArrayBuffer | Buffer;
  commissionAlreadyDeducted?: boolean;
}) {
  const parsed = await parseInputFile(params.sourceFileName, params.arrayBuffer);
  const detectedColumns = detectSmartColumns(parsed.headers);
  const matchContext = createSmartMatchContext();
  const groupedRows = buildGroupedFinancialPreviewInputs(parsed.rows, detectedColumns);
  const rows = await mapWithConcurrency(groupedRows, 24, async ({ raw, normalized }) => {
    const match = await findFinancialMatchWithContext(normalized, matchContext);
    return buildFinancialRowPreview(raw, normalized, match);
  });

  return writeFinancialPreviewImport({
    adminId: params.adminId,
    sourceFileName: params.sourceFileName,
    parsed,
    detectedColumns,
    rows,
    commissionAlreadyDeducted: params.commissionAlreadyDeducted === true
  });
}

export async function buildPersonalReportReplacementFromFile(params: {
  userId: string;
  sourceFileName: string;
  arrayBuffer: ArrayBuffer | Buffer;
}): Promise<{
  items: UserReportLineItem[];
  amount: number;
  periodStart: Date | null;
  periodEnd: Date | null;
  matchedRows: number;
  skippedRows: number;
}> {
  const parsed = await parseInputFile(params.sourceFileName, params.arrayBuffer);
  const detectedColumns = detectSmartColumns(parsed.headers);
  const matchContext = createSmartMatchContext();
  const groupedRows = buildGroupedFinancialPreviewInputs(parsed.rows, detectedColumns);
  const items: UserReportLineItem[] = [];
  const periodStarts: Date[] = [];
  const periodEnds: Date[] = [];
  let skippedRows = 0;

  for (const { raw, normalized } of groupedRows) {
    const match = await findFinancialMatchWithContext(normalized, matchContext);
    if (match.action !== "MATCH" || match.ownerUserId !== params.userId) {
      skippedRows += 1;
      continue;
    }

    const amount = Number(resolveFinancialNetAmount(normalized as Record<string, unknown>).toFixed(2));
    if (amount <= 0) {
      skippedRows += 1;
      continue;
    }

    const releaseDate = parseDateLoose(normalized.release_date ?? null);
    const endDate = parseDateLoose(normalized.end_date ?? null);
    if (releaseDate) periodStarts.push(releaseDate);
    if (endDate) periodEnds.push(endDate);

    const sourceRows = Array.isArray(raw.SourceRowsData)
      ? raw.SourceRowsData as GroupedFinancialSourceRow[]
      : [];

    if (sourceRows.length > 0) {
      const lineAmounts = distributeAmount(amount, sourceRows.map((sourceRow) => Number(sourceRow.amount || 0)));
      sourceRows.forEach((sourceRow, sourceIndex) => {
        const lineAmount = lineAmounts[sourceIndex];
        if (!lineAmount && !sourceRow.quantity && !sourceRow.streams) return;
        items.push({
          id: `${match.matchedReleaseId ?? "release"}:${sourceRow.rowNumber || sourceIndex + 1}`,
          platformName: sourceRow.platformName || normalized.platform?.trim() || "Без площадки",
          upc: normalizeAnalyticsUpc(normalized.upc ?? ""),
          releaseTitle: String(sourceRow.title ?? match.release?.title ?? normalized.title ?? "Без названия"),
          amount: lineAmount,
          artistName: sourceRow.artistName ?? normalized.artist ?? null,
          labelName: sourceRow.labelName ?? normalized.label ?? null,
          // Same detail columns as a regular import, so a replaced report keeps
          // its period, territory and rights columns.
          usagePeriod: sourceRow.usagePeriod,
          rightsType: sourceRow.rightsType,
          territory: sourceRow.territory,
          contentType: sourceRow.contentType,
          usageType: sourceRow.usageType ?? normalized.usage_type ?? null,
          quantity: sourceRow.quantity ?? numberFromLoose(normalized.quantity),
          streams: sourceRow.streams,
          paidStreams: sourceRow.paidStreams,
          authorAmount: sourceRow.authorAmount,
          relatedAmount: sourceRow.relatedAmount,
          albumTitle: albumTitleOf(sourceRow, match.release?.title),
          lyricsAuthor: sourceRow.lyricsAuthor,
          musicAuthor: sourceRow.musicAuthor,
          authorRightsShare: sourceRow.authorRightsShare,
          relatedRightsShare: sourceRow.relatedRightsShare,
          isrc: sourceRow.isrc,
          licenseeCode: sourceRow.licenseeCode,
          periodStart: sourceRow.periodStart ?? normalized.release_date ?? null,
          periodEnd: sourceRow.periodEnd ?? normalized.end_date ?? null
        });
      });
      continue;
    }

    items.push({
      id: `${match.matchedReleaseId ?? "release"}:${normalized.row_number}`,
      platformName: normalized.platform?.trim() || "Без площадки",
      upc: normalizeAnalyticsUpc(normalized.upc ?? ""),
      releaseTitle: String(match.release?.title ?? normalized.title ?? "Без названия"),
      amount,
      artistName: normalized.artist ?? null,
      labelName: normalized.label ?? null,
      usageType: normalized.usage_type ?? null,
      quantity: numberFromLoose(normalized.quantity),
      authorAmount: optionalNumberFromLoose(normalized.royalty_author),
      relatedAmount: optionalNumberFromLoose(normalized.royalty_related),
      periodStart: normalized.release_date ?? null,
      periodEnd: normalized.end_date ?? null
    });
  }

  const total = Number(items.reduce((sum, item) => sum + item.amount, 0).toFixed(2));
  return {
    items,
    amount: total,
    periodStart: periodStarts.length > 0 ? new Date(Math.min(...periodStarts.map((item) => item.getTime()))) : null,
    periodEnd: periodEnds.length > 0 ? new Date(Math.max(...periodEnds.map((item) => item.getTime()))) : null,
    matchedRows: items.length,
    skippedRows
  };
}

type CommissionRelease = { id?: string | null; labelName?: string | null; roles?: unknown } | null | undefined;

async function resolvePlatformCommission(
  userId: string | null | undefined,
  release: CommissionRelease
): Promise<ResolvedCommission> {
  if (userId) {
    const contractRate = await prisma.contract_commission_rates.findFirst({
      where: { user_id: userId, active: true },
      orderBy: { created_at: "desc" }
    });
    if (contractRate) return { rate: numberFromLoose(contractRate.commission_rate), basis: { kind: "contract" } };
  }

  // An artist's individual rate (admin "Комиссия" page) wins over a label rate.
  if (userId) {
    const userRate = await prisma.user_commission_rates.findFirst({
      where: { user_id: userId, active: true },
      orderBy: { created_at: "desc" }
    });
    if (userRate) return { rate: numberFromLoose(userRate.commission_rate), basis: { kind: "user" } };
  }

  const labelName = release?.labelName ?? null;
  if (labelName) {
    const labelRate = await prisma.label_commission_rates.findFirst({
      where: { label_name: labelName, active: true },
      orderBy: { created_at: "desc" }
    });
    if (labelRate) return { rate: numberFromLoose(labelRate.commission_rate), basis: { kind: "label" } };
  }

  // Sent from a partner account: STANDARD partner 10%, LABEL partner 0%, whatever the global rate.
  const partner = resolveReleasePartnerCommission(release?.roles);
  if (partner) return partner;

  // The subscription the release was sent under: STANDARD 10%, PRO 5%, ENTERPRISE 0%.
  const tariff = resolveReleaseTariffCommission(release?.roles);
  if (tariff) return tariff;

  // Set in the admin "Комиссия" page; 0% is a valid global rate.
  return {
    rate: await readGlobalCommissionRate(prisma),
    basis: { kind: "global", payment: readGlobalCommissionPayment(release?.roles, Boolean(release)) }
  };
}

async function resolvePlatformCommissionCached(
  userId: string | null | undefined,
  release: CommissionRelease,
  context: FinancialApplyContext
): Promise<ResolvedCommission> {
  const cacheKey = `${userId ?? "anon"}::${release?.id ?? "no-release"}::${normalizeCompact(release?.labelName)}`;
  const cached = context.commissionRates.get(cacheKey);
  if (cached) return cached;

  const resolved = await resolvePlatformCommission(userId, release);
  context.commissionRates.set(cacheKey, resolved);
  return resolved;
}

/** normalized_data with the commission basis kept for the admin preview and the export. */
function withCommissionBasis(normalized: unknown, commission: ResolvedCommission | null): Record<string, unknown> {
  const base =
    normalized && typeof normalized === "object" && !Array.isArray(normalized)
      ? { ...(normalized as Record<string, unknown>) }
      : {};
  if (commission) base[COMMISSION_BASIS_KEY] = commission.basis;
  else delete base[COMMISSION_BASIS_KEY];
  return base;
}

function pickReleaseUpdates(normalized: Record<string, unknown>, release: Record<string, unknown>) {
  const updates: Record<string, unknown> = {};
  const conflicts: Array<{ field: string; currentValue: unknown; nextValue: unknown }> = [];

  const mapping: Record<string, string> = {
    upc: "upc",
    title: "title",
    artist: "performer",
    label: "labelName",
    genre: "genre",
    language: "language"
  };

  for (const [incomingField, releaseField] of Object.entries(mapping)) {
    const incomingValue = normalized[incomingField];
    if (incomingValue === undefined || incomingValue === null || incomingValue === "") continue;
    const currentValue = release[releaseField];
    if (currentValue === null || currentValue === undefined || currentValue === "") {
      updates[releaseField] = incomingValue;
    } else if (String(currentValue) !== String(incomingValue)) {
      conflicts.push({ field: incomingField, currentValue, nextValue: incomingValue });
    }
  }

  return { updates, conflicts };
}

function pickTrackUpdates(normalized: Record<string, unknown>, track: Record<string, unknown>) {
  const updates: Record<string, unknown> = {};
  const conflicts: Array<{ field: string; currentValue: unknown; nextValue: unknown }> = [];

  const mapping: Record<string, string> = {
    isrc: "isrc",
    title: "title",
    language: "language"
  };

  for (const [incomingField, trackField] of Object.entries(mapping)) {
    const incomingValue = normalized[incomingField];
    if (incomingValue === undefined || incomingValue === null || incomingValue === "") continue;
    const currentValue = track[trackField];
    if (currentValue === null || currentValue === undefined || currentValue === "") {
      updates[trackField] = incomingValue;
    } else if (String(currentValue) !== String(incomingValue)) {
      conflicts.push({ field: incomingField, currentValue, nextValue: incomingValue });
    }
  }

  if (normalized.track_number) {
    const nextIndex = Math.max(1, Math.trunc(numberFromLoose(normalized.track_number)));
    if (!track.index) {
      updates.index = nextIndex;
    } else if (Number(track.index) !== nextIndex) {
      conflicts.push({ field: "track_number", currentValue: track.index, nextValue: nextIndex });
    }
  }

  return { updates, conflicts };
}

async function createMissingReleaseAndTrack(ownerUserId: string, normalized: Record<string, unknown>) {
  const releaseDate = parseDateLoose(normalized.release_date as string) ?? new Date();
  const release = await prisma.release.create({
    data: {
      preview: String(normalized.artwork_url || "/brand/logo.png"),
      title: String(normalized.title || "Imported release"),
      date: releaseDate,
      upc: normalized.upc ? String(normalized.upc) : null,
      userId: ownerUserId,
      language: String(normalized.language || "Russian"),
      performer: normalized.artist ? String(normalized.artist) : null,
      genre: String(normalized.genre || "Unknown"),
      labelName: normalized.label ? String(normalized.label) : null,
      startDate: releaseDate,
      preorderDate: releaseDate,
      type:
        normalized.track_number && numberFromLoose(normalized.track_number) > 1 ? "album" : "single",
      confirmed: false,
      status: "moderating"
    }
  });

  const track = await prisma.track.create({
    data: {
      releaseId: release.id,
      title: String(normalized.title || release.title),
      subtitle: null,
      isrc: normalized.isrc ? String(normalized.isrc) : null,
      roles: Prisma.JsonNull,
      preview_start: "00:00",
      language: String(normalized.language || release.language),
      track: "catalog-sync://placeholder-audio",
      author_rights: String(normalized.label || release.labelName || "ICECREAMMUSIC"),
      index: Math.max(1, Math.trunc(numberFromLoose(normalized.track_number || 1)))
    }
  });

  return { release, track };
}

export async function applyCatalogImport(params: { importId: string; adminId: string }) {
  const importJob = await prisma.catalog_imports.findUniqueOrThrow({
    where: { id: params.importId },
    include: {
      rows: { orderBy: { row_number: "asc" } },
      conflicts: true
    }
  });

  if (importJob.status === "CONFIRMED") {
    return importJob;
  }

  await prisma.$transaction(async (tx) => {
    const conflictRowIds = new Set(importJob.conflicts.map((item) => item.row_id).filter(Boolean));

    for (const row of importJob.rows) {
      const normalized = { ...(row.normalized_data as Record<string, unknown>) };
      delete normalized.__preview;

      if (conflictRowIds.has(row.id)) {
        continue;
      }

      if (row.matched_release_id || row.matched_track_id) {
        const release = row.matched_release_id
          ? await tx.release.findUnique({ where: { id: row.matched_release_id } })
          : null;
        const track = row.matched_track_id
          ? await tx.track.findUnique({ where: { id: row.matched_track_id } })
          : null;

        if (release) {
          const { updates } = pickReleaseUpdates(normalized, release as Record<string, unknown>);
          if (Object.keys(updates).length > 0) {
            await tx.release.update({ where: { id: release.id }, data: updates });
            await tx.catalog_updates.create({
              data: {
                import_id: importJob.id,
                row_id: row.id,
                entity_type: "release",
                entity_id: release.id,
                operation: "UPDATE",
                before_state: release,
                after_state: { ...release, ...updates }
              }
            });
          }
        }

        if (track) {
          const { updates } = pickTrackUpdates(normalized, track as Record<string, unknown>);
          if (Object.keys(updates).length > 0) {
            await tx.track.update({ where: { id: track.id }, data: updates });
            await tx.catalog_updates.create({
              data: {
                import_id: importJob.id,
                row_id: row.id,
                entity_type: "track",
                entity_id: track.id,
                operation: "UPDATE",
                before_state: track,
                after_state: { ...track, ...updates }
              }
            });
          }
        }

        continue;
      }

      if (row.action === "CREATE" && importJob.create_missing) {
        const ownerUserId = (row.normalized_data as Record<string, unknown>)?.__preview?.owner_user_id as
          | string
          | undefined;

        if (!ownerUserId) {
          await tx.catalog_import_logs.create({
            data: {
              import_id: importJob.id,
              level: "warn",
              message: "Create Missing Releases skipped: owner was not resolved",
              metadata: { rowNumber: row.row_number }
            }
          });
          continue;
        }

        const created = await createMissingReleaseAndTrack(ownerUserId, normalized);
        await tx.catalog_import_rows.update({
          where: { id: row.id },
          data: {
            created_release_id: created.release.id,
            created_track_id: created.track.id
          }
        });
        await tx.catalog_updates.create({
          data: {
            import_id: importJob.id,
            row_id: row.id,
            entity_type: "release",
            entity_id: created.release.id,
            operation: "CREATE_RELEASE",
            before_state: null,
            after_state: created.release
          }
        });
        await tx.catalog_updates.create({
          data: {
            import_id: importJob.id,
            row_id: row.id,
            entity_type: "track",
            entity_id: created.track.id,
            operation: "CREATE_TRACK",
            before_state: null,
            after_state: created.track
          }
        });
      }
    }

    await tx.catalog_imports.update({
      where: { id: importJob.id },
      data: {
        status: "CONFIRMED",
        confirmed_at: new Date()
      }
    });

    await tx.import_history.create({
      data: {
        import_type: "catalog",
        import_id: importJob.id,
        action: "APPLY",
        actor_id: params.adminId,
        description: "Catalog import applied"
      }
    });
  }, {
    maxWait: 10_000,
    timeout: 60_000
  });

  await createAdminLog(prisma, {
    adminId: params.adminId,
    action: "smart_catalog_apply",
    targetType: "catalog_import",
    targetId: params.importId
  });

  return prisma.catalog_imports.findUniqueOrThrow({
    where: { id: params.importId },
    include: CATALOG_IMPORT_INCLUDE
  });
}

export async function rollbackCatalogImport(params: { importId: string; adminId: string }) {
  const importJob = await prisma.catalog_imports.findUniqueOrThrow({
    where: { id: params.importId },
    include: {
      updates: { orderBy: { applied_at: "desc" } }
    }
  });

  if (importJob.status === "ROLLED_BACK") {
    return importJob;
  }

  await prisma.$transaction(async (tx) => {
    for (const update of importJob.updates) {
      if (update.rolled_back_at) continue;

      if (update.operation === "CREATE_TRACK") {
        await tx.track.deleteMany({ where: { id: update.entity_id } });
      } else if (update.operation === "CREATE_RELEASE") {
        await tx.release.deleteMany({ where: { id: update.entity_id } });
      } else if (update.operation === "UPDATE" && update.entity_type === "release" && update.before_state) {
        await tx.release.update({
          where: { id: update.entity_id },
          data: update.before_state as Record<string, unknown>
        });
      } else if (update.operation === "UPDATE" && update.entity_type === "track" && update.before_state) {
        await tx.track.update({
          where: { id: update.entity_id },
          data: update.before_state as Record<string, unknown>
        });
      }

      await tx.catalog_updates.update({
        where: { id: update.id },
        data: { rolled_back_at: new Date() }
      });
    }

    await tx.catalog_imports.update({
      where: { id: importJob.id },
      data: {
        status: "ROLLED_BACK",
        rolled_back_at: new Date()
      }
    });

    await tx.import_history.create({
      data: {
        import_type: "catalog",
        import_id: importJob.id,
        action: "ROLLBACK",
        actor_id: params.adminId,
        description: "Catalog import rolled back"
      }
    });
  }, {
    maxWait: 10_000,
    timeout: 60_000
  });

  return prisma.catalog_imports.findUniqueOrThrow({
    where: { id: params.importId },
    include: CATALOG_IMPORT_INCLUDE
  });
}

export async function applyFinancialImport(params: {
  importId: string;
  adminId: string;
  allocations?: FinancialAllocationAdjustment[];
  reportQuarter?: number | null;
  reportYear?: number | null;
}) {
  const financialImportsRepo = requireClientRepo<{
    findUniqueOrThrow: typeof prisma.financial_imports.findUniqueOrThrow;
  }>(prisma, "financial_imports", "financial import apply");

  const importJob = await financialImportsRepo.findUniqueOrThrow({
    where: { id: params.importId },
    include: {
      rows: {
        include: {
          matched_release: true,
          matched_track: true,
          user: true
        },
        orderBy: { row_number: "asc" }
      }
    }
  });

  if (importJob.status === "CONFIRMED") {
    return importJob;
  }

  const allocationOverrides = new Map<string, number>();
  const reportQuarter = normalizeReportQuarter(params.reportQuarter);
  const reportYear = normalizeReportYear(params.reportYear);
  const selectedReportPeriod = resolveSelectedReportQuarterPeriod({
    quarter: reportQuarter,
    year: reportYear
  });
  if (!selectedReportPeriod) {
    throw new Error("Для финансового импорта выберите отчетный квартал и год.");
  }

  // A report period may be imported only once per user. Reapplying the same
  // source period otherwise creates a second set of technical accrual rows.
  // A supplement is the deliberate exception: a second, separate report for money found later.
  const supplement = readSupplementSummary(importJob.summary);
  const supplementComment =
    supplement && typeof (importJob.summary as Record<string, unknown>)?.reportComment === "string"
      ? String((importJob.summary as Record<string, unknown>).reportComment)
      : null;
  const matchedUserIds = supplement ? [] : Array.from(
    new Set(
      importJob.rows
        .filter((row) => row.user_id && ["MATCH", "UPDATE", "NEEDS_REVIEW"].includes(row.action))
        .map((row) => row.user_id as string)
    )
  );
  if (matchedUserIds.length) {
    const existingReports = await prisma.financeReport.findMany({
      where: {
        userId: { in: matchedUserIds },
        periodStart: selectedReportPeriod.periodStart,
        periodEnd: selectedReportPeriod.periodEnd
      },
      select: {
        userId: true,
        amount: true,
        createdAt: true,
        user: { select: { name: true, email: true } }
      }
    });
    const duplicateUserIds = getDuplicateFinancialReportUserIds(matchedUserIds, existingReports);
    if (duplicateUserIds.length) {
      const sources = await findConfirmedImportsForReportPeriod({
        userIds: duplicateUserIds,
        quarter: reportQuarter,
        year: reportYear,
        excludeImportId: importJob.id
      });
      throw new Error(
        describeDuplicateFinancialReports({
          quarter: reportQuarter,
          year: reportYear,
          reports: existingReports
            .filter((report) => duplicateUserIds.includes(report.userId))
            .map((report) => ({
              userLabel: report.user?.name?.trim() || report.user?.email?.trim() || report.userId,
              amount: Number(report.amount ?? 0),
              createdAt: report.createdAt,
              sourceFiles: sources.get(report.userId) ?? []
            }))
        })
      );
    }
  }

  for (const item of params.allocations ?? []) {
    if (!item?.rowId) continue;
    allocationOverrides.set(item.rowId, numberFromLoose(item.netAmount));
  }

  const state: FinancialApplyState & {
    allocations: Array<{
      rowId: string;
      rowNumber: number;
      platformName: string | null;
      upc: string | null;
      userId: string;
      userLabel: string | null;
      releaseId: string;
      releaseTitle: string | null;
      grossAmount: number;
      commissionAmount: number;
      commissionRate: number;
      netAmount: number;
      artistName: string | null;
      labelName: string | null;
      usagePeriod: string | null;
      rightsType: string | null;
      territory: string | null;
      contentType: string | null;
      usageType: string | null;
      quantity: number | null;
      streams: number | null;
      paidStreams: number | null;
      authorAmount: number | null;
      relatedAmount: number | null;
      albumTitle: string | null;
      lyricsAuthor: string | null;
      musicAuthor: string | null;
      authorRightsShare: number | null;
      relatedRightsShare: number | null;
      isrc: string | null;
      licenseeCode: string | null;
      periodStart: string | null;
      periodEnd: string | null;
      sourceRowsCount: number;
      sourceRows: GroupedFinancialSourceRow[];
    }>;
  } = {
    previousBalances: {},
    financeReportIds: [],
    transactionIds: [],
    royaltyIds: [],
    royaltyTransactionIds: [],
    commissionIds: [],
    balanceTransactionIds: [],
    reportQuarter,
    reportYear,
    allocations: []
  };
  const applyContext = createFinancialApplyContext();

  let alreadyApplied = false;
  await prisma.$transaction(async (tx) => {
    // Applies are serialized and the import is re-checked under the lock: a double click, a retry
    // after a timeout or two admins at once must not create a second set of accruals.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('financial-import-apply', 0))`;
    const locked = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT status::text AS status FROM "icecream"."financial_imports"
      WHERE id::text = ${importJob.id} FOR UPDATE`;
    if (locked[0]?.status === "CONFIRMED") {
      alreadyApplied = true;
      return;
    }
    if (matchedUserIds.length) {
      const duplicate = await tx.financeReport.findFirst({
        where: {
          userId: { in: matchedUserIds },
          periodStart: selectedReportPeriod.periodStart,
          periodEnd: selectedReportPeriod.periodEnd
        },
        select: { id: true }
      });
      if (duplicate) {
        throw new Error("Отчёт за этот квартал только что создан другим импортом. Обновите страницу и проверьте импорты.");
      }
    }

    const releaseRepo = requireClientRepo<{
      findUnique: typeof tx.release.findUnique;
    }>(tx, "release", "financial import apply release lookup");
    const royaltyTransactionsRepo = requireClientRepo<{
      create: typeof tx.royalty_transactions.create;
    }>(tx, "royalty_transactions", "financial import apply royalty transactions");
    const transactionRepo = getTransactionRepo<{
      create?: typeof tx.transaction.create;
    }>(tx, "transaction");
    const royaltyRepo = getTransactionRepo<{
      create: typeof tx.royalty.create;
    }>(tx, "royalty");
    const commissionRepo = getTransactionRepo<{
      create: typeof tx.commission_calculations.create;
    }>(tx, "commission_calculations");
    const financialImportRowsRepo = requireClientRepo<{
      update: typeof tx.financial_import_rows.update;
    }>(tx, "financial_import_rows", "financial import apply row updates");
    const financialImportRepo = requireClientRepo<{
      update: typeof tx.financial_imports.update;
    }>(tx, "financial_imports", "financial import apply import update");
    const importHistoryRepo = requireClientRepo<{
      create: typeof tx.import_history.create;
    }>(tx, "import_history", "financial import apply history");
    const financeReportRepo = getTransactionRepo<{
      create: (args: {
        data: {
          userId: string;
          periodStart: Date;
          periodEnd: Date;
          amount: number;
          currency: string;
          status: "READY_TO_CONFIRM";
          agreedAt: Date | null;
        };
      }) => Promise<{ id: string }>;
    }>(tx, "financeReport");
    const hasLegacyTransactionTable = await hasIcecreamTable(tx, "transaction");
    const hasLegacyRoyaltyTable = await hasIcecreamTable(tx, "royalty");
    const hasLegacyCommissionTable = await hasIcecreamTable(tx, "commission_calculations");
    const userAggregates = new Map<string, { amount: number; periodStart: Date; periodEnd: Date }>();
    let appliedGrossTotal = 0;
    let appliedCommissionTotal = 0;
    let appliedNetTotal = 0;

    for (const row of importJob.rows) {
      if (!row.user_id || !row.matched_release_id) continue;
      if (!["MATCH", "UPDATE", "NEEDS_REVIEW"].includes(row.action)) continue;

      const normalized = { ...(row.normalized_data as Record<string, unknown>) };
      const release =
        row.matched_release ?? (await releaseRepo.findUnique({ where: { id: row.matched_release_id } }));
      const grossAmount = Number(
        (
          numberFromLoose(row.gross_amount) ||
          resolveFinancialNetAmount({
            gross_amount: row.gross_amount,
            royalty_total: normalized.royalty_total,
            royalty_author: normalized.royalty_author,
            royalty_related: normalized.royalty_related
          })
        ).toFixed(2)
      );

      if (!grossAmount) {
        continue;
      }

      const overrideNetRaw = allocationOverrides.get(row.id);
      const overrideNet =
        overrideNetRaw === undefined ? null : Number(Math.min(grossAmount, Math.max(0, overrideNetRaw)).toFixed(2));
      let commissionRate = numberFromLoose(row.commission_rate);
      let netAmount = Number(numberFromLoose(row.net_amount).toFixed(2));
      let commissionAmount = Number(numberFromLoose(row.commission_amount).toFixed(2));

      if (overrideNet !== null) {
        netAmount = overrideNet;
        commissionAmount = Number((grossAmount - netAmount).toFixed(2));
        commissionRate = grossAmount > 0 ? Number((commissionAmount / grossAmount).toFixed(4)) : 0;
      } else if (!netAmount && !commissionAmount) {
        commissionRate = (await resolvePlatformCommissionCached(row.user_id, release, applyContext)).rate;
        commissionAmount = Number((grossAmount * commissionRate).toFixed(2));
        netAmount = Number((grossAmount - commissionAmount).toFixed(2));
      } else {
        netAmount = Number(Math.min(grossAmount, Math.max(0, netAmount)).toFixed(2));
        commissionAmount = Number((grossAmount - netAmount).toFixed(2));
        commissionRate = grossAmount > 0 ? Number((commissionAmount / grossAmount).toFixed(4)) : 0;
      }

      appliedGrossTotal += grossAmount;
      appliedCommissionTotal += commissionAmount;
      appliedNetTotal += netAmount;

      const statementDate = parseDateLoose(String(normalized.release_date || normalized.end_date || "")) ?? new Date();
      const periodStart = parseDateLoose(String(normalized.release_date || "")) ?? statementDate;
      const periodEnd = parseDateLoose(String(normalized.end_date || "")) ?? statementDate;

      const upc = typeof normalized.upc === "string" ? normalized.upc : null;
      const rawData = row.raw_data as Record<string, unknown> | null;
      const sourceRows = parseFinancialSourceRowsData(rawData?.SourceRowsData);
      const sourceRowsCount = Math.max(1, Math.trunc(numberFromLoose(rawData?.Rows as string | number | null | undefined)));

      const royaltyTransaction = await royaltyTransactionsRepo.create({
        data: {
          financial_import_id: importJob.id,
          financial_import_row_id: row.id,
          user_id: row.user_id,
          release_id: row.matched_release_id,
          track_id: row.matched_track_id,
          gross_amount: grossAmount,
          platform_commission_amount: commissionAmount,
          commission_rate: commissionRate,
          net_amount: netAmount,
          platform_name: String(normalized.platform || ""),
          source_reference: String(upc || ""),
          metadata: {
            usageType: normalized.usage_type ?? null,
            quantity: numberFromLoose(normalized.quantity),
            upc,
            sourceRowsCount,
            sourceRows: rawData?.SourceRows ?? null,
            sourceRowsData: sourceRows
          }
        }
      });
      state.royaltyTransactionIds.push(royaltyTransaction.id);

      if (hasLegacyRoyaltyTable && royaltyRepo?.create) {
        const royalty = await royaltyRepo.create({
          data: {
            userId: row.user_id,
            releaseId: row.matched_release_id,
            amount: netAmount,
            statementDate,
            streams: Math.max(0, Math.trunc(numberFromLoose(normalized.quantity)))
          }
        });
        state.royaltyIds.push(royalty.id);
      }

      if (hasLegacyCommissionTable && commissionRepo?.create) {
        const commission = await commissionRepo.create({
          data: {
            financial_import_id: importJob.id,
            row_id: row.id,
            user_id: row.user_id,
            source_type: "royalty_import",
            source_reference: upc || importJob.source_file_name,
            gross_amount: grossAmount,
            commission_rate: commissionRate,
            commission_amount: commissionAmount,
            net_amount: netAmount
          }
        });
        state.commissionIds.push(commission.id);
      }

      await financialImportRowsRepo.update({
        where: { id: row.id },
        data: {
          gross_amount: grossAmount,
          commission_rate: commissionRate,
          commission_amount: commissionAmount,
          net_amount: netAmount
        }
      });

      state.allocations.push({
        rowId: row.id,
        rowNumber: row.row_number,
        platformName: String(normalized.platform || "") || null,
        upc,
        userId: row.user_id,
        userLabel: row.user?.name ?? row.user?.email ?? null,
        releaseId: row.matched_release_id,
        releaseTitle: release?.title ?? null,
        grossAmount,
        commissionAmount,
        commissionRate,
        netAmount,
        artistName: normalized.artist ?? null,
        labelName: release?.labelName ?? normalized.label ?? null,
        usagePeriod: normalized.usage_period ?? null,
        rightsType: normalized.rights_type ?? null,
        territory: normalized.territory ?? null,
        contentType: normalized.content_type ?? null,
        usageType: normalized.usage_type ?? null,
        quantity: numberFromLoose(normalized.quantity) || null,
        streams: numberFromLoose(normalized.streams) || null,
        paidStreams: numberFromLoose(normalized.paid_streams) || null,
        authorAmount: optionalNumberFromLoose(normalized.royalty_author),
        relatedAmount: optionalNumberFromLoose(normalized.royalty_related),
        albumTitle: normalized.album_title ?? null,
        lyricsAuthor: normalized.lyrics_author ?? null,
        musicAuthor: normalized.music_author ?? null,
        authorRightsShare: optionalNumberFromLoose(normalized.author_rights_share),
        relatedRightsShare: optionalNumberFromLoose(normalized.related_rights_share),
        isrc: normalized.isrc ?? null,
        licenseeCode: normalized.licensee_code ?? null,
        periodStart: normalized.release_date ?? null,
        periodEnd: normalized.end_date ?? null,
        sourceRowsCount,
        sourceRows
      });

      const aggregate = userAggregates.get(row.user_id);
      if (aggregate) {
        aggregate.amount += netAmount;
        if (periodStart < aggregate.periodStart) aggregate.periodStart = periodStart;
        if (periodEnd > aggregate.periodEnd) aggregate.periodEnd = periodEnd;
      } else {
        userAggregates.set(row.user_id, {
          amount: netAmount,
          periodStart,
          periodEnd
        });
      }
    }

    for (const [userId, aggregate] of userAggregates.entries()) {
      if (!financeReportRepo?.create) {
        continue;
      }

      const reportItems: UserReportLineItem[] = state.allocations
        .filter((allocation) => allocation.userId === userId)
        .flatMap((allocation, index) => {
          if (allocation.sourceRows.length === 0) {
            return [{
              id: `${allocation.rowId}:${index + 1}`,
              platformName: allocation.platformName?.trim() || "Без площадки",
              upc: allocation.upc?.trim() || "",
              releaseTitle: allocation.releaseTitle?.trim() || "Без названия",
              amount: Number(allocation.netAmount.toFixed(2)),
              artistName: allocation.artistName,
              labelName: allocation.labelName,
              usagePeriod: allocation.usagePeriod,
              rightsType: allocation.rightsType,
              territory: allocation.territory,
              contentType: allocation.contentType,
              usageType: allocation.usageType,
              quantity: allocation.quantity,
              streams: allocation.streams,
              paidStreams: allocation.paidStreams,
              authorAmount: allocation.authorAmount,
              relatedAmount: allocation.relatedAmount,
              albumTitle: allocation.albumTitle,
              lyricsAuthor: allocation.lyricsAuthor,
              musicAuthor: allocation.musicAuthor,
              authorRightsShare: allocation.authorRightsShare,
              relatedRightsShare: allocation.relatedRightsShare,
              isrc: allocation.isrc,
              licenseeCode: allocation.licenseeCode,
              periodStart: allocation.periodStart,
              periodEnd: allocation.periodEnd
            }];
          }

          const lineAmounts = distributeAmount(allocation.netAmount, allocation.sourceRows.map((sourceRow) => sourceRow.amount));

          return allocation.sourceRows
            .map((sourceRow, sourceIndex) => {
              const amount = lineAmounts[sourceIndex];

              return {
                id: `${allocation.rowId}:${sourceRow.rowNumber || sourceIndex + 1}`,
                platformName: sourceRow.platformName,
                upc: allocation.upc?.trim() || "",
                releaseTitle: sourceRow.title || allocation.releaseTitle?.trim() || "Без названия",
                amount,
                artistName: sourceRow.artistName ?? allocation.artistName,
                labelName: sourceRow.labelName ?? allocation.labelName,
                usagePeriod: sourceRow.usagePeriod,
                rightsType: sourceRow.rightsType,
                territory: sourceRow.territory,
                contentType: sourceRow.contentType,
                usageType: sourceRow.usageType ?? null,
                quantity: sourceRow.quantity,
                streams: sourceRow.streams,
                paidStreams: sourceRow.paidStreams,
                authorAmount: sourceRow.authorAmount,
                relatedAmount: sourceRow.relatedAmount,
                albumTitle: albumTitleOf(sourceRow, allocation.releaseTitle),
                lyricsAuthor: sourceRow.lyricsAuthor,
                musicAuthor: sourceRow.musicAuthor,
                authorRightsShare: sourceRow.authorRightsShare,
                relatedRightsShare: sourceRow.relatedRightsShare,
                isrc: sourceRow.isrc,
                licenseeCode: sourceRow.licenseeCode,
                periodStart: sourceRow.periodStart,
                periodEnd: sourceRow.periodEnd
              };
            })
            .filter((item) => item.amount !== 0 || item.quantity || item.streams);
        });

      const reportId = randomUUID();
      let persistedReportId = reportId;
      const reportPeriodStart = selectedReportPeriod?.periodStart ?? aggregate.periodStart;
      const reportPeriodEnd = selectedReportPeriod?.periodEnd ?? aggregate.periodEnd;

      try {
        const financeReport = await financeReportRepo.create({
          data: {
            userId,
            periodStart: reportPeriodStart,
            periodEnd: reportPeriodEnd,
            amount: Number(aggregate.amount.toFixed(2)),
            currency: "RUB",
            status: "READY_TO_CONFIRM",
            agreedAt: null
          }
        });
        persistedReportId = financeReport.id;
        state.financeReportIds.push(financeReport.id);
      } catch (error) {
        if (!isPrismaTableMissingError(error, "financeReport")) {
          throw error;
        }
      }

      if (hasLegacyTransactionTable && transactionRepo?.create) {
        const payloadTx = await transactionRepo.create({
          data: {
            userId,
            amount: 0,
            type: "ROYALTY",
            status: "PENDING",
            description: REPORT_PAYLOAD_DESCRIPTION,
            processedAt: null,
            metadata: buildStoredUserReportPayload({
              reportId: persistedReportId,
              workflowState: "ready_to_confirm",
              periodStart: reportPeriodStart,
              periodEnd: reportPeriodEnd,
              amount: Number(aggregate.amount.toFixed(2)),
              currency: "RUB",
              quarter: reportQuarter,
              year: reportYear,
              fallbackDate: reportPeriodEnd,
              adminComment: supplementComment,
              items: reportItems
            })
          },
          select: { id: true }
        });
        state.transactionIds.push(payloadTx.id);
      }
    }

    await financialImportRepo.update({
      where: { id: importJob.id },
      data: {
        status: "CONFIRMED",
        confirmed_at: new Date(),
        gross_amount_total: { set: Number(appliedGrossTotal.toFixed(2)) },
        net_amount_total: { set: Number(appliedNetTotal.toFixed(2)) },
        commission_total: { set: Number(appliedCommissionTotal.toFixed(2)) }
      }
    });

    await importHistoryRepo.create({
      data: {
        import_type: "finance",
        import_id: importJob.id,
        action: "APPLY",
        actor_id: params.adminId,
        description: "Financial import applied",
        metadata: state
      }
    });
  }, {
    maxWait: 10_000,
    timeout: 60_000
  });

  if (alreadyApplied) {
    return financialImportsRepo.findUniqueOrThrow({
      where: { id: params.importId },
      include: FINANCIAL_IMPORT_INCLUDE
    });
  }

  // ICECREAMMUSIC LEGACY: artists with new royalties are re-checked by the next scheduled batch.
  await markLegacyStale(
    prisma,
    "ARTIST",
    Array.from(new Set(importJob.rows.map((row) => row.user_id).filter((id): id is string => Boolean(id))))
  );

  await createAdminLog(prisma, {
    adminId: params.adminId,
    action: "smart_financial_apply",
    targetType: "financial_import",
    targetId: params.importId
  });

  const item = await financialImportsRepo.findUniqueOrThrow({
    where: { id: params.importId },
    include: FINANCIAL_IMPORT_INCLUDE
  });
  const selectionMap = new Map<string, FinancialReportSelection>();
  if (reportQuarter && reportYear) {
    selectionMap.set(params.importId, { reportQuarter, reportYear });
  }
  return attachFinancialReportSelection(item, selectionMap);
}

export async function rollbackFinancialImport(params: {
  importId: string;
  adminId: string;
  reportQuarter?: number | null;
  reportYear?: number | null;
}) {
  const financialImportsRepo = requireClientRepo<{
    findUniqueOrThrow: typeof prisma.financial_imports.findUniqueOrThrow;
    update: typeof prisma.financial_imports.update;
  }>(prisma, "financial_imports", "financial import rollback");
  const importHistoryReadRepo = requireClientRepo<{
    findFirst: typeof prisma.import_history.findFirst;
  }>(prisma, "import_history", "financial import rollback history read");

  const importJob = await financialImportsRepo.findUniqueOrThrow({
    where: { id: params.importId }
  });
  if (importJob.status === "CONFIRMED" && !readSupplementSummary(importJob.summary)) {
    const activeSupplements = findActiveSupplementsOf(importJob.id, await loadSupplementImports());
    if (activeSupplements.length) {
      throw new Error(describeSourceRollbackBlock(activeSupplements));
    }
  }
  const reportQuarter = normalizeReportQuarter(params.reportQuarter);
  const reportYear = normalizeReportYear(params.reportYear);

  const applyHistory = await importHistoryReadRepo.findFirst({
    where: {
      import_type: "finance",
      import_id: params.importId,
      action: "APPLY"
    },
    orderBy: { created_at: "desc" }
  });

  if (!applyHistory?.metadata) {
    await financialImportsRepo.update({
      where: { id: params.importId },
      data: {
        status: "ROLLED_BACK",
        rolled_back_at: new Date()
      }
    });

    if (reportQuarter && reportYear) {
      await prisma.import_history.create({
        data: {
          import_type: "finance",
          import_id: params.importId,
          action: "ROLLBACK",
          actor_id: params.adminId,
          description: "Financial import rolled back",
          metadata: {
            reportQuarter,
            reportYear
          }
        }
      });
    }

    const item = await financialImportsRepo.findUniqueOrThrow({
      where: { id: params.importId },
      include: FINANCIAL_IMPORT_INCLUDE
    });
    const selectionMap = new Map<string, FinancialReportSelection>();
    if (reportQuarter && reportYear) {
      selectionMap.set(params.importId, { reportQuarter, reportYear });
    }
    return attachFinancialReportSelection(item, selectionMap);
  }

  const metadata = applyHistory.metadata as FinancialApplyState;
  const rollbackReportQuarter = reportQuarter ?? normalizeReportQuarter(metadata.reportQuarter);
  const rollbackReportYear = reportYear ?? normalizeReportYear(metadata.reportYear);

  // Agreed reports were credited to the legacy balance cache; it is reduced with them.
  const agreedReportDeltas = new Map<string, number>();
  await prisma.$transaction(async (tx) => {
    if (importJob.status === "CONFIRMED" && metadata.financeReportIds?.length) {
      const reports = await tx.financeReport.findMany({
        where: { id: { in: metadata.financeReportIds } },
        select: { id: true, userId: true, amount: true, status: true }
      });
      const conflicts = await findReportPayoutConflicts(tx, {
        userIds: reports.map((report) => report.userId),
        reportIds: reports.map((report) => report.id),
        quarter: rollbackReportQuarter ?? null,
        year: rollbackReportYear ?? null
      });
      if (conflicts.length) {
        throw new Error(`Откат невозможен. ${describeReportPayoutConflicts(conflicts)}`);
      }
      for (const report of reports) {
        if (report.status !== "AGREED") continue;
        agreedReportDeltas.set(report.userId, (agreedReportDeltas.get(report.userId) ?? 0) - Number(report.amount ?? 0));
      }
    }

    const balanceTransactionsRepo = requireClientRepo<{
      deleteMany: typeof tx.balance_transactions.deleteMany;
    }>(tx, "balance_transactions", "financial import rollback balance transactions");
    const commissionRepo = getTransactionRepo<{
      deleteMany: typeof tx.commission_calculations.deleteMany;
    }>(tx, "commission_calculations");
    const royaltyTransactionsRepo = requireClientRepo<{
      deleteMany: typeof tx.royalty_transactions.deleteMany;
    }>(tx, "royalty_transactions", "financial import rollback royalty transactions");
    const transactionRepo = getTransactionRepo<{
      deleteMany?: typeof tx.transaction.deleteMany;
    }>(tx, "transaction");
    const royaltyRepo = getTransactionRepo<{
      deleteMany: typeof tx.royalty.deleteMany;
    }>(tx, "royalty");
    const financeReportRepo = getTransactionRepo<{
      deleteMany: (args: { where: { id: { in: string[] } } }) => Promise<unknown>;
    }>(tx, "financeReport");
    const hasLegacyTransactionTable = await hasIcecreamTable(tx, "transaction");
    const hasLegacyRoyaltyTable = await hasIcecreamTable(tx, "royalty");
    const hasLegacyCommissionTable = await hasIcecreamTable(tx, "commission_calculations");
    const userRepo = requireClientRepo<{
      update: typeof tx.user.update;
    }>(tx, "user", "financial import rollback user balance");
    const financialImportRepo = requireClientRepo<{
      update: typeof tx.financial_imports.update;
    }>(tx, "financial_imports", "financial import rollback import update");
    const importHistoryRepo = requireClientRepo<{
      create: typeof tx.import_history.create;
    }>(tx, "import_history", "financial import rollback history");

    if (metadata.balanceTransactionIds?.length) {
      await balanceTransactionsRepo.deleteMany({
        where: { id: { in: metadata.balanceTransactionIds } }
      });
    }
    if (hasLegacyCommissionTable && metadata.commissionIds?.length && commissionRepo?.deleteMany) {
      await commissionRepo.deleteMany({
        where: { id: { in: metadata.commissionIds } }
      });
    }
    if (metadata.royaltyTransactionIds?.length) {
      await royaltyTransactionsRepo.deleteMany({
        where: { id: { in: metadata.royaltyTransactionIds } }
      });
    }
    if (hasLegacyTransactionTable && metadata.transactionIds?.length && transactionRepo?.deleteMany) {
      await transactionRepo.deleteMany({
        where: { id: { in: metadata.transactionIds } }
      });
    }
    if (hasLegacyRoyaltyTable && metadata.royaltyIds?.length && royaltyRepo?.deleteMany) {
      await royaltyRepo.deleteMany({
        where: { id: { in: metadata.royaltyIds } }
      });
    }
    if (metadata.financeReportIds?.length && financeReportRepo?.deleteMany) {
      await financeReportRepo.deleteMany({
        where: { id: { in: metadata.financeReportIds } }
      });
    }

    for (const [userId, balance] of Object.entries(metadata.previousBalances ?? {})) {
      await userRepo.update({
        where: { id: userId },
        data: { balance }
      });
    }
    for (const [userId, delta] of agreedReportDeltas) {
      if (Math.abs(delta) < 0.005) continue;
      await userRepo.update({
        where: { id: userId },
        data: { balance: { increment: Number(delta.toFixed(2)) } }
      });
    }

    await financialImportRepo.update({
      where: { id: params.importId },
      data: {
        status: "ROLLED_BACK",
        rolled_back_at: new Date()
      }
    });

    await importHistoryRepo.create({
      data: {
        import_type: "finance",
        import_id: params.importId,
        action: "ROLLBACK",
        actor_id: params.adminId,
        description: "Financial import rolled back",
        metadata: {
          reportQuarter: rollbackReportQuarter,
          reportYear: rollbackReportYear
        }
      }
    });
  }, {
    maxWait: 10_000,
    timeout: 60_000
  });

  const item = await financialImportsRepo.findUniqueOrThrow({
    where: { id: params.importId },
    include: FINANCIAL_IMPORT_INCLUDE
  });
  const selectionMap = new Map<string, FinancialReportSelection>();
  if (rollbackReportQuarter && rollbackReportYear) {
    selectionMap.set(params.importId, { reportQuarter: rollbackReportQuarter, reportYear: rollbackReportYear });
  }
  return attachFinancialReportSelection(item, selectionMap);
}

export async function listSmartCatalogSyncImports(limit = 100) {
  const [catalog, finance] = await Promise.all([
    prisma.catalog_imports.findMany({
      orderBy: { created_at: "desc" },
      take: limit
    }),
    prisma.financial_imports.findMany({
      orderBy: { created_at: "desc" },
      take: limit
    })
  ]);

  const selections = await resolveFinancialReportSelections(finance.map((item) => item.id));

  return {
    catalog,
    finance: finance.map((item) => attachFinancialReportSelection(item, selections))
  };
}

export async function deleteSmartCatalogSyncImport(params: {
  kind: SmartImportKind;
  importId: string;
  adminId: string;
}) {
  if (params.kind === "catalog") {
    const item = await prisma.catalog_imports.findUnique({
      where: { id: params.importId },
      select: {
        id: true,
        status: true,
        source_file_name: true
      }
    });

    if (!item) {
      throw new Error("Import not found");
    }

    await prisma.$transaction(async (tx) => {
      const importHistoryRepo = requireClientRepo<{
        deleteMany: typeof tx.import_history.deleteMany;
      }>(tx, "import_history", "smart catalog sync import history cleanup");

      await importHistoryRepo.deleteMany({
        where: {
          import_type: "catalog",
          import_id: params.importId
        }
      });

      await tx.catalog_imports.delete({
        where: { id: params.importId }
      });
    }, SMART_IMPORT_DELETE_TRANSACTION_OPTIONS);

    await createAdminLog({
      adminId: params.adminId,
      action: "catalog_sync_import_deleted",
      targetType: "catalog_import",
      targetId: params.importId,
      details: {
        kind: "catalog",
        status: item.status,
        source_file_name: item.source_file_name
      }
    }).catch(() => null);

    return {
      ok: true,
      id: params.importId,
      kind: params.kind
    };
  }

  const item = await prisma.financial_imports.findUnique({
    where: { id: params.importId },
    select: {
      id: true,
      status: true,
      source_file_name: true
    }
  });

  if (!item) {
    throw new Error("Import not found");
  }

  const rolledBackBeforeDelete = shouldRollbackFinancialImportBeforeDelete(item.status);
  if (rolledBackBeforeDelete) {
    await rollbackFinancialImport({
      importId: params.importId,
      adminId: params.adminId
    });
  }

  await prisma.$transaction(async (tx) => {
    const importHistoryRepo = requireClientRepo<{
      deleteMany: typeof tx.import_history.deleteMany;
    }>(tx, "import_history", "smart finance import history cleanup");

    await importHistoryRepo.deleteMany({
      where: {
        import_type: "finance",
        import_id: params.importId
      }
    });

    // Rollback only removes rows it recorded at apply time. Anything else created by this
    // import would lose its import link on delete (ON DELETE SET NULL) and then show up in
    // the artist's wallet history as a real accrual, so remove it together with the import.
    await tx.balance_transactions.deleteMany({
      where: { royalty_transaction: { financial_import_id: params.importId } }
    });
    await tx.royalty_transactions.deleteMany({
      where: { financial_import_id: params.importId }
    });

    await tx.financial_imports.delete({
      where: { id: params.importId }
    });
  }, SMART_IMPORT_DELETE_TRANSACTION_OPTIONS);

  await createAdminLog({
    adminId: params.adminId,
    action: "finance_import_deleted",
    targetType: "financial_import",
    targetId: params.importId,
    details: {
      kind: "finance",
      status: item.status,
      source_file_name: item.source_file_name,
      rolled_back_before_delete: rolledBackBeforeDelete
    }
  }).catch(() => null);

  return {
    ok: true,
    id: params.importId,
    kind: params.kind,
    rolledBackBeforeDelete
  };
}

export async function getSmartCatalogSyncImportDetails(kind: SmartImportKind, importId: string) {
  if (kind === "catalog") {
    return prisma.catalog_imports.findUnique({
      where: { id: importId },
      include: CATALOG_IMPORT_INCLUDE
    });
  }

  const item = await prisma.financial_imports.findUnique({
    where: { id: importId },
    include: FINANCIAL_IMPORT_INCLUDE
  });

  if (!item) {
    return null;
  }

  if (item.status === "PREVIEW") {
    const previewItem = await recomputeFinancialPreviewSnapshot(importId);
    if (!previewItem) return null;
    const selections = await resolveFinancialReportSelections([previewItem.id]);
    return attachFinancialReportSelection(previewItem, selections);
  }

  const selections = await resolveFinancialReportSelections([item.id]);
  return attachFinancialReportSelection(item, selections);
}

// ---------------------------------------------------------------------------
// Unallocated money and supplements: money from applied imports that matched no artist,
// found again once the release appears in the catalog, and paid out as a separate report.

const APPLIED_FINANCE_ACTIONS = ["MATCH", "UPDATE", "NEEDS_REVIEW"];

async function loadSupplementImports() {
  return prisma.financial_imports.findMany({
    where: { file_format: SUPPLEMENT_FILE_FORMAT },
    select: { id: true, status: true, summary: true, source_file_name: true }
  });
}

async function loadUnallocatedSources(importId?: string) {
  const imports = await prisma.financial_imports.findMany({
    where: {
      status: "CONFIRMED",
      file_format: { not: SUPPLEMENT_FILE_FORMAT },
      ...(importId ? { id: importId } : {})
    },
    select: { id: true, source_file_name: true, confirmed_at: true, created_at: true, summary: true, auto_detected_map: true }
  });
  const selections = await resolveFinancialReportSelections(imports.map((item) => item.id));
  return imports.map((item) => {
    const selection = selections.get(item.id);
    return {
      ...item,
      quarter: selection?.reportQuarter ?? null,
      year: selection?.reportYear ?? null
    };
  });
}

function unallocatedRowsWhere(importIds: string[]) {
  return {
    import_id: { in: importIds },
    gross_amount: { gt: 0 },
    OR: [{ user_id: null }, { action: { notIn: APPLIED_FINANCE_ACTIONS } }]
  };
}

export async function getFinanceUnallocatedOverview() {
  const [sources, supplements] = await Promise.all([loadUnallocatedSources(), loadSupplementImports()]);
  if (!sources.length) return { totalAmount: 0, totalRows: 0, imports: [] };
  const rows = await prisma.financial_import_rows.findMany({
    where: unallocatedRowsWhere(sources.map((item) => item.id)),
    select: { id: true, import_id: true, action: true, user_id: true, gross_amount: true }
  });
  return summarizeUnallocated({ imports: sources, rows, claimed: collectClaimedSourceRowIds(supplements) });
}

/** "Что внутри": the money still in the pool grouped by track, optionally of one import. */
export async function getFinanceUnallocatedDetails(params: { importId?: string } = {}) {
  const [sources, supplements] = await Promise.all([loadUnallocatedSources(params.importId), loadSupplementImports()]);
  if (!sources.length) return { totalAmount: 0, totalRows: 0, groups: [] };
  const rows = await prisma.financial_import_rows.findMany({
    where: unallocatedRowsWhere(sources.map((item) => item.id)),
    select: {
      id: true,
      import_id: true,
      action: true,
      user_id: true,
      gross_amount: true,
      error_message: true,
      normalized_data: true
    }
  });
  return groupUnallocatedRows({
    rows,
    imports: new Map(
      sources.map((item) => [item.id, { fileName: item.source_file_name, quarter: item.quarter, year: item.year }])
    ),
    claimed: collectClaimedSourceRowIds(supplements)
  });
}

export async function buildFinanceUnallocatedWorkbook(params: { importId?: string } = {}) {
  const details = await getFinanceUnallocatedDetails(params);
  const sheetRows = details.groups.map((group) => ({
    "Трек": group.title,
    "Артист": group.artist,
    "Альбом": group.album,
    ISRC: group.isrc,
    UPC: group.upcs.join(", "),
    "Код": group.codes.join(", "),
    "Площадки": group.platforms.join(", "),
    "Импорты": group.imports.map((item) => `${item.fileName} (${item.quarterLabel})`).join("; "),
    "Строк": group.rows,
    "Прослушивания": group.streams,
    "Сумма, ₽": group.amount,
    "Почему не распределено": group.reasons.join("; ")
  }));
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(sheetRows);
  worksheet["!cols"] = [32, 24, 24, 16, 18, 14, 28, 40, 8, 14, 12, 40].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(workbook, worksheet, "Нераспределённое");
  const day = new Date().toISOString().slice(0, 10);
  return {
    buffer: XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer,
    fileName: `unallocated-${params.importId ? `${params.importId.slice(0, 8)}-` : ""}${day}.xlsx`
  };
}

type ScannedCandidateRow = CandidateRow & {
  trackId: string | null;
  confidence: number;
  reason: string;
};

async function scanUnallocatedRows(params: { importId?: string; userId?: string } = {}) {
  const [sources, supplements] = await Promise.all([loadUnallocatedSources(params.importId), loadSupplementImports()]);
  const stats = { scannedRows: 0, notFound: 0, notApproved: 0, conflicts: 0 };
  if (!sources.length) return { sources, rows: [] as ScannedCandidateRow[], stats };

  const claimed = collectClaimedSourceRowIds(supplements);
  const sourceById = new Map(sources.map((item) => [item.id, item]));
  const poolRows = (
    await prisma.financial_import_rows.findMany({
      where: unallocatedRowsWhere(sources.map((item) => item.id)),
      select: { id: true, import_id: true, gross_amount: true, normalized_data: true },
      orderBy: { row_number: "asc" }
    })
  ).filter((row) => !claimed.has(row.id));
  stats.scannedRows = poolRows.length;

  const context = createSmartMatchContext();
  const upcOwners = new Map<string, Promise<Set<string>>>();
  const createdByCatalog = new Map<string, Promise<boolean>>();
  const matched = await mapWithConcurrency(poolRows, 8, async (row) => {
    const normalized = { ...((row.normalized_data ?? {}) as NormalizedRow) };
    const match = await findFinancialMatchWithContext(normalized, context);
    if (match.action !== "MATCH" || !match.ownerUserId || !match.matchedReleaseId || !SUPPLEMENT_RULES.has(match.rule ?? "")) {
      stats.notFound += 1;
      return null;
    }
    if (params.userId && match.ownerUserId !== params.userId) return null;
    const release = (match.release ?? {}) as Record<string, unknown>;
    // Money goes only to releases that passed moderation or that an admin created by catalog import.
    const trusted =
      release.status === "approved" ||
      (await getMemoized(createdByCatalog, match.matchedReleaseId, async () =>
        (await prisma.catalog_import_rows.count({ where: { created_release_id: match.matchedReleaseId } })) > 0
      ));
    if (!trusted) {
      stats.notApproved += 1;
      return null;
    }
    const releaseUpc = typeof release.upc === "string" && release.upc.trim() ? release.upc.trim() : null;
    const upcKey = normalizeAnalyticsUpc(releaseUpc ?? "");
    if (upcKey) {
      const owners = await getMemoized(upcOwners, upcKey, async () => {
        const releases = await prisma.release.findMany({ where: { upc: upcKey }, select: { userId: true } });
        return new Set(releases.map((item) => item.userId));
      });
      if (owners.size > 1) {
        stats.conflicts += 1;
        return null;
      }
    }
    const source = sourceById.get(row.import_id);
    const appliedAt = source?.confirmed_at ?? source?.created_at ?? null;
    const releaseDate = release.date instanceof Date ? release.date : release.date ? new Date(String(release.date)) : null;
    return {
      rowId: row.id,
      importId: row.import_id,
      userId: match.ownerUserId,
      userLabel: "",
      releaseId: match.matchedReleaseId,
      releaseTitle: typeof release.title === "string" ? release.title : "Без названия",
      upc: releaseUpc,
      rule: match.rule ?? "",
      amount: Number(numberFromLoose(row.gross_amount as unknown as string).toFixed(2)),
      releaseAddedAfterImport: Boolean(appliedAt && releaseDate && releaseDate > appliedAt),
      trackId: match.matchedTrackId ?? null,
      confidence: match.confidence,
      reason: match.reason
    } satisfies ScannedCandidateRow;
  });

  const rows = matched.filter((row): row is ScannedCandidateRow => row !== null);
  const userIds = [...new Set(rows.map((row) => row.userId))];
  if (userIds.length) {
    const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } });
    const labels = new Map(users.map((user) => [user.id, user.name?.trim() || user.email?.trim() || user.id]));
    for (const row of rows) row.userLabel = labels.get(row.userId) ?? row.userId;
  }
  return { sources, rows, stats };
}

/** Finds which unallocated money now matches a release. Read-only: nothing is paid. */
export async function scanFinanceUnallocatedCandidates(params: { importId?: string; userId?: string } = {}) {
  const { sources, rows, stats } = await scanUnallocatedRows(params);
  const userIds = [...new Set(rows.map((row) => row.userId))];
  const [accruals, payouts] = userIds.length
    ? await Promise.all([
        prisma.royalty_transactions.findMany({
          where: { user_id: { in: userIds }, reversed_at: null },
          select: { user_id: true },
          distinct: ["user_id"]
        }),
        prisma.payouts.findMany({
          where: { userId: { in: userIds } },
          select: { userId: true, status: true, confirmed: true, requisites: true }
        })
      ])
    : [[], []];
  const payoutQuarters = new Map<string, Set<string>>();
  for (const payout of payouts) {
    if (!(isActivePayoutStatus(payout.status) || payout.status === "PAID" || payout.confirmed === true)) continue;
    const periods = getPayoutPeriods(payout.requisites, 0);
    if (!periods.length) continue;
    const set = payoutQuarters.get(payout.userId) ?? new Set<string>();
    for (const period of periods) set.add(`${period.year}-${period.quarter}`);
    payoutQuarters.set(payout.userId, set);
  }
  const candidates = groupSupplementCandidates({
    rows,
    imports: new Map(sources.map((item) => [item.id, { fileName: item.source_file_name, quarter: item.quarter, year: item.year }])),
    usersWithAccruals: new Set(accruals.map((item) => item.user_id)),
    payoutQuarters
  });
  return {
    candidates,
    stats: { ...stats, candidates: candidates.length, amount: Number(candidates.reduce((sum, item) => sum + item.amount, 0).toFixed(2)) }
  };
}

let supplementQueue: Promise<unknown> = Promise.resolve();

function withSupplementLock<T>(task: () => Promise<T>): Promise<T> {
  const run = supplementQueue.then(task, task);
  supplementQueue = run.catch(() => undefined);
  return run;
}

/** Pays one candidate (one artist, one source import) as a separate supplement report. */
export async function applyFinanceSupplement(params: {
  sourceImportId: string;
  userId: string;
  adminId: string;
  reportQuarter?: number | null;
  reportYear?: number | null;
}) {
  return withSupplementLock(async () => {
    const { sources, rows } = await scanUnallocatedRows({ importId: params.sourceImportId, userId: params.userId });
    const source = sources[0];
    if (!source) throw new Error("Исходный импорт не найден или не применён.");
    if (!rows.length) {
      throw new Error("Для этого артиста в импорте больше нет нераспределённых строк: возможно, их уже начислили.");
    }

    const reportQuarter = normalizeReportQuarter(params.reportQuarter) ?? source.quarter;
    const reportYear = normalizeReportYear(params.reportYear) ?? source.year;
    if (!reportQuarter || !reportYear) throw new Error("Выберите квартал для доначисления.");

    const sourceRows = await prisma.financial_import_rows.findMany({
      where: { id: { in: rows.map((row) => row.rowId) } },
      orderBy: { row_number: "asc" }
    });
    const matchByRow = new Map(rows.map((row) => [row.rowId, row]));
    const commissionAlreadyDeducted = (source.summary as Record<string, unknown> | null)?.commissionAlreadyDeducted === true;
    const userLabel = rows[0].userLabel;
    const grossTotal = Number(rows.reduce((sum, row) => sum + row.amount, 0).toFixed(2));

    const created = await prisma.financial_imports.create({
      data: {
        source_file_name: `Доначисление · ${userLabel} · ${source.source_file_name}`,
        file_format: SUPPLEMENT_FILE_FORMAT,
        status: "PREVIEW",
        total_rows: sourceRows.length,
        matched_rows: sourceRows.length,
        gross_amount_total: grossTotal,
        auto_detected_map: source.auto_detected_map ?? undefined,
        created_by_admin_id: params.adminId,
        summary: {
          kind: SUPPLEMENT_KIND,
          sourceImportId: source.id,
          sourceFileName: source.source_file_name,
          sourceRowIds: sourceRows.map((row) => row.id),
          userId: params.userId,
          commissionAlreadyDeducted,
          reportComment: supplementReportComment(reportQuarter, reportYear, source.quarter, source.year)
        },
        rows: {
          create: sourceRows.map((row) => {
            const match = matchByRow.get(row.id)!;
            const normalized = { ...((row.normalized_data ?? {}) as Record<string, unknown>) };
            const preview = { ...((normalized.__preview ?? {}) as Record<string, unknown>), status: "MATCH", reason: match.reason };
            const gross = Number(numberFromLoose(row.gross_amount as unknown as string).toFixed(2));
            return {
              row_number: row.row_number,
              action: "MATCH",
              confidence_score: match.confidence,
              raw_data: row.raw_data ?? {},
              normalized_data: {
                ...normalized,
                upc: (typeof normalized.upc === "string" && normalized.upc.trim()) || match.upc || null,
                supplement_source_row_id: row.id,
                __preview: preview
              },
              detected_match_rule: match.rule,
              matched_release_id: match.releaseId,
              matched_track_id: match.trackId,
              user_id: match.userId,
              gross_amount: gross,
              ...(commissionAlreadyDeducted ? { net_amount: gross, commission_amount: 0, commission_rate: 0 } : {})
            };
          })
        }
      },
      select: { id: true }
    });

    try {
      return await applyFinancialImport({ importId: created.id, adminId: params.adminId, reportQuarter, reportYear });
    } catch (error) {
      await prisma.financial_imports.delete({ where: { id: created.id } }).catch(() => undefined);
      throw error;
    }
  });
}
