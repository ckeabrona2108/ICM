// @ts-nocheck
import { markLegacyStale } from "@/lib/legacy/stale";
import { Prisma, type PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { applyAnalyticsPeriodVariant, normalizeAnalyticsPeriodDays } from "@/lib/analytics-period";
import { sqlTimestamp } from "@/lib/analytics-window";
import { normalizeAnalyticsUpc } from "@/lib/analytics-upc";
import {
  normalizeAnalyticsPlatform,
  normalizeAnalyticsPlatformHeader
} from "@/lib/analytics-platform";
import { clearAnalyticsDetail, replaceAnalyticsDetail, type AnalyticsDetailRow } from "@/lib/analytics-detail";
import { AUDIENCE_DIMENSIONS, normalizeAudienceValue, type AudienceDimension } from "@/lib/analytics-audience";
import { normalizeIsrc, readValidIsrc } from "@/lib/track-isrc";
import { isReleaseCopyClosed } from "@/lib/release-deletion-state";

interface ParsedAnalyticsCsvRow {
  track: string;
  artist: string;
  album: string;
  country: string;
  platform: string;
  upc: string;
  report_date: Date;
  pay_streams: number;
  streams: number;
  /** Filled only when the export has these columns (Звонко: ISRC, Возраст, Пол, Тип устройства, ОС). */
  isrc?: string;
  age?: string;
  gender?: string;
  device?: string;
  os?: string;
}

interface GroupedAnalyticsRow {
  report_date: Date;
  upc: string;
  country: string;
  platform: string;
  streams: number;
  pay_streams: number;
  trackNames: Set<string>;
  artistNames: Set<string>;
  albumNames: Set<string>;
}

export interface AnalyticsImportResult {
  source_file_name: string;
  report_date: string;
  totalCsvRows: number;
  groupedRows: number;
  imported_rows: number;
  matched_rows: number;
  unmatched_rows: number;
  touchedUsersCount: number;
  touchedReleasesCount: number;
  platforms_count: number;
  rows_with_unknown_platform: number;
  topPlatform: string | null;
  /** Per-track rows written (export with an ISRC column). */
  track_rows?: number;
  /** Listener rows written per dimension (age, gender, device, os). */
  audience_rows?: Record<string, number>;
  /** Set when the file carried only ISRC/audience columns and the main numbers were kept. */
  base_skipped?: boolean;
  extended_warning?: string | null;
}

interface AnalyticsPlatformSummaryRepo {
  deleteMany: (args: unknown) => Promise<unknown>;
  findMany: (args: unknown) => Promise<Array<{ platform: string; streams: number }>>;
  createMany: (args: unknown) => Promise<unknown>;
}

type SnapshotUniqueMode = "platform" | "legacy_country" | "legacy_no_platform";

const ANALYTICS_STORAGE_UNAVAILABLE_CODE = "ANALYTICS_STORAGE_UNAVAILABLE";

function createAnalyticsStorageUnavailableError(missingRepos: string[]): Error {
  const error = new Error(
    `Analytics data storage is unavailable: missing Prisma repos ${missingRepos.join(", ")}.`
  );
  (error as Error & { code?: string }).code = ANALYTICS_STORAGE_UNAVAILABLE_CODE;
  return error;
}

export function isAnalyticsStorageUnavailableError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: string }).code === ANALYTICS_STORAGE_UNAVAILABLE_CODE
  );
}

function assertAnalyticsStorageRepos(client: PrismaClient | Prisma.TransactionClient): void {
  const requiredRepos = [
    "analytics_report_snapshots",
    "analytics_daily_summaries",
    "unmatched_analytics_imports"
  ] as const;
  const missingRepos = requiredRepos.filter((repoName) => {
    const repo = (client as Record<string, unknown>)[repoName];
    return !repo || typeof repo !== "object";
  });

  if (missingRepos.length > 0) {
    throw createAnalyticsStorageUnavailableError([...missingRepos]);
  }
}

function isUnknownPlatformUniqueKeyError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes("Unknown argument `releaseId_reportDate_country_platform`") ||
    error.message.includes("releaseId_reportDate_country_platform")
  );
}

function isUnknownPlatformFieldError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes("Unknown argument `platform`") ||
    error.message.includes("Invalid value for argument `by`") ||
    error.message.includes("Expected AnalyticsReportSnapshotScalarFieldEnum")
  );
}

function isRawPlatformQueryUnavailableError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes("column \"platform\" does not exist") ||
    error.message.includes("relation \"analytics_report_snapshots\" does not exist")
  );
}

function toNumber(value: bigint | number | null): number {
  if (value == null) return 0;
  if (typeof value === "bigint") return Number(value);
  return value;
}

function isUnknownSummaryPlatformFieldError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes("Unknown argument `topPlatform`") ||
    error.message.includes("Unknown argument `platforms_count`")
  );
}

function isOnConflictConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes("42P10") ||
    error.message.includes("no unique or exclusion constraint matching the ON CONFLICT specification")
  );
}

function getAnalyticsPlatformSummaryRepo(
  tx: Prisma.TransactionClient | PrismaClient
): AnalyticsPlatformSummaryRepo | null {
  const repo = (tx as { analytics_platform_summaries?: AnalyticsPlatformSummaryRepo })
    .analytics_platform_summaries;

  return repo ?? null;
}

type AnalyticsSnapshotRow = {
  release_id: string;
  user_id: string;
  upc: string;
  report_date: Date;
  period_days: number;
  country: string;
  platform: string;
  streams: number;
  pay_streams: number;
  track_name: string | null;
  artist_name: string | null;
  album_name: string | null;
  source_file_name: string;
};

const SNAPSHOT_INSERT_CHUNK_SIZE = 2_000;

// Большие выгрузки (десятки тысяч строк) по одной строке не успевают в таймаут транзакции.
// Старые данные за эти даты уже удалены, поэтому пишем пачками через createMany,
// а построчный upsert оставляем только для старых схем без колонки platform.
async function insertAnalyticsSnapshots(params: {
  tx: Prisma.TransactionClient;
  modeRef: { current: SnapshotUniqueMode };
  rows: AnalyticsSnapshotRow[];
}): Promise<number> {
  const { tx, modeRef, rows } = params;
  if (rows.length === 0) return 0;

  if (modeRef.current === "platform") {
    try {
      const now = new Date();
      for (let index = 0; index < rows.length; index += SNAPSHOT_INSERT_CHUNK_SIZE) {
        await tx.analytics_report_snapshots.createMany({
          data: rows.slice(index, index + SNAPSHOT_INSERT_CHUNK_SIZE).map((row) => ({
            id: randomUUID(),
            ...row,
            updated_at: now
          }))
        });
      }
      return rows.length;
    } catch (error) {
      if (!isUnknownPlatformFieldError(error)) throw error;
      modeRef.current = "legacy_no_platform";
    }
  }

  for (const row of rows) {
    await upsertAnalyticsSnapshotCompat({ tx, modeRef, row });
  }
  return rows.length;
}

