/**
 * The Google sheet kept next to the register for checking by eye. The site adds new codes and
 * updates its own lines; a line somebody changed by hand is never overwritten, it is shown under
 * «Расхождения» until an admin picks which side is right. Lines of the old sheet are not touched.
 *
 * Needs GUT_SHEET_ID and GUT_SHEET_KEY (the service account's JSON key, as is or in base64) and
 * the sheet shared with that account as an editor. Without them the register works on its own.
 */
import { createSign, randomUUID } from "node:crypto";

import { Prisma, type gut_codes, type PrismaClient } from "@prisma/client";

import { GUT_SERIES_END, GUT_STATUS_LABEL, formatGut, parseGutRange, type GutStatus } from "@/lib/gut/codes";
import { GUT_SHEET_STATE_KEY, GutError, type GutActor } from "@/lib/gut/registry";

const HEADER = ["Трек", "ISRC", "UPC", "Статус"];
/** Columns after the code: artist, release, track, ISRC, UPC, status. */
const WIDTH = 6;
/** A hand-typed number far ahead is a slip, not a taken one: the next numbers do not jump over it. */
const MAX_JUMP = 1000;

export interface SheetDifference {
  code: string;
  number: number;
  kind: "changed" | "missing" | "unknown";
  site: string[] | null;
  sheet: string[] | null;
}

export interface GutSheetState {
  maxNumber?: number;
  syncedAt?: string;
  error?: string | null;
  differences?: SheetDifference[];
}

/** The two calls the sync needs; tests put a plain array behind them. */
export interface SheetClient {
  read(): Promise<string[][]>;
  /** Row numbers from 1; cells go to columns A…G. */
  update(rows: Array<{ row: number; cells: string[] }>): Promise<void>;
  append(rows: string[][]): Promise<void>;
  /** Column titles D1:G1. */
  writeHeader(cells: string[]): Promise<void>;
}

export function isGutSheetConfigured(): boolean {
  return Boolean(process.env.GUT_SHEET_ID?.trim() && process.env.GUT_SHEET_KEY?.trim());
}

function readServiceAccount(): { client_email: string; private_key: string } {
  const raw = process.env.GUT_SHEET_KEY?.trim() ?? "";
  try {
    const parsed = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")) as Record<string, unknown>;
    if (typeof parsed.client_email === "string" && typeof parsed.private_key === "string") return { client_email: parsed.client_email, private_key: parsed.private_key };
  } catch {
    // Falls through: the key itself must not get into the message.
  }
  throw new GutError("Ключ служебного аккаунта Google (GUT_SHEET_KEY) не читается.");
}