async function upsertAnalyticsSnapshotCompat(params: {
  tx: Prisma.TransactionClient;
  modeRef: { current: SnapshotUniqueMode };
  row: AnalyticsSnapshotRow;
}): Promise<void> {
  const { tx, modeRef, row } = params;

  const whereByCountry = {
    release_id: row.release_id,
    report_date: row.report_date,
    country: row.country
  };
  const whereByCountryPlatform = {
    ...whereByCountry,
    platform: row.platform
  };

  const findExisting = async (): Promise<{ id: string } | null> => {
    if (modeRef.current === "platform") {
      try {
        return await tx.analytics_report_snapshots.findFirst({
          where: whereByCountryPlatform,
          select: { id: true }
        });
      } catch (error) {
        if (!isUnknownPlatformFieldError(error)) throw error;
        modeRef.current = "legacy_no_platform";
      }
    }

    return tx.analytics_report_snapshots.findFirst({
      where: whereByCountry,
      select: { id: true }
    });
  };

  const createWithPlatform = async () => {
    await tx.analytics_report_snapshots.create({
      data: {
        id: randomUUID(),
        user_id: row.user_id,
        release_id: row.release_id,
        upc: row.upc,
        report_date: row.report_date,
        period_days: row.period_days,
        country: row.country,
        platform: row.platform,
        streams: row.streams,
        pay_streams: row.pay_streams,
        track_name: row.track_name,
        artist_name: row.artist_name,
        album_name: row.album_name,
        source_file_name: row.source_file_name,
        updated_at: new Date()
      }
    });
  };

  const createNoPlatform = async () => {
    await tx.analytics_report_snapshots.create({
      data: {
        id: randomUUID(),
        user_id: row.user_id,
        release_id: row.release_id,
        upc: row.upc,
        report_date: row.report_date,
        period_days: row.period_days,
        country: row.country,
        streams: row.streams,
        pay_streams: row.pay_streams,
        track_name: row.track_name,
        artist_name: row.artist_name,
        album_name: row.album_name,
        source_file_name: row.source_file_name,
        updated_at: new Date()
      }
    });
  };

  const createSnapshot = async () => {
    if (modeRef.current === "legacy_no_platform") {
      await createNoPlatform();
      return;
    }

    try {
      await createWithPlatform();
    } catch (error) {
      if (isUnknownPlatformFieldError(error)) {
        modeRef.current = "legacy_no_platform";
        await createNoPlatform();
        return;
      }
      throw error;
    }
  };

  const updateById = async (id: string) => {
    if (modeRef.current === "legacy_no_platform") {
      await tx.analytics_report_snapshots.update({
        where: { id },
        data: {
          user_id: row.user_id,
          upc: row.upc,
          period_days: row.period_days,
          streams: { increment: row.streams },
          pay_streams: { increment: row.pay_streams },
          source_file_name: row.source_file_name
        }
      });
      return;
    }

    if (modeRef.current === "legacy_country") {
      try {
        await tx.analytics_report_snapshots.update({
          where: { id },
          data: {
            user_id: row.user_id,
            upc: row.upc,
            period_days: row.period_days,
            platform: row.platform,
            streams: { increment: row.streams },
            pay_streams: { increment: row.pay_streams },
            source_file_name: row.source_file_name
          }
        });
      } catch (error) {
        if (!isUnknownPlatformFieldError(error)) throw error;
        modeRef.current = "legacy_no_platform";
        await updateById(id);
      }
      return;
    }

    try {
      await tx.analytics_report_snapshots.update({
        where: { id },
        data: {
          user_id: row.user_id,
          upc: row.upc,
          period_days: row.period_days,
          platform: row.platform,
          streams: row.streams,
          pay_streams: row.pay_streams,
          track_name: row.track_name,
          artist_name: row.artist_name,
          album_name: row.album_name,
          source_file_name: row.source_file_name
        }
      });
    } catch (error) {
      if (isUnknownPlatformFieldError(error)) {
        modeRef.current = "legacy_no_platform";
        await updateById(id);
        return;
      }
      if (isOnConflictConstraintError(error) || isUnknownPlatformUniqueKeyError(error)) {
        modeRef.current = "legacy_country";
        await updateById(id);
        return;
      }
      throw error;
    }
  };

  const existing = await findExisting();
  if (!existing) {
    await createSnapshot();
    return;
  }

  await updateById(existing.id);
}

async function groupByPlatformSafe(
  tx: Prisma.TransactionClient,
  where: { user_id?: string; release_id?: string; report_date: Date }
): Promise<Array<{ platform: string | null; _sum: { streams: number | null; pay_streams: number | null } }>> {
  try {
    const snapshotsRepo = tx.analytics_report_snapshots as unknown as {
      groupBy: (args: unknown) => Promise<unknown>;
    };
    return (await snapshotsRepo.groupBy({
      by: ["platform"],
      where,
      _sum: { streams: true, pay_streams: true },
      orderBy: {
        _sum: {
          streams: "desc"
        }
      }
    })) as Array<{ platform: string | null; _sum: { streams: number | null; pay_streams: number | null } }>;
  } catch (error) {
    if (!isUnknownPlatformFieldError(error)) throw error;
  }

  const conditions: Prisma.Sql[] = [Prisma.sql`"report_date" = ${sqlTimestamp(where.report_date)}`];
  if (where.user_id) conditions.push(Prisma.sql`"user_id" = ${where.user_id}`);
  if (where.release_id) conditions.push(Prisma.sql`"release_id" = ${where.release_id}`);

  try {
    const rows = await tx.$queryRaw<
      Array<{
        platform: string | null;
        streams: bigint | number | null;
        pay_streams: bigint | number | null;
      }>
    >(Prisma.sql`
      SELECT
        "platform",
        SUM("streams")::bigint AS "streams",
        SUM("pay_streams")::bigint AS "pay_streams"
      FROM "analytics_report_snapshots"
      WHERE ${Prisma.join(conditions, " AND ")}
      GROUP BY "platform"
      ORDER BY SUM("streams") DESC
    `);

    return rows.map((row) => ({
      platform: row.platform,
      _sum: {
        streams: toNumber(row.streams),
        pay_streams: toNumber(row.pay_streams)
      }
    }));
  } catch (error) {
    if (isRawPlatformQueryUnavailableError(error)) {
      return [];
    }
    throw error;
  }
}

async function createSummarySafe(
  tx: Prisma.TransactionClient,
  data: {
    user_id: string;
    release_id: string | null;
    report_date: Date;
    total_streams: number;
    total_pay_streams: number;
    countries_count: number;
    top_country: string | null;
    top_platform: string | null;
    platforms_count: number;
    releases_count: number;
  }
): Promise<void> {
  try {
    await tx.analytics_daily_summaries.create({
      data: {
        id: randomUUID(),
        ...data,
        updated_at: new Date()
      }
    });
  } catch (error) {
    if (!isUnknownSummaryPlatformFieldError(error)) throw error;
    await tx.analytics_daily_summaries.create({
      data: {
        id: randomUUID(),
        user_id: data.user_id,
        release_id: data.release_id,
        report_date: data.report_date,
        total_streams: data.total_streams,
        total_pay_streams: data.total_pay_streams,
        countries_count: data.countries_count,
        top_country: data.top_country,
        releases_count: data.releases_count,
        updated_at: new Date()
      }
    });
  }
}

async function upsertSummarySafe(
  tx: Prisma.TransactionClient,
  params: {
    where: {
      user_id_release_id_report_date: {
        user_id: string;
        release_id: string;
        report_date: Date;
      };
    };
    create: {
      user_id: string;
      release_id: string;
      report_date: Date;
      total_streams: number;
      total_pay_streams: number;
      countries_count: number;
      top_country: string | null;
      top_platform: string | null;
      platforms_count: number;
      releases_count: number;
    };
    update: {
      total_streams: number;
      total_pay_streams: number;
      countries_count: number;
      top_country: string | null;
      top_platform: string | null;
      platforms_count: number;
      releases_count: number;
    };
  }
): Promise<void> {
  try {
    await tx.analytics_daily_summaries.upsert({
      ...params,
      create: {
        id: randomUUID(),
        ...params.create,
        updated_at: new Date()
      },
      update: {
        ...params.update,
        updated_at: new Date()
      }
    });
  } catch (error) {
    if (!isUnknownSummaryPlatformFieldError(error)) throw error;
    await tx.analytics_daily_summaries.upsert({
      where: params.where,
      create: {
        id: randomUUID(),
        user_id: params.create.user_id,
        release_id: params.create.release_id,
        report_date: params.create.report_date,
        total_streams: params.create.total_streams,
        total_pay_streams: params.create.total_pay_streams,
        countries_count: params.create.countries_count,
        top_country: params.create.top_country,
        releases_count: params.create.releases_count,
        updated_at: new Date()
      },
      update: {
        total_streams: params.update.total_streams,
        total_pay_streams: params.update.total_pay_streams,
        countries_count: params.update.countries_count,
        top_country: params.update.top_country,
        releases_count: params.update.releases_count,
        updated_at: new Date()
      }
    });
  }
}

// Площадки и кабинеты отдают один и тот же отчёт с разными подписями колонок:
// то по-английски (track, artist), то по-русски (Трек, Исполнитель). Сводим всё к одним ключам.
const CSV_HEADER_ALIASES: Record<string, string[]> = {
  track: ["track", "track name", "track title", "title", "трек", "название трека", "название", "композиция"],
  artist: ["artist", "artists", "artist name", "артист", "артисты", "исполнитель", "исполнители"],
  album: ["album", "album name", "release", "release title", "альбом", "релиз", "название релиза"],
  country: ["country", "territory", "region", "страна", "территория", "регион"],
  upc: ["upc", "upc code", "barcode", "код upc", "upc код", "штрихкод"],
  platform: ["platform", "store", "service", "dsp", "площадка", "платформа", "сервис", "магазин"],
  report_date: ["report date", "date", "day", "дата", "дата отчета", "день"],
  isrc: ["isrc", "isrc code", "код isrc", "track isrc"],
  age: ["age", "age group", "возраст", "возрастная группа"],
  gender: ["gender", "sex", "пол"],
  device: ["device", "device type", "тип устройства", "устройство"],
  os: ["os", "operating system", "операционная система", "ос"],
  content_id: ["content id", "contentid"],
  pay_streams: [
    "pay streams",
    "paid streams",
    "monetized streams",
    "платные прослушивания",
    "платные стримы",
    "монетизируемые прослушивания",
    "оплачиваемые прослушивания",
    // Кабинет площадок считает платными прослушивания дольше 30 секунд.
    "прослушивания >30 секунд",
    "прослушивания > 30 секунд",
    "прослушивания свыше 30 секунд",
    "прослушивания больше 30 секунд",
    "streams over 30 seconds",
    "streams >30 seconds",
    "streams > 30 seconds"
  ],
  streams: [
    "streams",
    "total streams",
    "all streams",
    "plays",
    "прослушивания",
    "стримы",
    "всего прослушиваний",
    "все прослушивания",
    "прослушиваний"
  ]
};

const CSV_HEADER_LOOKUP = new Map<string, string>(
  Object.entries(CSV_HEADER_ALIASES).flatMap(([key, aliases]) => aliases.map((alias) => [alias, key] as const))
);

function normalizeHeader(value: string): string {
  const cleaned = value
    .replace(/\uFEFF/g, "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return CSV_HEADER_LOOKUP.get(cleaned) ?? normalizeAnalyticsPlatformHeader(value);
}

function normalizeText(value: string): string {
  return value.replace(/\uFEFF/g, "").trim();
}

function normalizeUpc(value: string): string {
  return normalizeAnalyticsUpc(normalizeText(value));
}

function normalizeCountry(value: string): string {
  const normalized = normalizeText(value).toUpperCase();
  return normalized || "UNKNOWN";
}

function normalizePlatform(value: string): string {
  return normalizeAnalyticsPlatform(normalizeText(value));
}

function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseCsvReportDate(value: string, fallback: Date): Date {
  const normalized = normalizeText(value);
  if (!normalized) return fallback;

  // 2026-10-25, 2026-10-25 00:00:00, 2026/10/25 или 25.10.2026
  const iso = normalized.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/u);
  const ru = normalized.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[ T].*)?$/u);
  const parts = iso ? [iso[1], iso[2], iso[3]] : ru ? [ru[3], ru[2], ru[1]] : null;
  if (!parts) return fallback;

  const parsed = new Date(`${parts[0]}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed;
}

function parseInteger(value: string): number {
  const cleaned = value.replace(/\s+/g, "").replace(",", ".").trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.round(parsed));
}

function parseCsvLine(line: string, delimiter: "," | ";" = ","): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];

    if (char === '"') {
      const next = line[i + 1];
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === delimiter && !inQuotes) {
      cells.push(current);
      current = "";
      continue;
    }

    current += char;
  }

  cells.push(current);
  return cells;
}

function countDelimiterOutsideQuotes(line: string, delimiter: "," | ";"): number {
  let count = 0;
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      const next = line[i + 1];
      if (inQuotes && next === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (char === delimiter && !inQuotes) {
      count += 1;
    }
  }

  return count;
}

function detectCsvDelimiter(headerLine: string): "," | ";" {
  const commaCount = countDelimiterOutsideQuotes(headerLine, ",");
  const semicolonCount = countDelimiterOutsideQuotes(headerLine, ";");
  return semicolonCount > commaCount ? ";" : ",";
}

export function parseReportDateFromFilename(fileName: string): Date {
  if (!/\.csv$/i.test(fileName.trim())) {
    throw new Error("Загрузите отчёт в формате CSV.");
  }
  // Дата из имени нужна только как запасная: у строк отчёта обычно есть своя report_date.
  const match = fileName.match(/(\d{4}-\d{2}-\d{2})(?!.*\d{4}-\d{2}-\d{2})/u);
  if (!match) {
    const today = new Date();
    return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  }

  const report_date = new Date(`${match[1]}T00:00:00.000Z`);
  if (Number.isNaN(report_date.getTime())) {
    throw new Error("Не удалось определить report_date из имени файла.");
  }

  return report_date;
}

function collapseNames(values: Set<string>): string | null {
  const normalized = Array.from(values).map((item) => item.trim()).filter(Boolean);
  if (normalized.length === 0) return null;
  if (normalized.length === 1) return normalized[0];
  return `${normalized[0]} (+${normalized.length - 1})`;
}

export function parseAnalyticsCsv(csvText: string, fallbackReportDate: Date): ParsedAnalyticsCsvRow[] {
  const lines = csvText
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const delimiter = detectCsvDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter).map(normalizeHeader);
  const indexMap = new Map<string, number>();
  headers.forEach((header, index) => {
    if (header && !indexMap.has(header)) indexMap.set(header, index);
  });
  const required: Array<[string, string]> = [
    ["upc", "UPC"],
    ["streams", "streams / Прослушивания"]
  ];

  for (const [name, label] of required) {
    if (!indexMap.has(name)) {
      throw new Error(`CSV не содержит обязательный столбец: ${label}`);
    }
  }

  const rows: ParsedAnalyticsCsvRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = parseCsvLine(lines[i], delimiter);

    const read = (header: string) => {
      const index = indexMap.get(header);
      if (index == null) return "";
      return normalizeText(cells[index] ?? "");
    };

    const upc = normalizeUpc(read("upc"));
    const country = normalizeCountry(read("country"));
    const platform = normalizePlatform(read("platform"));

    const extras: Partial<ParsedAnalyticsCsvRow> = {};
    if (indexMap.has("isrc")) extras.isrc = normalizeIsrc(read("isrc"));
    for (const dimension of AUDIENCE_DIMENSIONS) {
      if (indexMap.has(dimension)) extras[dimension] = normalizeAudienceValue(dimension, read(dimension));
    }

    rows.push({
      ...extras,
      track: read("track"),
      artist: read("artist"),
      album: read("album"),
      country,
      platform,
      upc,
      report_date: parseCsvReportDate(read("report_date"), fallbackReportDate),
      pay_streams: parseInteger(read("pay_streams")),
      streams: parseInteger(read("streams"))
    });
  }

  // Платных прослушиваний (дольше 30 секунд) не может быть больше, чем всех.
  // В некоторых выгрузках колонки pay_streams и streams перепутаны — меняем их местами.
  const totalStreams = rows.reduce((sum, row) => sum + row.streams, 0);
  const totalPayStreams = rows.reduce((sum, row) => sum + row.pay_streams, 0);
  if (totalPayStreams > totalStreams) {
    for (const row of rows) {
      [row.streams, row.pay_streams] = [row.pay_streams, row.streams];
    }
  }

  return rows;
}

/** Which known columns the export has (after header aliases), to decide what the import replaces. */
export function readAnalyticsCsvColumns(csvText: string): Set<string> {
  const firstLine = csvText.replace(/^\uFEFF/, "").split(/\r?\n/).find((line) => line.trim()) ?? "";
  if (!firstLine) return new Set();
  return new Set(parseCsvLine(firstLine.trim(), detectCsvDelimiter(firstLine)).map(normalizeHeader).filter(Boolean));
}

/**
 * What one export replaces for its report days. A file with country or platform is the full report
 * (as before). A file of only ISRC / audience columns (a second export with other columns ticked)
 * replaces just those breakdowns and leaves the main numbers alone.
 */
export function describeAnalyticsCsvScope(columns: Set<string>) {
  const audience = AUDIENCE_DIMENSIONS.filter((dimension) => columns.has(dimension));
  const tracks = columns.has("isrc");
  const base = columns.has("country") || columns.has("platform") || (!tracks && audience.length === 0);
  return { base, tracks, audience };
}

type TrackSnapshotRow = {
  user_id: string;
  release_id: string;
  track_id: string | null;
  isrc: string;
  track_name: string | null;
  report_date: Date;
  period_days: number;
  platform: string;
  streams: number;
  pay_streams: number;
};

type AudienceSnapshotRow = {
  user_id: string;
  release_id: string;
  report_date: Date;
  period_days: number;
  dimension: AudienceDimension;
  value: string;
  streams: number;
  pay_streams: number;
};

const trackTitleKey = (value: string | null | undefined) =>
  String(value ?? "").normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{N}]+/gu, "");

/** Sums the export rows per track and per listener group of each matched release. */
export function buildExtendedAnalyticsRows(params: {
  rows: ParsedAnalyticsCsvRow[];
  releaseFor: (upc: string) => { id: string; userId: string } | undefined;
  tracksByRelease: Map<string, Array<{ id: string; title: string; isrc: string | null }>>;
  periodDays: number;
  scope: { tracks: boolean; audience: AudienceDimension[]; detail?: boolean };
}): { tracks: TrackSnapshotRow[]; audience: AudienceSnapshotRow[]; detail: AnalyticsDetailRow[] } {
  const tracks = new Map<string, TrackSnapshotRow>();
  const audience = new Map<string, AudienceSnapshotRow>();
  const detail = new Map<string, AnalyticsDetailRow>();
  for (const row of params.rows) {
    if (!row.upc) continue;
    const release = params.releaseFor(normalizeUpc(row.upc));
    if (!release) continue;
    const date = row.report_date.toISOString();
    let trackCode = "";
    let trackName: string | null = row.track || null;

    if (params.scope.tracks) {
      const isrc = readValidIsrc(row.isrc) ?? "";
      if (isrc || row.track) {
        const releaseTracks = params.tracksByRelease.get(release.id) ?? [];
        const track =
          (isrc ? releaseTracks.find((item) => readValidIsrc(item.isrc) === isrc) : undefined) ??
          (row.track ? releaseTracks.filter((item) => trackTitleKey(item.title) === trackTitleKey(row.track)) : []).find(
            (item, _index, list) => list.length === 1
          ) ??
          (releaseTracks.length === 1 ? releaseTracks[0] : undefined);
        // Rows without a code are kept under the title, so the track table still adds up.
        const code = isrc || readValidIsrc(track?.isrc) || `#${trackTitleKey(row.track).slice(0, 14)}`;
        trackCode = code.slice(0, 16);
        trackName = row.track || track?.title || null;
        const key = [release.id, date, code, row.platform].join("|");
        const current = tracks.get(key);
        if (current) {
          current.streams += row.streams;
          current.pay_streams += row.pay_streams;
        } else {
          tracks.set(key, {
            user_id: release.userId,
            release_id: release.id,
            track_id: track?.id ?? null,
            isrc: code.slice(0, 16),
            track_name: row.track || track?.title || null,
            report_date: row.report_date,
            period_days: params.periodDays,
            platform: row.platform,
            streams: row.streams,
            pay_streams: row.pay_streams
          });
        }
      }
    }

    if (params.scope.detail) {
      const [age, gender, device, os] = [row.age, row.gender, row.device, row.os].map((value) => value || "unknown");
      const key = [release.id, date, trackCode, row.country, row.platform, device, os, age, gender].join("|");
      const current = detail.get(key);
      if (current) {
        current.streams += row.streams;
        current.pay_streams += row.pay_streams;
      } else {
        detail.set(key, {
          user_id: release.userId,
          release_id: release.id,
          upc: normalizeUpc(row.upc),
          isrc: trackCode,
          track_name: trackName,
          report_date: row.report_date,
          period_days: params.periodDays,
          country: row.country,
          platform: row.platform,
          device,
          os,
          age,
          gender,
          streams: row.streams,
          pay_streams: row.pay_streams
        });
      }
    }

    for (const dimension of params.scope.audience) {
      const value = row[dimension] || "unknown";
      const key = [release.id, date, dimension, value].join("|");
      const current = audience.get(key);
      if (current) {
        current.streams += row.streams;
        current.pay_streams += row.pay_streams;
      } else {
        audience.set(key, {
          user_id: release.userId,
          release_id: release.id,
          report_date: row.report_date,
          period_days: params.periodDays,
          dimension,
          value,
          streams: row.streams,
          pay_streams: row.pay_streams
        });
      }
    }
  }
  return { tracks: Array.from(tracks.values()), audience: Array.from(audience.values()), detail: Array.from(detail.values()) };
}