export function gutSheetUrl(): string | null {
  const id = process.env.GUT_SHEET_ID?.trim();
  return id ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit` : null;
}

let token: { value: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.until > Date.now() + 60_000) return token.value;
  const account = readServiceAccount();
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iss: account.client_email, scope: "https://www.googleapis.com/auth/spreadsheets", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(account.private_key, "base64url");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(20_000)
  });
  const payload = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!response.ok || !payload?.access_token) throw new GutError("Google не принял ключ служебного аккаунта.");
  token = { value: payload.access_token, until: Date.now() + (payload.expires_in ?? 3600) * 1000 };
  return token.value;
}

export function googleSheetClient(): SheetClient {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(process.env.GUT_SHEET_ID!.trim())}`;
  const call = async <T>(path: string, body?: unknown, method = body ? "POST" : "GET"): Promise<T> => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${await accessToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000)
    });
    if (response.status === 403) throw new GutError("Google не пускает в таблицу: дайте служебному аккаунту доступ «Редактор».");
    if (response.status === 404) throw new GutError("Google не нашёл таблицу: проверьте GUT_SHEET_ID.");
    if (!response.ok) throw new GutError(`Google ответил ошибкой ${response.status}.`);
    return (await response.json()) as T;
  };
  let tab: Promise<string> | null = null;
  const range = async (cells: string) => {
    tab ??= call<{ sheets: Array<{ properties: { title: string } }> }>("?fields=sheets.properties.title").then((info) => info.sheets[0]!.properties.title);
    return `'${(await tab).replace(/'/gu, "''")}'!${cells}`;
  };
  // RAW: a track called «=SUM(A1)» stays a text, not a formula.
  return {
    async read() {
      const payload = await call<{ values?: unknown[][] }>(`/values/${encodeURIComponent(await range("A1:G"))}`);
      return (payload.values ?? []).map((row) => row.map((cell) => String(cell ?? "")));
    },
    async update(rows) {
      const data = await Promise.all(rows.map(async ({ row, cells }) => ({ range: await range(`A${row}:G${row}`), values: [cells] })));
      await call("/values:batchUpdate", { valueInputOption: "RAW", data });
    },
    async append(rows) {
      await call(`/values/${encodeURIComponent(await range("A1:G"))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values: rows });
    },
    async writeHeader(cells) {
      await call(`/values/${encodeURIComponent(await range("D1:G1"))}?valueInputOption=RAW`, { values: [cells] }, "PUT");
    }
  };
}

export function siteCells(row: Pick<gut_codes, "artist" | "release_title" | "track_title" | "isrc" | "upc" | "status">): string[] {
  return [row.artist, row.release_title, row.track_title, row.isrc, row.upc, GUT_STATUS_LABEL[row.status as GutStatus]].map((value) => value ?? "");
}

const tidy = (value: string | undefined) => (value ?? "").replace(/\s+/gu, " ").trim();
const same = (a: string[], b: string[], length: number) => Array.from({ length }, (_, index) => tidy(a[index]) === tidy(b[index])).every(Boolean);

export interface SheetPlan {
  append: gut_codes[];
  update: Array<{ row: number; code: gut_codes }>;
  /** What the sheet was last seen to hold, for rows where that is not recorded yet. */
  confirm: gut_codes[];
  differences: SheetDifference[];
  maxNumber: number;
}

/** Compares the register with the sheet. Pure: changes nothing. */
export function planSheetSync(codes: gut_codes[], cells: string[][]): SheetPlan {
  const plan: SheetPlan = { append: [], update: [], confirm: [], differences: [], maxNumber: 0 };
  const known = new Set(codes.map((code) => code.number));
  const lastKnown = Math.max(0, ...codes.filter((code) => code.number <= GUT_SERIES_END).map((code) => code.number));
  const lines = new Map<number, { row: number; cells: string[]; range: boolean; filled: boolean }>();
  cells.forEach((line, index) => {
    const range = parseGutRange(line[0]);
    if (!range) return;
    const filled = line.slice(1, WIDTH + 1).some((cell) => tidy(cell));
    for (let number = range.from; number <= range.to; number += 1) {
      // A line of its own beats a range or a heading over it.
      const entry = { row: index + 1, cells: Array.from({ length: WIDTH }, (_, cell) => tidy(line[cell + 1])), range: range.from !== range.to, filled };
      const before = lines.get(number);
      if (!before || (filled && (!before.filled || (before.range && !entry.range)))) lines.set(number, entry);
    }
  });
  for (const [number, line] of lines) {
    if (number <= lastKnown + MAX_JUMP) plan.maxNumber = Math.max(plan.maxNumber, number);
    if (!known.has(number)) plan.differences.push({ code: formatGut(number), number, kind: "unknown", site: null, sheet: line.cells });
  }
  for (const code of codes) {
    const line = lines.get(code.number);
    const site = siteCells(code);
    const seen = Array.isArray(code.sheet_row) ? (code.sheet_row as string[]) : null;
    if (!line) {
      if (seen) plan.differences.push({ code: code.code, number: code.number, kind: "missing", site, sheet: null });
      else if (!code.sheet_keep) plan.append.push(code);
      continue;
    }
    if (line.range) {
      // A number given out again needs a line of its own next to the old album's range.
      if (!code.sheet_keep && !seen) plan.append.push(code);
      continue;
    }
    if (!seen) {
      if (code.sheet_keep) continue;
      if (same(line.cells, site, WIDTH)) plan.confirm.push(code);
      else plan.differences.push({ code: code.code, number: code.number, kind: "changed", site, sheet: line.cells });
      continue;
    }
    if (!same(line.cells, seen, seen.length)) plan.differences.push({ code: code.code, number: code.number, kind: "changed", site, sheet: line.cells });
    else if (!code.sheet_keep && !same(line.cells, site, WIDTH)) plan.update.push({ row: line.row, code });
  }
  plan.append.sort((a, b) => a.number - b.number);
  plan.differences.sort((a, b) => a.number - b.number);
  return plan;
}

export async function readGutSheetState(prisma: PrismaClient): Promise<GutSheetState> {
  const row = await prisma.platform_settings.findUnique({ where: { key: GUT_SHEET_STATE_KEY }, select: { value_json: true } });
  return row?.value_json && typeof row.value_json === "object" && !Array.isArray(row.value_json) ? (row.value_json as GutSheetState) : {};
}

async function saveState(prisma: PrismaClient, state: GutSheetState): Promise<void> {
  const value = state as unknown as Prisma.InputJsonValue;
  await prisma.platform_settings.upsert({ where: { key: GUT_SHEET_STATE_KEY }, create: { id: randomUUID(), key: GUT_SHEET_STATE_KEY, value_json: value }, update: { value_json: value } });
}

async function remember(prisma: PrismaClient, codes: gut_codes[]): Promise<void> {
  for (const code of codes) await prisma.gut_codes.update({ where: { number: code.number }, data: { sheet_row: siteCells(code) } });
}

// The timer and the admin page are separate bundles, only globalThis is common to them.
const shared = globalThis as unknown as { gutSheetSync?: Promise<GutSheetState> };

async function sync(prisma: PrismaClient, client: SheetClient): Promise<GutSheetState> {
  const before = await readGutSheetState(prisma);
  const codes = await prisma.gut_codes.findMany({ orderBy: { number: "asc" } });
  // Until the old sheet is loaded every line of it would look like a stranger.
  if (!codes.some((code) => code.source === "legacy")) return before;
  try {
    const cells = await client.read();
    const header = (cells[0] ?? []).slice(3, 7).map(tidy);
    if (header.every((cell) => !cell)) await client.writeHeader(HEADER);
    else if (!HEADER.every((title, index) => header[index] === title)) {
      throw new GutError(`В таблице заняты колонки D–G. Освободите их или назовите: ${HEADER.join(", ")}.`);
    }
    const plan = planSheetSync(codes, cells);
    // Saved before writing: if the write breaks off, new numbers still go after the sheet's last one.
    await saveState(prisma, { ...before, maxNumber: plan.maxNumber });
    await remember(prisma, plan.confirm);
    for (let start = 0; start < plan.update.length; start += 200) {
      const part = plan.update.slice(start, start + 200);
      await client.update(part.map(({ row, code }) => ({ row, cells: [code.code, ...siteCells(code)] })));
      await remember(prisma, part.map((item) => item.code));
    }
    for (let start = 0; start < plan.append.length; start += 200) {
      const part = plan.append.slice(start, start + 200);
      await client.append(part.map((code) => [code.code, ...siteCells(code)]));
      await remember(prisma, part);
    }
    const state: GutSheetState = { maxNumber: plan.maxNumber, syncedAt: new Date().toISOString(), error: null, differences: plan.differences };
    await saveState(prisma, state);
    return state;
  } catch (error) {
    const message = error instanceof GutError ? error.message : "Не удалось связаться с Google. Попробуем ещё раз сами.";
    if (!(error instanceof GutError)) console.error("[gut-sheet] sync failed", error);
    const state = { ...(await readGutSheetState(prisma)), error: message };
    await saveState(prisma, state);
    return state;
  }
}

/** One sync at a time: two at once would add the same lines twice. */
export async function syncGutSheet(prisma: PrismaClient, client?: SheetClient): Promise<GutSheetState | null> {
  if (!client && !isGutSheetConfigured()) return null;
  shared.gutSheetSync ??= sync(prisma, client ?? googleSheetClient()).finally(() => {
    shared.gutSheetSync = undefined;
  });
  return shared.gutSheetSync;
}

/** An admin picked the right side of a difference; the next sync carries it out. */
export async function resolveSheetDifference(prisma: PrismaClient, params: { number: number; side: "site" | "sheet"; actor: NonNullable<GutActor> }): Promise<void> {
  const state = await readGutSheetState(prisma);
  const difference = state.differences?.find((item) => item.number === params.number);
  if (!difference) throw new GutError("Этого расхождения уже нет, обновите страницу.");
  const code = await prisma.gut_codes.findUnique({ where: { number: params.number } });
  const event = (text: string) => [...((code?.history as Prisma.JsonArray | undefined) ?? []), { at: new Date().toISOString(), by: params.actor.name, text }] as Prisma.InputJsonValue;
  const sheet = difference.sheet;
  const names = sheet ? { artist: sheet[0] || null, release_title: sheet[1] || null, track_title: sheet[2] || null, isrc: sheet[3]?.slice(0, 20) || null, upc: sheet[4]?.slice(0, 40) || null } : null;

  if (difference.kind === "unknown") {
    if (params.side !== "sheet" || !names) throw new GutError("Лишнюю строку уберите в самой таблице.");
    if (!code) {
      await prisma.gut_codes.create({
        data: { number: params.number, code: difference.code, source: "manual", status: "reserved", ...names, sheet_row: sheet!, sheet_keep: true, history: event("Добавлен из Google-таблицы") }
      });
    }
  } else if (!code) {
    throw new GutError("Код не найден.");
  } else if (params.side === "site") {
    // For a changed line the sheet's present text becomes the known one, so the sync writes over it.
    await prisma.gut_codes.update({
      where: { number: code.number },
      data: { sheet_row: sheet ?? Prisma.DbNull, sheet_keep: false, history: event("В таблице возвращены данные сайта"), updated_at: new Date() }
    });
  } else {
    await prisma.gut_codes.update({
      where: { number: code.number },
      data: {
        sheet_row: sheet ?? Prisma.DbNull,
        sheet_keep: true,
        ...(code.track_id || !names ? {} : names),
        history: event(sheet ? "Оставлено как в таблице" : "Строку в таблице решили не возвращать"),
        updated_at: new Date()
      }
    });
  }
  await saveState(prisma, { ...state, differences: state.differences!.filter((item) => item.number !== params.number) });
}