/** True when the new tables are not on this database yet (migration not applied). */
function isMissingExtendedTableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /analytics_(track|audience)_snapshots/u.test(message) && /does not exist|not exist|P2021/u.test(message);
}

function groupAnalyticsRows(rows: ParsedAnalyticsCsvRow[]): GroupedAnalyticsRow[] {
  const grouped = new Map<string, GroupedAnalyticsRow>();

  for (const row of rows) {
    const key = `${row.report_date.toISOString()}::${row.upc}::${row.country}::${row.platform}`;
    const current = grouped.get(key);
    if (!current) {
      grouped.set(key, {
        report_date: row.report_date,
        upc: row.upc,
        country: row.country,
        platform: row.platform,
        streams: row.streams,
        pay_streams: row.pay_streams,
        trackNames: new Set(row.track ? [row.track] : []),
        artistNames: new Set(row.artist ? [row.artist] : []),
        albumNames: new Set(row.album ? [row.album] : [])
      });
      continue;
    }

    current.streams += row.streams;
    current.pay_streams += row.pay_streams;
    if (row.track) current.trackNames.add(row.track);
    if (row.artist) current.artistNames.add(row.artist);
    if (row.album) current.albumNames.add(row.album);
  }

  return Array.from(grouped.values());
}

function findTopPlatform(rows: GroupedAnalyticsRow[]): string | null {
  const map = new Map<string, number>();
  for (const row of rows) {
    const current = map.get(row.platform) ?? 0;
    map.set(row.platform, current + row.streams);
  }

  let top: string | null = null;
  let max = -1;
  for (const [platform, streams] of map.entries()) {
    if (streams > max) {
      top = platform;
      max = streams;
    }
  }
  return top;
}

function toRoundedPercent(value: number): Prisma.Decimal {
  const rounded = Number(value.toFixed(3));
  return new Prisma.Decimal(rounded);
}

const MAX_READABLE_CHANGE_PERCENT = 150;
const ANALYTICS_IMPORT_TRANSACTION_TIMEOUT_MS = 180_000;
const ANALYTICS_IMPORT_LOCK_KEY = 73_110_027;
const ANALYTICS_RECOMPUTE_TRANSACTION_TIMEOUT_MS = 300_000;

function clampReadableChangePercent(value: number): number {
  return Math.max(-MAX_READABLE_CHANGE_PERCENT, Math.min(MAX_READABLE_CHANGE_PERCENT, value));
}

function calculateChangePercent(current: number, previous: number): Prisma.Decimal | null {
  if (previous === 0) {
    if (current > 0) return null;
    return toRoundedPercent(0);
  }
  const percent = ((current - previous) / previous) * 100;
  return toRoundedPercent(clampReadableChangePercent(percent));
}

async function recomputeSummariesForReportDateTx(params: {
  tx: Prisma.TransactionClient;
  report_date: Date;
  touchedUserIds: string[];
  touchedReleaseIds: string[];
}) {
  const { tx, report_date, touchedUserIds, touchedReleaseIds } = params;
  const platformSummaryRepo = getAnalyticsPlatformSummaryRepo(tx);
  const previousReport = await tx.analytics_report_snapshots.groupBy({
    by: ["report_date"],
    where: {
      report_date: {
        lt: report_date
      }
    },
    orderBy: {
      report_date: "desc"
    },
    take: 1
  });
  const previousReportDate = previousReport[0]?.report_date ?? null;

  for (const user_id of touchedUserIds) {
    const userAggregate = await tx.analytics_report_snapshots.aggregate({
      where: { user_id, report_date },
      _sum: {
        streams: true,
        pay_streams: true
      }
    });

    const countryGroups = await tx.analytics_report_snapshots.groupBy({
      by: ["country"],
      where: { user_id, report_date },
      _sum: { streams: true },
      orderBy: {
        _sum: {
          streams: "desc"
        }
      }
    });

    const releaseGroups = await tx.analytics_report_snapshots.groupBy({
      by: ["release_id"],
      where: { user_id, report_date }
    });

    const platformGroups = await groupByPlatformSafe(tx, { user_id, report_date });

    await tx.analytics_daily_summaries.deleteMany({
      where: {
        user_id,
        report_date,
        release_id: null
      }
    });

    await createSummarySafe(tx, {
      user_id,
      release_id: null,
      report_date,
      total_streams: userAggregate._sum.streams ?? 0,
      total_pay_streams: userAggregate._sum.pay_streams ?? 0,
      countries_count: countryGroups.length,
      top_country: countryGroups[0]?.country ?? null,
      top_platform: platformGroups[0]?.platform ?? null,
      platforms_count: platformGroups.length,
      releases_count: releaseGroups.length
    });

    if (platformSummaryRepo) {
      await platformSummaryRepo.deleteMany({
        where: {
          user_id,
          report_date,
          release_id: null
        }
      });
    }

    const totalStreamsUser = userAggregate._sum.streams ?? 0;

    let previousUserPlatforms = new Map<string, number>();
    if (previousReportDate && platformSummaryRepo) {
      const previousRows = await platformSummaryRepo.findMany({
        where: {
          user_id,
          release_id: null,
          report_date: previousReportDate
        },
        select: {
          platform: true,
          streams: true
        }
      });
      previousUserPlatforms = new Map(previousRows.map((item) => [item.platform, item.streams]));
    }

    if (platformGroups.length > 0 && platformSummaryRepo) {
      await platformSummaryRepo.createMany({
        data: platformGroups.map((item) => {
          const streams = item._sum.streams ?? 0;
          const pay_streams = item._sum.pay_streams ?? 0;
          const previousStreams = previousUserPlatforms.get(item.platform ?? "Unknown") ?? 0;
          return {
            id: randomUUID(),
            user_id,
            release_id: null,
            report_date,
            platform: item.platform ?? "Unknown",
            streams,
            pay_streams,
            share_percent: toRoundedPercent(
              totalStreamsUser > 0 ? (streams / totalStreamsUser) * 100 : 0
            ),
            change_percent: calculateChangePercent(streams, previousStreams),
            updated_at: new Date()
          };
        })
      });
    }
  }

  for (const release_id of touchedReleaseIds) {
    const release = await tx.release.findUnique({
      where: { id: release_id },
      select: {
        id: true,
        userId: true
      }
    });

    if (!release) continue;

    const releaseAggregate = await tx.analytics_report_snapshots.aggregate({
      where: { release_id, report_date },
      _sum: {
        streams: true,
        pay_streams: true
      }
    });

    const countryGroups = await tx.analytics_report_snapshots.groupBy({
      by: ["country"],
      where: { release_id, report_date },
      _sum: { streams: true },
      orderBy: {
        _sum: {
          streams: "desc"
        }
      }
    });

    const platformGroups = await groupByPlatformSafe(tx, { release_id, report_date });

    await upsertSummarySafe(tx, {
      where: {
        user_id_release_id_report_date: {
          user_id: release.userId,
          release_id,
          report_date
        }
      },
      create: {
        user_id: release.userId,
        release_id,
        report_date,
        total_streams: releaseAggregate._sum.streams ?? 0,
        total_pay_streams: releaseAggregate._sum.pay_streams ?? 0,
        countries_count: countryGroups.length,
        top_country: countryGroups[0]?.country ?? null,
        top_platform: platformGroups[0]?.platform ?? null,
        platforms_count: platformGroups.length,
        releases_count: 1
      },
      update: {
        total_streams: releaseAggregate._sum.streams ?? 0,
        total_pay_streams: releaseAggregate._sum.pay_streams ?? 0,
        countries_count: countryGroups.length,
        top_country: countryGroups[0]?.country ?? null,
        top_platform: platformGroups[0]?.platform ?? null,
        platforms_count: platformGroups.length,
        releases_count: 1
      }
    });

    if (platformSummaryRepo) {
      await platformSummaryRepo.deleteMany({
        where: {
          user_id: release.userId,
          release_id,
          report_date
        }
      });
    }

    const totalStreamsRelease = releaseAggregate._sum.streams ?? 0;

    let previousReleasePlatforms = new Map<string, number>();
    if (previousReportDate && platformSummaryRepo) {
      const previousRows = await platformSummaryRepo.findMany({
        where: {
          user_id: release.userId,
          release_id,
          report_date: previousReportDate
        },
        select: {
          platform: true,
          streams: true
        }
      });
      previousReleasePlatforms = new Map(previousRows.map((item) => [item.platform, item.streams]));
    }

    if (platformGroups.length > 0 && platformSummaryRepo) {
      await platformSummaryRepo.createMany({
        data: platformGroups.map((item) => {
          const streams = item._sum.streams ?? 0;
          const pay_streams = item._sum.pay_streams ?? 0;
          const previousStreams = previousReleasePlatforms.get(item.platform ?? "Unknown") ?? 0;
          return {
            id: randomUUID(),
            user_id: release.userId,
            release_id,
            report_date,
            platform: item.platform ?? "Unknown",
            streams,
            pay_streams,
            share_percent: toRoundedPercent(
              totalStreamsRelease > 0 ? (streams / totalStreamsRelease) * 100 : 0
            ),
            change_percent: calculateChangePercent(streams, previousStreams),
            updated_at: new Date()
          };
        })
      });
    }
  }
}

export async function recomputeSummariesForReportDate(params: {
  prisma: PrismaClient;
  report_date: Date;
  touchedUserIds?: string[];
  touchedReleaseIds?: string[];
}): Promise<{ users: number; releases: number }> {
  assertAnalyticsStorageRepos(params.prisma);

  const touchedUserIds =
    params.touchedUserIds && params.touchedUserIds.length > 0
      ? Array.from(new Set(params.touchedUserIds))
      : Array.from(
          new Set(
            (
              await params.prisma.analytics_report_snapshots.findMany({
                where: { report_date: params.report_date },
                select: { user_id: true }
              })
            ).map((item) => item.user_id)
          )
        );

  const touchedReleaseIds =
    params.touchedReleaseIds && params.touchedReleaseIds.length > 0
      ? Array.from(new Set(params.touchedReleaseIds))
      : Array.from(
          new Set(
            (
              await params.prisma.analytics_report_snapshots.findMany({
                where: { report_date: params.report_date },
                select: { release_id: true }
              })
            ).map((item) => item.release_id)
          )
        );

  await params.prisma.$transaction(
    async (tx) => {
      await recomputeSummariesForReportDateTx({
        tx,
        report_date: params.report_date,
        touchedUserIds,
        touchedReleaseIds
      });
    },
    {
      maxWait: 10_000,
      timeout: ANALYTICS_RECOMPUTE_TRANSACTION_TIMEOUT_MS
    }
  );

  return {
    users: touchedUserIds.length,
    releases: touchedReleaseIds.length
  };
}

// Построчный пересчёт делает ~7 запросов на каждого пользователя и релиз за каждую дату:
// на полугодовой выгрузке (183 даты) это сотни тысяч запросов и больше часа в статусе processing.
// Здесь итоги за дату строятся целиком из snapshots несколькими INSERT ... SELECT.
// Даты идут по возрастанию, чтобы change_percent брал уже пересчитанный предыдущий отчёт.
async function recomputeSummariesForReportDateBulk(params: {
  prisma: PrismaClient;
  report_date: Date;
}): Promise<void> {
  const reportDate = params.report_date;
  await params.prisma.$transaction(
    async (tx) => {
      await tx.$queryRawUnsafe(
        `SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(${ANALYTICS_IMPORT_LOCK_KEY})) AS lock`
      );
      const previous = await tx.$queryRaw<Array<{ report_date: Date | null }>>(Prisma.sql`
        SELECT MAX("report_date") AS "report_date"
        FROM "analytics_report_snapshots"
        WHERE "report_date" < ${sqlTimestamp(reportDate)}
      `);
      const previousReportDate = previous[0]?.report_date ?? null;

      await tx.$executeRaw(Prisma.sql`DELETE FROM "analytics_daily_summaries" WHERE "report_date" = ${sqlTimestamp(reportDate)}`);
      await tx.$executeRaw(Prisma.sql`DELETE FROM "analytics_platform_summaries" WHERE "report_date" = ${sqlTimestamp(reportDate)}`);

      // Итоги пользователя (release_id IS NULL) и релиза за дату.
      for (const scope of ["user", "release"] as const) {
        const groupKey = scope === "user" ? Prisma.sql`"user_id"` : Prisma.sql`"user_id", "release_id"`;
        const releasesCount =
          scope === "user" ? Prisma.sql`COUNT(DISTINCT "release_id")::int` : Prisma.sql`1`;
        const summaryRelease = scope === "user" ? Prisma.sql`NULL::uuid` : Prisma.sql`totals."release_id"`;
        const platformRelease = scope === "user" ? Prisma.sql`NULL::uuid` : Prisma.sql`by_platform."release_id"`;
        const previousScope =
          scope === "user"
            ? Prisma.sql`"release_id" IS NULL`
            : Prisma.sql`"release_id" IS NOT NULL`;
        const previousJoin =
          scope === "user"
            ? Prisma.sql`previous."user_id" = by_platform."user_id"`
            : Prisma.sql`previous."user_id" = by_platform."user_id" AND previous."release_id" = by_platform."release_id"`;

        await tx.$executeRaw(Prisma.sql`
          WITH base AS (
            SELECT "user_id", "release_id", "country", "platform", "streams", "pay_streams"
            FROM "analytics_report_snapshots"
            WHERE "report_date" = ${sqlTimestamp(reportDate)}
          ),
          totals AS (
            SELECT ${groupKey}, SUM("streams")::int AS "streams", SUM("pay_streams")::int AS "pay_streams",
                   COUNT(DISTINCT "country")::int AS "countries_count", ${releasesCount} AS "releases_count"
            FROM base GROUP BY ${groupKey}
          ),
          by_country AS (
            SELECT DISTINCT ON (${groupKey}) ${groupKey}, "country"
            FROM (SELECT ${groupKey}, "country", SUM("streams") AS "streams" FROM base GROUP BY ${groupKey}, "country") grouped
            ORDER BY ${groupKey}, "streams" DESC
          ),
          by_platform AS (
            SELECT ${groupKey}, "platform", SUM("streams") AS "streams" FROM base GROUP BY ${groupKey}, "platform"
          ),
          top_platform AS (
            SELECT DISTINCT ON (${groupKey}) ${groupKey}, "platform" FROM by_platform ORDER BY ${groupKey}, "streams" DESC
          ),
          platform_counts AS (
            SELECT ${groupKey}, COUNT(*)::int AS "platforms_count" FROM by_platform GROUP BY ${groupKey}
          )
          INSERT INTO "analytics_daily_summaries" (
            "id", "user_id", "release_id", "report_date", "total_streams", "total_pay_streams",
            "countries_count", "top_country", "releases_count", "top_platform", "platforms_count", "updated_at"
          )
          SELECT gen_random_uuid()::text, totals."user_id", ${summaryRelease}, ${sqlTimestamp(reportDate)}, totals."streams",
                 totals."pay_streams", totals."countries_count", by_country."country", totals."releases_count",
                 top_platform."platform", platform_counts."platforms_count", NOW()
          FROM totals
          JOIN by_country USING (${groupKey})
          JOIN top_platform USING (${groupKey})
          JOIN platform_counts USING (${groupKey})
        `);

        await tx.$executeRaw(Prisma.sql`
          WITH base AS (
            SELECT "user_id", "release_id", COALESCE("platform", 'Unknown') AS "platform", "streams", "pay_streams"
            FROM "analytics_report_snapshots"
            WHERE "report_date" = ${sqlTimestamp(reportDate)}
          ),
          totals AS (
            SELECT ${groupKey}, SUM("streams") AS "streams" FROM base GROUP BY ${groupKey}
          ),
          by_platform AS (
            SELECT ${groupKey}, "platform", SUM("streams") AS "streams", SUM("pay_streams") AS "pay_streams"
            FROM base GROUP BY ${groupKey}, "platform"
          ),
          previous AS (
            SELECT "user_id", "release_id", "platform", "streams"
            FROM "analytics_platform_summaries"
            WHERE "report_date" = ${previousReportDate ? sqlTimestamp(previousReportDate) : Prisma.sql`NULL::timestamp`} AND ${previousScope}
          )
          INSERT INTO "analytics_platform_summaries" (
            "id", "user_id", "release_id", "report_date", "platform", "streams", "pay_streams",
            "share_percent", "change_percent", "updated_at"
          )
          SELECT gen_random_uuid()::text, by_platform."user_id", ${platformRelease}, ${sqlTimestamp(reportDate)},
                 by_platform."platform", by_platform."streams"::int, by_platform."pay_streams"::int,
                 ROUND(CASE WHEN totals."streams" > 0 THEN by_platform."streams" * 100.0 / totals."streams" ELSE 0 END, 3),
                 CASE
                   WHEN COALESCE(previous."streams", 0) = 0 THEN CASE WHEN by_platform."streams" > 0 THEN NULL ELSE 0 END
                   ELSE ROUND(GREATEST(-${Prisma.raw(String(MAX_READABLE_CHANGE_PERCENT))}, LEAST(${Prisma.raw(String(MAX_READABLE_CHANGE_PERCENT))},
                     (by_platform."streams" - previous."streams") * 100.0 / previous."streams")), 3)
                 END,
                 NOW()
          FROM by_platform
          JOIN totals USING (${groupKey})
          LEFT JOIN previous ON ${previousJoin} AND previous."platform" = by_platform."platform"
        `);
      }
    },
    {
      maxWait: 60_000,
      timeout: ANALYTICS_RECOMPUTE_TRANSACTION_TIMEOUT_MS
    }
  );
}

export async function recomputeSummariesForReportDates(params: {
  prisma: PrismaClient;
  report_dates: Date[];
  fallbackTouched?: Map<string, { userIds: Set<string>; releaseIds: Set<string> }>;
  onDateDone?: (done: number, total: number) => void;
}): Promise<void> {
  const ordered = Array.from(new Set(params.report_dates.map((date) => date.getTime())))
    .sort((left, right) => left - right)
    .map((time) => new Date(time));

  for (const report_date of ordered) {
    try {
      await recomputeSummariesForReportDateBulk({ prisma: params.prisma, report_date });
    } catch (error) {
      // Старые схемы без platform-колонок и без analytics_platform_summaries — старый построчный путь.
      if (!isUnknownPlatformFieldError(error) && !isRawPlatformQueryUnavailableError(error)) throw error;
      const touched = params.fallbackTouched?.get(report_date.toISOString());
      await recomputeSummariesForReportDate({
        prisma: params.prisma,
        report_date,
        touchedUserIds: touched ? Array.from(touched.userIds) : undefined,
        touchedReleaseIds: touched ? Array.from(touched.releaseIds) : undefined
      });
    }
    params.onDateDone?.(ordered.indexOf(report_date) + 1, ordered.length);
  }
}

export type AnalyticsImportProgressReporter = (percent: number, stage: string) => void;

export async function importAnalyticsCsvReport(params: {
  prisma: PrismaClient;
  source_file_name: string;
  csvText: string;
  period_days?: number;
  import_job_id?: string;
  onProgress?: AnalyticsImportProgressReporter;
}): Promise<AnalyticsImportResult> {
  assertAnalyticsStorageRepos(params.prisma);
  const reportProgress: AnalyticsImportProgressReporter = params.onProgress ?? (() => undefined);

  const isDev = process.env.NODE_ENV !== "production";
  const devLog = (...args: unknown[]) => {
    if (!isDev) return;
    // eslint-disable-next-line no-console
    console.log("[analytics-import]", ...args);
  };

  reportProgress(2, "Читаем файл");
  const fallbackReportDate = parseReportDateFromFilename(params.source_file_name);
  const periodDays = normalizeAnalyticsPeriodDays(params.period_days);
  const parsedRows = parseAnalyticsCsv(params.csvText, fallbackReportDate).map((row) => ({
    ...row,
    report_date: applyAnalyticsPeriodVariant(row.report_date, periodDays)
  }));
  const csvColumns = readAnalyticsCsvColumns(params.csvText);
  const scope = describeAnalyticsCsvScope(csvColumns);
  // Whole rows are kept only when the file has every column of the table.
  const hasDetail =
    scope.tracks && scope.audience.length === AUDIENCE_DIMENSIONS.length && csvColumns.has("country") && csvColumns.has("platform");
  const groupedRows = groupAnalyticsRows(parsedRows);
  const reportTimestamps = Array.from(new Set(groupedRows.map((row) => row.report_date.toISOString())));
  const reportDates = reportTimestamps.map((value) => new Date(value));
  reportProgress(6, `Ищем релизы по UPC · ${parsedRows.length.toLocaleString("ru-RU")} строк`);

  const uniqueUpcs = Array.from(
    new Set(
      groupedRows
        .map((row) => normalizeUpc(row.upc))
        .filter(Boolean)
    )
  );

  const releases = uniqueUpcs.length
    ? await params.prisma.release.findMany({
        where: {
          upc: {
            in: uniqueUpcs
          }
        },
        select: {
          id: true,
          userId: true,
          upc: true,
          roles: true
        },
        orderBy: {
          date: "desc"
        }
      })
    : [];

  const releasesByNormalizedUpc = new Map<string, { id: string; userId: string; upc: string | null; roles?: unknown }>();
  // The newest live release of a UPC; a hidden or merged copy only when it is the only one.
  const keepRelease = (release: { id: string; userId: string; upc: string | null; roles?: unknown }) => {
    const normalized = normalizeUpc(release.upc ?? "");
    if (!normalized) return;
    const current = releasesByNormalizedUpc.get(normalized);
    if (!current || (isReleaseCopyClosed(current.roles) && !isReleaseCopyClosed(release.roles))) {
      releasesByNormalizedUpc.set(normalized, release);
    }
  };
  for (const release of releases) keepRelease(release);

  const missingExactUpcs = uniqueUpcs.filter((upc) => !releasesByNormalizedUpc.has(upc));
  if (missingExactUpcs.length > 0) {
    // Fallback path for historical UPCs that may contain hidden characters/spaces in DB.
    const fallbackReleases = await params.prisma.release.findMany({
      where: { upc: { not: null } },
      select: {
        id: true,
        userId: true,
        upc: true,
        roles: true
      },
      orderBy: {
        date: "desc"
      }
    });

    for (const release of fallbackReleases) {
      if (!missingExactUpcs.includes(normalizeUpc(release.upc ?? ""))) continue;
      keepRelease(release);
    }
  }

  const touchedUserIds = new Set<string>();
  const touchedReleaseIds = new Set<string>();
  const touchedByDate = new Map<string, { userIds: Set<string>; releaseIds: Set<string> }>();
  const platformsSet = new Set<string>();
  let matched_rows = 0;
  let unmatched_rows = 0;
  let insertedSnapshotsCount = 0;
  let rows_with_unknown_platform = 0;
  const snapshotUniqueModeRef: { current: SnapshotUniqueMode } = {
    current: "platform"
  };

  reportProgress(12, "Записываем строки отчёта");
  if (scope.base) await params.prisma.$transaction(
    async (tx) => {
      // Импорты по одним и тем же датам удаляют и пишут одни и те же строки:
      // выполняем их строго по очереди, иначе второй падает на уникальном индексе.
      if (typeof (tx as { $queryRawUnsafe?: unknown }).$queryRawUnsafe === "function") {
        await tx.$queryRawUnsafe(`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(${ANALYTICS_IMPORT_LOCK_KEY})) AS lock`);
      }
      const platformSummaryRepo = getAnalyticsPlatformSummaryRepo(tx);
      if (reportDates.length > 0) {
        await tx.analytics_report_snapshots.deleteMany({
          where: {
            report_date: {
              in: reportDates
            }
          }
        });
        if (platformSummaryRepo) {
          await platformSummaryRepo.deleteMany({
            where: {
              report_date: {
                in: reportDates
              }
            }
          });
        }
        await tx.unmatched_analytics_imports.deleteMany({
          where: {
            report_date: {
              in: reportDates
            }
          }
        });
        await tx.analytics_daily_summaries.deleteMany({
          where: {
            report_date: {
              in: reportDates
            }
          }
        });
      }

      const unmatchedPayload: Prisma.unmatched_analytics_importsCreateManyInput[] = [];
      const pendingSnapshots = new Map<string, AnalyticsSnapshotRow>();

      for (const row of groupedRows) {
        if (!row.upc) {
          unmatched_rows += 1;
          unmatchedPayload.push({
            id: randomUUID(),
            upc: "",
            track_name: collapseNames(row.trackNames),
            artist_name: collapseNames(row.artistNames),
            album_name: collapseNames(row.albumNames),
            country: row.country,
            streams: row.streams,
            pay_streams: row.pay_streams,
            source_file_name: params.source_file_name,
            report_date: row.report_date,
            reason: "missing_upc",
            import_job_id: params.import_job_id ?? null
          });
          continue;
        }

        const csvUpc = normalizeUpc(row.upc);
        const release = releasesByNormalizedUpc.get(csvUpc);
        devLog("match-attempt", {
          csvUpc,
          foundReleaseId: release?.id ?? null,
          releaseUserId: release?.userId ?? null
        });
        if (!release) {
          unmatched_rows += 1;
          unmatchedPayload.push({
            id: randomUUID(),
            upc: csvUpc,
            track_name: collapseNames(row.trackNames),
            artist_name: collapseNames(row.artistNames),
            album_name: collapseNames(row.albumNames),
            country: row.country,
            streams: row.streams,
            pay_streams: row.pay_streams,
            source_file_name: params.source_file_name,
            report_date: row.report_date,
            reason: "release_not_found_by_upc",
            import_job_id: params.import_job_id ?? null
          });
          continue;
        }

        matched_rows += 1;
        touchedUserIds.add(release.userId);
        touchedReleaseIds.add(release.id);
        const reportTimestamp = row.report_date.toISOString();
        const touchedForDate = touchedByDate.get(reportTimestamp) ?? {
          userIds: new Set<string>(),
          releaseIds: new Set<string>()
        };
        touchedForDate.userIds.add(release.userId);
        touchedForDate.releaseIds.add(release.id);
        touchedByDate.set(reportTimestamp, touchedForDate);
        platformsSet.add(row.platform);
        if (row.platform === "Unknown") {
          rows_with_unknown_platform += 1;
        }

        const snapshotKey = [release.id, reportTimestamp, row.country, row.platform].join("|");
        const pending = pendingSnapshots.get(snapshotKey);
        if (pending) {
          // Два UPC одного релиза в одной ячейке — суммируем, как раньше делал upsert.
          pending.streams += row.streams;
          pending.pay_streams += row.pay_streams;
        } else {
          pendingSnapshots.set(snapshotKey, {
            release_id: release.id,
            user_id: release.userId,
            upc: csvUpc,
            report_date: row.report_date,
            period_days: periodDays,
            country: row.country,
            platform: row.platform,
            streams: row.streams,
            pay_streams: row.pay_streams,
            track_name: collapseNames(row.trackNames),
            artist_name: collapseNames(row.artistNames),
            album_name: collapseNames(row.albumNames),
            source_file_name: params.source_file_name
          });
        }
      }

      insertedSnapshotsCount = await insertAnalyticsSnapshots({
        tx,
        modeRef: snapshotUniqueModeRef,
        rows: Array.from(pendingSnapshots.values())
      });

      for (let index = 0; index < unmatchedPayload.length; index += SNAPSHOT_INSERT_CHUNK_SIZE) {
        await tx.unmatched_analytics_imports.createMany({
          data: unmatchedPayload.slice(index, index + SNAPSHOT_INSERT_CHUNK_SIZE)
        });
      }
    },
    {
      maxWait: 10_000,
      timeout: ANALYTICS_IMPORT_TRANSACTION_TIMEOUT_MS
    }
  );

  // Треки (ISRC) и аудитория (возраст, пол, устройство, ОС) — отдельные таблицы, отдельная транзакция:
  // если таблиц ещё нет на базе, основной отчёт всё равно загружается.
  let trackRowsWritten = 0;
  const audienceRowsWritten: Record<string, number> = {};
  let extendedWarning: string | null = null;
  if (scope.tracks || scope.audience.length > 0) {
    reportProgress(26, "Записываем треки и аудиторию");
    const releaseFor = (upc: string) => releasesByNormalizedUpc.get(upc);
    const matchedReleaseIds = Array.from(
      new Set(parsedRows.map((row) => releaseFor(normalizeUpc(row.upc))?.id).filter((id): id is string => Boolean(id)))
    );
    const tracks = scope.tracks && matchedReleaseIds.length > 0
      ? await params.prisma.track.findMany({
          where: { releaseId: { in: matchedReleaseIds } },
          select: { id: true, title: true, isrc: true, releaseId: true }
        })
      : [];
    const tracksByRelease = new Map<string, Array<{ id: string; title: string; isrc: string | null }>>();
    for (const track of tracks) {
      const list = tracksByRelease.get(track.releaseId) ?? [];
      list.push(track);
      tracksByRelease.set(track.releaseId, list);
    }
    const extended = buildExtendedAnalyticsRows({
      rows: parsedRows,
      releaseFor,
      tracksByRelease,
      periodDays,
      scope: { ...scope, detail: hasDetail }
    });
    try {
      await params.prisma.$transaction(
        async (tx) => {
          if (scope.tracks && reportDates.length > 0) {
            await tx.analytics_track_snapshots.deleteMany({ where: { report_date: { in: reportDates } } });
            for (let index = 0; index < extended.tracks.length; index += SNAPSHOT_INSERT_CHUNK_SIZE) {
              await tx.analytics_track_snapshots.createMany({
                data: extended.tracks.slice(index, index + SNAPSHOT_INSERT_CHUNK_SIZE)
              });
            }
            trackRowsWritten = extended.tracks.length;
          }
          if (scope.audience.length > 0 && reportDates.length > 0) {
            await tx.analytics_audience_snapshots.deleteMany({
              where: { report_date: { in: reportDates }, dimension: { in: scope.audience } }
            });
            for (let index = 0; index < extended.audience.length; index += SNAPSHOT_INSERT_CHUNK_SIZE) {
              await tx.analytics_audience_snapshots.createMany({
                data: extended.audience.slice(index, index + SNAPSHOT_INSERT_CHUNK_SIZE)
              });
            }
            for (const row of extended.audience) {
              audienceRowsWritten[row.dimension] = (audienceRowsWritten[row.dimension] ?? 0) + 1;
            }
          }
        },
        { maxWait: 10_000, timeout: ANALYTICS_IMPORT_TRANSACTION_TIMEOUT_MS }
      );
    } catch (error) {
      if (!isMissingExtendedTableError(error)) throw error;
      trackRowsWritten = 0;
      extendedWarning = "Таблицы треков и аудитории ещё не созданы на базе: загружены только основные цифры.";
    }
    try {
      await replaceAnalyticsDetail(params.prisma, {
        rows: extended.detail,
        reportDates,
        periodDays,
        timeoutMs: ANALYTICS_IMPORT_TRANSACTION_TIMEOUT_MS
      });
    } catch (error) {
      // The report itself is already saved; only the columns side by side are missing.
      console.error("[analytics-import] details not saved", error);
      extendedWarning ??= "Подробные строки не сохранились: колонки аудитории в таблице не покажутся вместе. Загрузите файл ещё раз.";
    }
    if (!scope.base) {
      // Only the breakdowns were in this file: count matched rows for the import summary.
      for (const row of groupedRows) {
        const release = releaseFor(normalizeUpc(row.upc));
        if (release) {
          matched_rows += 1;
          touchedUserIds.add(release.userId);
          touchedReleaseIds.add(release.id);
          platformsSet.add(row.platform);
        } else {
          unmatched_rows += 1;
        }
      }
    }
  }

  if (!scope.tracks && scope.audience.length === 0) {
    // A plain report has no whole rows: the previous ones for these days would no longer match its numbers.
    await clearAnalyticsDetail(params.prisma, reportDates).catch(() => undefined);
  }

  if (scope.base && touchedByDate.size > 0) {
    // Запись строк — быстрая часть; основное время уходит на итоги по датам.
    reportProgress(30, `Пересчитываем итоги · 0 из ${touchedByDate.size} дат`);
    await recomputeSummariesForReportDates({
      prisma: params.prisma,
      report_dates: Array.from(touchedByDate.keys()).map((value) => new Date(value)),
      fallbackTouched: touchedByDate,
      onDateDone: (done, total) => {
        reportProgress(30 + Math.floor((done / total) * 69), `Пересчитываем итоги · ${done} из ${total} дат`);
      }
    });
  }
  // ICECREAMMUSIC LEGACY: artists whose listening data changed are re-checked by the next scheduled batch.
  if (touchedByDate.size > 0) {
    const touchedUsers = new Set<string>();
    for (const touched of touchedByDate.values()) for (const userId of touched.userIds) touchedUsers.add(userId);
    await markLegacyStale(params.prisma, "ARTIST", [...touchedUsers]);
  }

  devLog("import-summary", {
    source_file_name: params.source_file_name,
    report_date: fallbackReportDate.toISOString().slice(0, 10),
    groupedRows: groupedRows.length,
    matched_rows,
    unmatched_rows,
    insertedSnapshotsCount,
    recalculatedUsersCount: touchedUserIds.size,
    recalculatedReleasesCount: touchedReleaseIds.size
  });

  return {
    source_file_name: params.source_file_name,
    report_date: fallbackReportDate.toISOString().slice(0, 10),
    totalCsvRows: parsedRows.length,
    groupedRows: groupedRows.length,
    imported_rows: matched_rows,
    matched_rows,
    unmatched_rows,
    touchedUsersCount: touchedUserIds.size,
    touchedReleasesCount: touchedReleaseIds.size,
    platforms_count: platformsSet.size,
    rows_with_unknown_platform,
    topPlatform: findTopPlatform(groupedRows),
    track_rows: trackRowsWritten,
    audience_rows: audienceRowsWritten,
    base_skipped: !scope.base,
    extended_warning: extendedWarning
  };
}

export async function relinkUnmatchedAnalyticsRowToRelease(params: {
  prisma: PrismaClient;
  unmatchedId: string;
  release_id: string;
  adminId: string;
}): Promise<{ ok: true; report_date: string; user_id: string; release_id: string }> {
  assertAnalyticsStorageRepos(params.prisma);

  const row = await params.prisma.unmatched_analytics_imports.findUnique({
    where: { id: params.unmatchedId }
  });

  if (!row) {
    throw new Error("Unmatched row not found");
  }

  const release = await params.prisma.release.findUnique({
    where: { id: params.release_id },
    select: {
      id: true,
      userId: true,
      upc: true
    }
  });

  if (!release) {
    throw new Error("Release not found");
  }

  const report_date = row.report_date;

  await params.prisma.$transaction(
    async (tx) => {
      const normalizedRowUpc = normalizeUpc(row.upc);
      const normalizedReleaseUpc = normalizeUpc(release.upc ?? "");

      if (normalizedRowUpc && normalizedRowUpc !== normalizedReleaseUpc) {
        await tx.release.update({
          where: { id: release.id },
          data: { upc: normalizedRowUpc }
        });
      }

      const snapshotUniqueModeRef: { current: SnapshotUniqueMode } = {
        current: "platform"
      };
      await upsertAnalyticsSnapshotCompat({
        tx,
        modeRef: snapshotUniqueModeRef,
        row: {
          release_id: release.id,
          user_id: release.userId,
          upc: normalizedRowUpc || row.upc,
          report_date,
          period_days: 30,
          country: row.country,
          platform: "Unknown",
          streams: row.streams,
          pay_streams: row.pay_streams,
          track_name: row.track_name,
          artist_name: row.artist_name,
          album_name: row.album_name,
          source_file_name: row.source_file_name
        }
      });

      await tx.unmatched_analytics_imports.update({
        where: { id: row.id },
        data: {
          resolved: true,
          resolved_at: new Date(),
          resolved_by_admin_id: params.adminId,
          resolved_release_id: release.id
        }
      });

      await recomputeSummariesForReportDateTx({
        tx,
        report_date,
        touchedUserIds: [release.userId],
        touchedReleaseIds: [release.id]
      });
    },
    {
      maxWait: 10_000,
      timeout: 120_000
    }
  );

  return {
    ok: true,
    report_date: report_date.toISOString().slice(0, 10),
    user_id: release.userId,
    release_id: release.id
  };
}
