/**
 * The register of GUT codes: gives every track on moderation the next free number, keeps the
 * number with the track through edits, and copies the current names from the releases.
 * `gut_codes` is the truth, `track.partner_code` is its mirror (reports find a track by it).
 *
 * A number is not lost and not doubled: a release sent back for changes keeps it 30 days, a deleted
 * one 180 days, then the next release takes it. An accepted release keeps its number for good.
 * Nothing is given out until the old sheet is loaded, or its numbers would repeat.
 */
import { Prisma, type gut_codes, type PrismaClient } from "@prisma/client";

import { matchStatus } from "@/lib/admin-release-queries";
import { pairCopyTracksWithSource } from "@/lib/admin-release-service";
import { buildReleaseCoverCandidateUrls } from "@/lib/release-cover";
import { resolveSceneArtistNames } from "@/lib/scene-service";
import type { CatalogTransferRequest } from "@/lib/catalog-transfer-shared";
import {
  GUT_REMOVED_DAYS,
  GUT_RETURN_DAYS,
  GUT_SERIES_END,
  GUT_SERIES_START,
  describeGuts,
  formatGut,
  hasOpenRelease,
  isNotStageName,
  legacyBlocks,
  matchLegacyBlocks,
  nameKey,
  parseGut,
  readLegacySheet,
  sharesArtist,
  type GutStatus,
  type LegacyMatch,
  type MatchRelease
} from "@/lib/gut/codes";
import { isAnyPrismaTableMissingError } from "@/lib/prisma-errors";
import { getReleaseDeletionState, isReleaseCopyClosed } from "@/lib/release-deletion-state";
import { getReleaseResubmission, readReleaseCopySourceId } from "@/lib/release-resubmission";
import { readReleaseTimeline } from "@/lib/release-timeline";

type Tx = Prisma.TransactionClient;
type Row = gut_codes;
type Patch = Partial<Omit<Row, "history" | "sheet_row" | "number">>;

export const GUT_SHEET_STATE_KEY = "gut_sheet_state";
const TRANSFER_PREFIX = "catalog_transfer:";

export class GutError extends Error {}

export function isGutTableMissing(error: unknown): boolean {
  return isAnyPrismaTableMissingError(error, ["icecream.gut_codes", "gut_codes"]);
}

interface GutTrack {
  id: string;
  title: string;
  subtitle: string | null;
  isrc: string | null;
  partner_code: string | null;
}
interface GutRelease {
  id: string;
  userId: string;
  title: string;
  performer: string | null;
  feat: string | null;
  upc: string | null;
  status: string;
  confirmed: boolean;
  startDate?: Date;
  roles: unknown;
  /** Artists from the form, for old releases with an empty `performer`. */
  credited?: string;
  tracks: GutTrack[];
}

export type GutActor = { id: string; name: string } | null;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
/** What the public pages show when no artist is written anywhere. */
const NO_ARTIST = resolveSceneArtistNames({ performer: null, roles: null })[0];
const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/gu, " ").trim();
const releaseArtist = (release: GutRelease) => [clean(release.performer) || release.credited, clean(release.feat)].filter(Boolean).join(" feat. ");
const withSubtitle = (title: string, subtitle: string | null | undefined) => (clean(subtitle) ? `${clean(title)} (${clean(subtitle)})` : clean(title));

/** Releases without the heavy part of the form (lyrics, tracks). */
async function loadReleases(tx: Tx, where: Prisma.Sql): Promise<Map<string, GutRelease>> {
  const releases = await tx.$queryRaw<Array<Omit<GutRelease, "tracks" | "credited">>>(Prisma.sql`
    SELECT r.id::text AS id, r."userId"::text AS "userId", r.title, r.performer, r.feat, r.upc, r.status::text AS status, r.confirmed, r."startDate" AS "startDate",
      CASE WHEN jsonb_typeof(r.roles::jsonb) = 'object' THEN r.roles::jsonb #- '{submissionData,tracks}' ELSE '{}'::jsonb END AS roles
    FROM "icecream"."release" r WHERE ${where}
  `);
  const map = new Map(releases.map((release) => [release.id, { ...release, credited: "", tracks: [] as GutTrack[] }]));
  if (map.size === 0) return map;
  const tracks = await tx.track.findMany({
    where: { releaseId: { in: [...map.keys()] } },
    select: { id: true, releaseId: true, title: true, subtitle: true, isrc: true, partner_code: true },
    orderBy: [{ index: "asc" }, { id: "asc" }]
  });
  for (const { releaseId, ...track } of tracks) map.get(releaseId)?.tracks.push(track);

  const nameless = releases.filter((release) => !clean(release.performer)).map((release) => release.id);
  if (nameless.length > 0) {
    const forms = await tx.release.findMany({ where: { id: { in: nameless } }, select: { id: true, roles: true, track: { select: { roles: true } } } });
    for (const form of forms) {
      const names = resolveSceneArtistNames({
        performer: null,
        roles: form.roles,
        // The first site kept people as a plain list, of the release or of a track.
        trackRoles: [...form.track.map((track) => track.roles), ...(Array.isArray(form.roles) ? [form.roles] : [])]
      });
      map.get(form.id)!.credited = names.filter((name) => name !== NO_ARTIST).map(clean).join(", ");
    }
  }
  return map;
}

const byIds = (ids: string[]) => Prisma.sql`r.id = ANY(${ids}::uuid[])`;

const sourceIdOf = (release: GutRelease) => getReleaseResubmission(release.roles)?.sourceReleaseId ?? readReleaseCopySourceId(release.roles);
const isQueued = (release: GutRelease) => matchStatus(release, "moderation") && !matchStatus(release, "approved");

const ON_SITE = Prisma.sql`r.status::text IN ('approved', 'moderating')`;
/** Edits and closed copies do not count: their codes belong to the original. */
const mayTakeOldCode = (release: GutRelease) => !isReleaseCopyClosed(release.roles) && !sourceIdOf(release) && (matchStatus(release, "approved") || isQueued(release));

function statusOf(release: GutRelease, row: Row): GutStatus {
  if (isReleaseCopyClosed(release.roles)) return "removed";
  if (matchStatus(release, "approved")) return row.source === "transfer" ? "transferred" : "shipped";
  if (isQueued(release)) return "moderation";
  return "returned";
}

const DAY_MS = 86_400_000;
const inDays = (from: Date, days: number) => new Date(from.getTime() + days * DAY_MS);
/** Numbers nobody holds any more, or that wait for their term. */
const UNUSED: ReadonlySet<string> = new Set(["void", "free", "removed"]);

/** Status and term of a number that belongs to this release. */
export function settleGut(release: GutRelease, row: Row, now: Date): Pick<Row, "status" | "in_zvonko" | "free_at"> {
  const status = statusOf(release, row);
  const inZvonko = row.in_zvonko || status === "shipped" || status === "transferred";
  if (status === "returned") {
    if (inZvonko) return { status, in_zvonko: true, free_at: null };
    if (row.status === "free") return { status: "free", in_zvonko: false, free_at: row.free_at };
    return { status, in_zvonko: false, free_at: row.status === "returned" && row.free_at ? row.free_at : inDays(now, GUT_RETURN_DAYS) };
  }
  if (status === "removed") {
    if (row.status === "free" || (row.status === "removed" && row.free_at)) return { status: row.status, in_zvonko: inZvonko, free_at: row.free_at };
    const decided = new Date(getReleaseDeletionState(release.roles)?.decidedAt ?? NaN);
    return { status, in_zvonko: inZvonko, free_at: inDays(Number.isNaN(decided.getTime()) ? now : decided, GUT_REMOVED_DAYS) };
  }
  return { status, in_zvonko: inZvonko, free_at: null };
}

/** True when the next release may take the number. */
export function isGutFree(row: Pick<Row, "status" | "free_at" | "number">, now: Date): boolean {
  if (row.number < GUT_SERIES_START || row.number > GUT_SERIES_END) return false;
  return row.status === "free" || ((row.status === "returned" || row.status === "removed") && row.free_at !== null && row.free_at <= now);
}

/** Pairs items of two lists by ISRC, then by title. */
function pair<A extends { isrc: string | null; title: string }, B extends { isrc: string | null; title: string }>(left: A[], right: B[]): Map<A, B> {
  const out = new Map<A, B>();
  const free = new Set(right);
  const pass = (key: (item: { isrc: string | null; title: string }) => string) => {
    for (const item of left) {
      if (out.has(item) || !key(item)) continue;
      const hit = [...free].find((other) => key(other) === key(item));
      if (!hit) continue;
      out.set(item, hit);
      free.delete(hit);
    }
  };
  pass((item) => (item.isrc ?? "").replace(/[\s-]/gu, "").toUpperCase());
  pass((item) => nameKey(item.title));
  return out;
}

/** An edit's track → the original's track, exactly as the approval will merge them. */
function pairWithOriginal(copy: GutRelease, source: GutRelease): Map<GutTrack, GutTrack> {
  const ids = pairCopyTracksWithSource(copy.tracks, source.tracks);
  const out = new Map<GutTrack, GutTrack>();
  copy.tracks.forEach((track, index) => {
    const original = source.tracks.find((item) => item.id === ids[index]);
    if (original) out.set(track, original);
  });
  return out;
}

/** One locked pass over the register: collects changes in memory, writes only what differs. */
class Register {
  readonly now = new Date();
  /** Why a release got no codes; shown on its card. */
  readonly hints = new Map<string, string>();
  issued = 0;
  next = 0;
  /** Releases whose number went to somebody else: they get a new one without questions. */
  private readonly takenFrom: Set<string>;

  private constructor(private readonly tx: Tx, readonly rows: Row[], readonly ready: boolean) {
    this.takenFrom = new Set(rows.flatMap((row) => (Array.isArray(row.history) ? row.history : []).flatMap((item) => asRecord(item)?.from ?? [])) as string[]);
  }

  static async open(tx: Tx): Promise<Register> {
    // Two moderators opening releases at once, or the timer, must not take the same number.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('gut-codes', 0))`;
    const rows = await tx.gut_codes.findMany({ orderBy: { number: "asc" } });
    const register = new Register(tx, rows, rows.some((row) => row.source === "legacy"));
    const state = await tx.platform_settings.findUnique({ where: { key: GUT_SHEET_STATE_KEY }, select: { value_json: true } });
    // Somebody may have written the next number into the sheet by hand.
    const sheetMax = Number(asRecord(state?.value_json)?.maxNumber) || 0;
    register.next = Math.max(GUT_SERIES_START - 1, sheetMax, ...rows.filter((row) => row.number <= GUT_SERIES_END).map((row) => row.number)) + 1;
    return register;
  }

  ofTrack(trackId: string) {
    return this.rows.find((row) => row.track_id === trackId);
  }

  async patch(row: Row, patch: Patch, event?: { text: string; by?: GutActor; from?: string | null }): Promise<void> {
    const changed = Object.fromEntries(Object.entries(patch).filter(([key, value]) => {
        const before = row[key as keyof Row];
        return value instanceof Date && before instanceof Date ? value.getTime() !== before.getTime() : before !== value;
      })) as Patch;
    if (Object.keys(changed).length === 0 && !event) return;
    const history = Array.isArray(row.history) ? [...row.history] : [];
    if (event) history.push({ at: this.now.toISOString(), by: event.by?.name ?? null, text: event.text, ...(event.from ? { from: event.from } : {}) });
    Object.assign(row, changed, { history, updated_at: this.now });
    await this.tx.gut_codes.update({
      where: { number: row.number },
      data: { ...changed, history: history as Prisma.InputJsonValue, updated_at: this.now }
    });
  }

  async create(data: Patch & Pick<Row, "source" | "status">, event: { text: string; by?: GutActor }, number = this.next): Promise<Row> {
    if (number > GUT_SERIES_END) throw new GutError("Номера этой серии закончились.");
    const row = await this.tx.gut_codes.create({
      data: { ...data, number, code: formatGut(number), history: [{ at: this.now.toISOString(), by: event.by?.name ?? null, text: event.text }] }
    });
    this.rows.push(row);
    if (number >= this.next) this.next = number + 1;
    this.issued += 1;
    return row;
  }

  /** The number waits its term and then goes to the next release. */
  async remove(row: Row, event: { text: string; by?: GutActor }): Promise<void> {
    await this.patch(row, { status: "removed", track_id: null, free_at: inDays(this.now, GUT_REMOVED_DAYS) }, event);
  }

  /** Terms that have run out. Call after `refresh`, or a release that came back would lose its number. */
  async expire(): Promise<void> {
    for (const row of this.rows) {
      if (row.status !== "free" && isGutFree(row, this.now)) await this.patch(row, { status: "free" }, { text: row.status === "removed" ? `Прошло ${GUT_REMOVED_DAYS} дней после удаления, номер свободен` : `Релиз не вернулся за ${GUT_RETURN_DAYS} дней, номер свободен` });
    }
  }

  /** Takes a number away from whoever had it before it goes to somebody else. */
  async detach(row: Row): Promise<void> {
    // Or a late report line with this code would find two tracks.
    await this.tx.track.updateMany({ where: { partner_code: row.code }, data: { partner_code: null } });
    if (row.track_id) await this.patch(row, { track_id: null });
  }

  /** Marked lines whose release is not on the site, or has its code by now: the code stays, the question goes. */
  async closeQuestions(): Promise<void> {
    const marked = this.rows.filter((row) => row.source === "legacy" && row.status === "legacy" && !row.track_id && row.issue !== null);
    if (marked.length === 0) return;
    const site = [...(await loadReleases(this.tx, ON_SITE)).values()].filter(mayTakeOldCode).map((release) => this.asOption(release));
    // No history event: loading the sheet again may still find the release later.
    for (const row of marked) if (!hasOpenRelease({ artist: row.artist, titles: [row.release_title, row.track_title] }, site)) await this.patch(row, { issue: null });
  }

  asOption(release: GutRelease): MatchRelease {
    return {
      id: release.id,
      title: release.title,
      artist: releaseArtist(release),
      tracks: release.tracks.map((track) => ({ id: track.id, title: withSubtitle(track.title, track.subtitle), coded: Boolean(this.ofTrack(track.id)) }))
    };
  }

  /** A number for a release's track: the lowest free one, or the next new one. */
  async give(release: GutRelease, track: GutTrack, by: GutActor): Promise<Row> {
    for (const row of this.rows.filter((item) => isGutFree(item, this.now)).sort((a, b) => a.number - b.number)) {
      // Its old release may have come back a moment ago.
      if (row.release_id) await this.refresh(await loadReleases(this.tx, byIds([row.release_id])), new Set([row.release_id]));
      if (!isGutFree(row, this.now)) continue;
      const before = [row.artist, row.release_title].filter(Boolean).join(" — ");
      if (row.release_id) this.takenFrom.add(row.release_id);
      const from = row.release_id;
      await this.detach(row);
      await this.patch(
        row,
        { source: "release", in_zvonko: false, free_at: null, transfer_id: null, note: null, issue: null, sheet_keep: false, status: "moderation", ...this.describe(release, track) },
        { text: `Номер выдан повторно${before ? `, раньше был у «${before}»` : ""}`, by, from }
      );
      this.issued += 1;
      return row;
    }
    return this.create({ source: "release", status: "moderation", ...this.describe(release, track) }, { text: "Код выдан", by });
  }

  async mirror(track: GutTrack, code: string | null): Promise<void> {
    if ((track.partner_code ?? null) === code) return;
    await this.tx.track.updateMany({ where: { id: track.id }, data: { partner_code: code } });
    track.partner_code = code;
  }

  describe(release: GutRelease, track: GutTrack): Patch {
    return {
      user_id: release.userId,
      release_id: release.id,
      track_id: track.id,
      artist: releaseArtist(release) || null,
      release_title: clean(release.title) || null,
      track_title: withSubtitle(track.title, track.subtitle) || null,
      isrc: clean(track.isrc).slice(0, 20) || null,
      upc: clean(release.upc).slice(0, 40) || null
    };
  }

  async link(row: Row, release: GutRelease, track: GutTrack, event?: { text: string; by?: GutActor }): Promise<void> {
    const names = this.describe(release, track);
    // An old release without a stage name: the one from the sheet stays.
    await this.patch(row, { ...names, artist: row.artist && (!names.artist || (row.source === "legacy" && isNotStageName(names.artist))) ? row.artist : names.artist, ...settleGut(release, row, this.now), issue: null }, event);
    await this.mirror(track, row.code);
  }

  /** Brings the rows of these releases in line with them: names, status, tracks that moved or vanished. */
  async refresh(releases: Map<string, GutRelease>, wanted: Set<string>): Promise<void> {
    const groups = new Map<string, Row[]>();
    for (const row of this.rows) if (row.release_id && wanted.has(row.release_id)) groups.set(row.release_id, [...(groups.get(row.release_id) ?? []), row]);

    // An accepted edit is merged into the original: its new tracks go there with their codes.
    const mergedInto = [...groups.keys()].flatMap((id) => {
      const target = asRecord(releases.get(id)?.roles)?.mergedIntoReleaseId;
      return typeof target === "string" && !releases.has(target) ? [target] : [];
    });
    if (mergedInto.length > 0) for (const [id, release] of await loadReleases(this.tx, byIds(mergedInto))) releases.set(id, release);

    for (const [releaseId, rows] of groups) {
      const release = releases.get(releaseId);
      if (!release) {
        for (const row of rows) if (!UNUSED.has(row.status)) await this.remove(row, { text: "Релиз удалён" });
        continue;
      }
      const target = asRecord(release.roles)?.mergedIntoReleaseId;
      const source = typeof target === "string" ? releases.get(target) : undefined;
      const lost: Row[] = [];
      for (const row of rows) {
        const moved = source?.tracks.find((track) => track.partner_code === row.code && !this.ofTrack(track.id));
        if (source && moved) {
          await this.link(row, source, moved, { text: "Правка принята, трек перешёл в исходный релиз" });
          continue;
        }
        const track = release.tracks.find((item) => item.id === row.track_id);
        if (track) await this.link(row, release, track);
        else if (row.track_id) lost.push(row);
      }
      if (lost.length === 0) continue;

      // The release was saved anew with other track ids: find the same tracks again.
      const free = release.tracks.filter((track) => !this.ofTrack(track.id));
      const pairs = pair(lost.map((row) => ({ row, isrc: row.isrc, title: row.track_title ?? "" })), free.map((track) => ({ track, isrc: track.isrc, title: withSubtitle(track.title, track.subtitle) })));
      for (const [from, to] of pairs) await this.link(from.row, release, to.track);
      const paired = new Set([...pairs.keys()].map((item) => item.row));
      const left = lost.filter((item) => !paired.has(item));
      const unpaired = free.filter((track) => !this.ofTrack(track.id));
      // Every id changed and the count did not: what is left was renamed, the order tells which is which.
      if (lost.length === rows.length && left.length === unpaired.length) {
        for (const [index, row] of left.splice(0).entries()) await this.link(row, release, unpaired[index]!);
      }
      for (const row of left) {
        // A draft being rewritten has no tracks for a while: the code waits for them.
        if (release.tracks.length === 0) await this.patch(row, settleGut(release, row, this.now));
        else await this.remove(row, { text: "Трек убрали из релиза" });
      }
    }
  }

  /** Codes for a release on moderation. `force` is the moderator's own «Выдать новый код». */
  async issueFor(release: GutRelease, source: GutRelease | null, force: GutActor = null): Promise<void> {
    let bare = release.tracks.filter((track) => !this.ofTrack(track.id));
    const wasAccepted = Boolean(getReleaseResubmission(release.roles)) || Boolean(source);
    if (source) {
      // An edit shows the original's codes; only a track the original does not have gets a new one.
      const pairs = pairWithOriginal(release, source);
      for (const [track, original] of pairs) {
        const row = this.ofTrack(original.id);
        if (row && !this.ofTrack(track.id)) await this.mirror(track, row.code);
      }
      bare = bare.filter((track) => !(pairs.get(track) && this.ofTrack(pairs.get(track)!.id)));
      if (!force && bare.some((track) => pairs.has(track))) {
        this.hints.set(release.id, "Это правка уже принятого релиза, а его код в реестре не записан. Впишите код, с которым релиз ушёл в Звонко, или выдайте новый.");
        return;
      }
    }
    if (bare.length === 0) return;
    if (!this.ready) {
      this.hints.set(release.id, "Коды начнут выдаваться, когда в «Реестр GUT» загрузят старую таблицу.");
      return;
    }
    if (!force) {
      if (wasAccepted && !source && bare.length === release.tracks.length && !this.takenFrom.has(release.id)) {
        this.hints.set(release.id, "Этот релиз уже принимали, но его код в реестре не записан. Впишите старый код или выдайте новый.");
        return;
      }
      const old = this.rows.filter(
        (row) => row.source === "legacy" && !row.track_id && row.status === "legacy" && nameKey(row.release_title) !== "" &&
          nameKey(row.release_title) === nameKey(release.title) && sharesArtist(row.artist, releaseArtist(release))
      );
      if (old.length > 0) {
        this.hints.set(release.id, `Похоже, код у релиза уже есть: ${describeGuts(old.map((row) => row.number))}. Впишите его или выдайте новый.`);
        return;
      }
    }
    for (const track of bare) {
      const row = await this.give(release, track, force);
      await this.patch(row, settleGut(release, row, this.now));
      await this.mirror(track, row.code);
    }
  }

  /** Codes of a transfer request; one per ISRC. New ones are given only with `issue`. */
  async syncTransfer(request: CatalogTransferRequest, issue: boolean): Promise<void> {
    const rows = this.rows.filter((row) => row.transfer_id === request.id);
    const seen = new Set<Row>();
    const ended = request.status === "rejected" || request.status === "withdrawn";
    const asked = new Set(request.releases.flatMap((release) => release.tracks.map((track) => track.isrc)));
    const sent = ["sent", "transferring", "done"].includes(request.status);
    // A cancelled request frees its block at once, unless Zvonko has already got these codes.
    const settle = (row: Row | null, closed: boolean): Pick<Row, "status" | "in_zvonko" | "free_at"> => {
      const inZvonko = sent || Boolean(row?.in_zvonko);
      const status: GutStatus = closed ? (inZvonko ? "void" : "free") : request.status === "done" ? "transferred" : "transfer";
      return { status, in_zvonko: inZvonko, free_at: null };
    };
    for (const release of request.releases) {
      let bound: GutRelease | null | undefined;
      // A release taken out of the transfer gives its codes up like a closed request.
      const closed = ended || Boolean(release.skipped);
      for (const track of release.tracks) {
        const names: Patch = {
          user_id: request.userId,
          artist: clean(track.artist || release.artist) || null,
          release_title: clean(release.title) || null,
          track_title: clean(track.title) || null,
          isrc: track.isrc,
          upc: release.upc.slice(0, 40)
        };
        let row =
          rows.find((item) => item.isrc === track.isrc && !seen.has(item)) ??
          // Its ISRC was corrected: the track keeps the code it was given.
          rows.find((item) => !seen.has(item) && !asked.has(item.isrc ?? "") && item.release_title === names.release_title && item.track_title === names.track_title);
        if (!row && issue && !closed && this.ready) row = await this.create({ source: "transfer", ...settle(null, closed), transfer_id: request.id, ...names }, { text: "Код выдан для переноса" });
        if (!row) continue;
        seen.add(row);
        if (row.track_id) continue;
        if (release.boundReleaseId) {
          bound ??= (await loadReleases(this.tx, byIds([release.boundReleaseId]))).get(release.boundReleaseId) ?? null;
          const own = bound?.tracks.find((item) => item.isrc === track.isrc && !this.ofTrack(item.id));
          if (bound && own) {
            await this.link(row, bound, own, { text: "Релиз появился в кабинете" });
            continue;
          }
        }
        const settled = settle(row, closed);
        await this.patch(row, { ...names, ...settled }, row.status !== settled.status && (closed || UNUSED.has(row.status)) ? { text: ended ? "Заявка на перенос закрыта" : closed ? "Релиз не переносим" : "Заявка снова открыта" } : undefined);
      }
    }
    for (const row of rows) {
      if (!seen.has(row) && !row.track_id && !UNUSED.has(row.status)) await this.patch(row, { status: row.in_zvonko ? "void" : "free" }, { text: "Трек убрали из заявки" });
    }
  }
}

function locked<T>(prisma: PrismaClient, work: (register: Register, tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => work(await Register.open(tx), tx), { maxWait: 20_000, timeout: 120_000 });
}

async function loadTransfers(tx: Tx): Promise<CatalogTransferRequest[]> {
  const settings = await tx.platform_settings.findMany({ where: { key: { startsWith: TRANSFER_PREFIX } }, select: { value_json: true } });
  return settings
    .flatMap((item) => (Array.isArray(item.value_json) ? (item.value_json as unknown as CatalogTransferRequest[]) : []))
    .filter((item) => Boolean(item?.id) && Array.isArray(item.releases));
}

/**
 * The regular pass. `full` also re-reads accepted releases and transfers; without it only the
 * moderation queue is looked at. Safe to run at any moment and any number of times.
 */
export async function reconcileGutCodes(prisma: PrismaClient, options: { full: boolean }): Promise<{ issued: number; hints: Map<string, string> }> {
  return locked(prisma, async (register, tx) => {
    // Drafts are «moderating» in the database too, that is why they are cut off here already.
    const waiting = await loadReleases(
      tx,
      Prisma.sql`r.status::text = 'moderating' AND jsonb_typeof(r.roles::jsonb) = 'object' AND COALESCE(r.roles::jsonb->>'lifecycleState', '') <> 'draft'`
    );
    const queue = new Map([...waiting].filter(([, release]) => isQueued(release)));
    const linked = register.rows.flatMap((row) => (row.release_id ? [row.release_id] : []));
    const wanted = new Set(options.full ? linked : linked.filter((id) => queue.has(id)));
    const sources = [...queue.values()].flatMap((release) => sourceIdOf(release) ?? []);
    const missing = [...new Set([...wanted, ...sources])].filter((id) => !queue.has(id));
    const releases = new Map([...queue, ...(missing.length > 0 ? await loadReleases(tx, byIds(missing)) : [])]);
    await register.refresh(releases, wanted);
    if (options.full) await register.expire();
    // In the order they were sent, so that numbers grow with time.
    const sentAt = (release: GutRelease) => readReleaseTimeline(release.roles).queuedAt?.getTime() ?? 0;
    for (const release of [...queue.values()].sort((a, b) => sentAt(a) - sentAt(b))) {
      const sourceId = sourceIdOf(release);
      await register.issueFor(release, sourceId ? (releases.get(sourceId) ?? null) : null);
    }
    if (options.full) {
      await register.closeQuestions();
      for (const request of await loadTransfers(tx)) await register.syncTransfer(request, request.status === "sent" || request.status === "transferring");
    }
    return { issued: register.issued, hints: register.hints };
  });
}

export interface ReleaseGuts {
  tracks: Array<{ id: string; title: string; code: string | null }>;
  hint: string | null;
  /** «Уже в Звонко»: null when there is nothing to choose, the release is accepted or shows its original's codes. */
  inZvonko: boolean | null;
}

/** The codes of one release, given out on the spot when it is on moderation and has none. */
export async function readReleaseGuts(prisma: PrismaClient, releaseId: string, force: GutActor = null): Promise<ReleaseGuts> {
  return locked(prisma, async (register, tx) => {
    const releases = await loadReleases(tx, byIds([releaseId]));
    const release = releases.get(releaseId);
    if (!release) throw new GutError("Релиз не найден.");
    await register.refresh(releases, new Set([releaseId]));
    const sourceId = sourceIdOf(release);
    const source = sourceId ? ((await loadReleases(tx, byIds([sourceId]))).get(sourceId) ?? null) : null;
    if (force && !register.ready) throw new GutError("Сначала загрузите старую таблицу в «Реестр GUT».");
    if (force && isReleaseCopyClosed(release.roles)) throw new GutError("Этот релиз скрыт, код ему не нужен.");
    if (force || isQueued(release)) await register.issueFor(release, source, force);
    const inherited = source ? pairWithOriginal(release, source) : new Map<GutTrack, GutTrack>();
    const own = release.tracks.flatMap((track) => register.ofTrack(track.id) ?? []);
    const open = own.length > 0 && own.every((row) => ["moderation", "returned", "free"].includes(row.status));
    return {
      inZvonko: open ? own.every((row) => row.in_zvonko) : null,
      tracks: release.tracks.map((track) => {
        const original = inherited.get(track);
        const row = register.ofTrack(track.id) ?? (original ? register.ofTrack(original.id) : undefined);
        return { id: track.id, title: withSubtitle(track.title, track.subtitle), code: row?.code ?? null };
      }),
      hint: register.hints.get(releaseId) ?? null
    };
  });
}

/** «Уже в Звонко»: the release keeps its codes however long it is being redone. */
export async function setReleaseInZvonko(prisma: PrismaClient, params: { releaseId: string; value: boolean; actor: NonNullable<GutActor> }): Promise<void> {
  await locked(prisma, async (register, tx) => {
    const releases = await loadReleases(tx, byIds([params.releaseId]));
    const release = releases.get(params.releaseId);
    if (!release) throw new GutError("Релиз не найден.");
    await register.refresh(releases, new Set([params.releaseId]));
    const rows = release.tracks.flatMap((track) => register.ofTrack(track.id) ?? []);
    if (rows.length === 0) throw new GutError("У релиза нет своих кодов.");
    if (!params.value && rows.some((row) => row.status === "shipped" || row.status === "transferred")) throw new GutError("Релиз уже принят, его коды остаются за ним.");
    for (const row of rows) {
      if (row.in_zvonko === params.value) continue;
      await register.patch(row, { in_zvonko: params.value }, { text: params.value ? "Отмечен: уже в Звонко" : "Отметка «уже в Звонко» снята", by: params.actor });
      await register.patch(row, settleGut(release, row, register.now));
    }
  });
}

/** A code typed by hand for a track. An emptied field takes the code away. */
export async function setReleaseGuts(prisma: PrismaClient, params: { releaseId: string; codes: Record<string, unknown>; actor: NonNullable<GutActor> }): Promise<void> {
  await locked(prisma, async (register, tx) => {
    const release = (await loadReleases(tx, byIds([params.releaseId]))).get(params.releaseId);
    if (!release) throw new GutError("Релиз не найден.");
    const sourceId = sourceIdOf(release);
    const source = sourceId ? ((await loadReleases(tx, byIds([sourceId]))).get(sourceId) ?? null) : null;
    const pairs = source ? pairWithOriginal(release, source) : new Map<GutTrack, GutTrack>();

    const changes: Array<{ release: GutRelease; track: GutTrack; before: Row | undefined; number: number | null }> = [];
    const typed = new Map<number, string>();
    for (const shown of release.tracks) {
      if (!(shown.id in params.codes)) continue;
      const value = String(params.codes[shown.id] ?? "").trim();
      const number = value ? parseGut(value) : null;
      if (value && number === null) throw new GutError(`Код трека «${shown.title}» записан неверно, нужно так: GUT200658.`);
      // The code belongs to the original: an edit only shows it.
      const original = register.ofTrack(shown.id) ? undefined : pairs.get(shown);
      const owner = original && source ? { release: source, track: original } : { release, track: shown };
      const before = register.ofTrack(owner.track.id);
      if ((before?.number ?? null) === number) continue;
      if (number !== null) {
        if (typed.has(number)) throw new GutError(`${formatGut(number)} указан у двух треков.`);
        typed.set(number, owner.track.id);
      }
      changes.push({ ...owner, before, number });
    }
    const leaving = new Set(changes.flatMap((change) => (change.before ? [change.before.number] : [])));
    const last = Math.max(...register.rows.filter((row) => row.number <= GUT_SERIES_END).map((row) => row.number), 0);
    for (const { number } of changes) {
      if (number === null) continue;
      const row = register.rows.find((item) => item.number === number);
      if (row?.track_id && !leaving.has(number) && !isGutFree(row, register.now)) {
        throw new GutError(`${row.code} уже занят: ${[row.artist, row.track_title ?? row.release_title].filter(Boolean).join(" — ")}.`);
      }
      if (row?.transfer_id && !UNUSED.has(row.status) && !row.track_id) throw new GutError(`${row.code} занят под перенос каталога: ${row.artist ?? ""} — ${row.track_title ?? ""}.`);
      if (!row && number > last) throw new GutError(`${formatGut(number)} ещё не выдавали. Новый номер возьмите кнопкой «Выдать новый код».`);
    }

    // First free everything, then set: two tracks may be swapping codes.
    for (const change of changes) {
      if (!change.before) continue;
      const event = { text: `Снят с трека «${clean(change.track.title)}»`, by: params.actor };
      if (change.before.source === "legacy") await register.patch(change.before, { track_id: null, release_id: null, status: "legacy", free_at: null }, event);
      // Not free at once: the next pass would put the same number back.
      else {
        await register.patch(change.before, { release_id: null });
        await register.remove(change.before, event);
      }
      await register.mirror(change.track, null);
    }
    for (const change of changes) {
      if (change.number === null) continue;
      const row =
        register.rows.find((item) => item.number === change.number) ??
        (await register.create({ source: "legacy", status: "legacy" }, { text: "Вписан вручную", by: params.actor }, change.number));
      if (row.track_id) await register.detach(row);
      if (UNUSED.has(row.status)) await register.patch(row, { status: "moderation", in_zvonko: false, free_at: null, transfer_id: null });
      await register.link(row, change.release, change.track, { text: `Поставлен вручную треку «${clean(change.track.title)}»`, by: params.actor });
    }
  });
}

export interface GutReleaseOption {
  id: string;
  title: string;
  artist: string;
  upc: string | null;
  /** YYYY-MM-DD */
  date: string | null;
  accepted: boolean;
  cover: string | null;
  /** Its UPC stands between the UPCs of the neighbouring codes, and no other option's does. */
  likely: boolean;
  tracks: Array<{ id: string; title: string; code: string | null }>;
}

/** Releases of the site a code without a release may belong to: of the same title, or found by `query`. */
export async function findReleasesForGut(prisma: PrismaClient, params: { number: number; query: string }): Promise<GutReleaseOption[]> {
  const row = Number.isInteger(params.number) ? await prisma.gut_codes.findUnique({ where: { number: params.number } }) : null;
  if (!row) throw new GutError("Код не найден.");
  const query = nameKey(params.query);
  const titles = new Set([row.release_title, row.track_title].map(nameKey).filter(Boolean));
  const fits = (release: GutRelease) =>
    query
      ? [release.title, releaseArtist(release), release.upc, ...release.tracks.map((track) => track.title)].some((value) => nameKey(value).includes(query))
      : [release.title, ...release.tracks.flatMap((track) => [track.title, withSubtitle(track.title, track.subtitle)])].some((value) => titles.has(nameKey(value)));
  const releases = [...(await loadReleases(prisma, ON_SITE)).values()]
    .filter((release) => mayTakeOldCode(release) && fits(release))
    .slice(0, 12);
  if (releases.length === 0) return [];

  const [codes, before, after, previews] = await Promise.all([
    prisma.gut_codes.findMany({ where: { track_id: { in: releases.flatMap((release) => release.tracks.map((track) => track.id)) } }, select: { track_id: true, code: true } }),
    prisma.gut_codes.findFirst({ where: { number: { lt: row.number }, track_id: { not: null }, upc: { not: null } }, orderBy: { number: "desc" }, select: { upc: true } }),
    prisma.gut_codes.findFirst({ where: { number: { gt: row.number }, track_id: { not: null }, upc: { not: null } }, orderBy: { number: "asc" }, select: { upc: true } }),
    prisma.release.findMany({ where: { id: { in: releases.map((release) => release.id) } }, select: { id: true, preview: true } })
  ]);
  const codeOf = new Map(codes.map((item) => [item.track_id, item.code]));
  const previewOf = new Map(previews.map((item) => [item.id, item.preview]));
  // UPCs are given out in the same order as our codes.
  const isUpc = (value: string | null | undefined): value is string => /^\d{13}$/u.test(value ?? "");
  const between = releases.filter((release) => isUpc(release.upc) && isUpc(before?.upc) && isUpc(after?.upc) && release.upc > before.upc && release.upc < after.upc);
  return releases.map((release) => {
    const preview = previewOf.get(release.id);
    return {
      id: release.id,
      title: clean(release.title),
      artist: releaseArtist(release),
      upc: clean(release.upc) || null,
      date: release.startDate ? release.startDate.toISOString().slice(0, 10) : null,
      accepted: matchStatus(release, "approved"),
      cover: preview ? (buildReleaseCoverCandidateUrls({ id: release.id, preview, roles: {}, userId: release.userId, title: release.title })[0] ?? null) : null,
      likely: releases.length > 1 && between.length === 1 && between[0] === release,
      tracks: release.tracks.map((track) => ({ id: track.id, title: withSubtitle(track.title, track.subtitle), code: codeOf.get(track.id) ?? null }))
    };
  });
}

/** Gives a code that stands without a release to a track that has none. */
export async function attachGut(prisma: PrismaClient, params: { number: number; trackId: string; actor: NonNullable<GutActor> }): Promise<void> {
  const row = Number.isInteger(params.number) ? await prisma.gut_codes.findUnique({ where: { number: params.number } }) : null;
  if (!row) throw new GutError("Код не найден.");
  if (row.track_id) throw new GutError("Этот код уже привязан к релизу, обновите страницу.");
  const track = /^[0-9a-f-]{36}$/iu.test(params.trackId) ? await prisma.track.findUnique({ where: { id: params.trackId }, select: { id: true, releaseId: true } }) : null;
  if (!track) throw new GutError("Трек не найден, обновите страницу.");
  const taken = await prisma.gut_codes.findFirst({ where: { track_id: track.id }, select: { code: true } });
  if (taken) throw new GutError(`У этого трека уже есть код ${taken.code}. Заменить его можно в карточке релиза.`);
  await setReleaseGuts(prisma, { releaseId: track.releaseId, codes: { [track.id]: row.code }, actor: params.actor });
}

/** Takes a block of numbers for something that is not on the site: a transfer that came in messages. */
export async function reserveGuts(prisma: PrismaClient, params: { count: number; artist: string; title: string; note: string; actor: NonNullable<GutActor> }): Promise<string[]> {
  if (!Number.isInteger(params.count) || params.count < 1 || params.count > 500) throw new GutError("Укажите количество треков от 1 до 500.");
  if (!clean(params.artist)) throw new GutError("Укажите артиста.");
  return locked(prisma, async (register) => {
    if (!register.ready) throw new GutError("Сначала загрузите старую таблицу, иначе номера повторятся.");
    const codes: string[] = [];
    for (let index = 0; index < params.count; index += 1) {
      const row = await register.create(
        { source: "manual", status: "reserved", artist: clean(params.artist).slice(0, 300), release_title: clean(params.title).slice(0, 300) || null, note: clean(params.note).slice(0, 500) || null },
        { text: "Номер занят вручную", by: params.actor }
      );
      codes.push(row.code);
    }
    return codes;
  });
}

/** Edits a row that has no track on the site; a linked one takes its names from the release. */
export async function editGutRow(
  prisma: PrismaClient,
  params: { number: number; values: Record<string, unknown>; actor: NonNullable<GutActor> }
): Promise<void> {
  await locked(prisma, async (register) => {
    const row = register.rows.find((item) => item.number === params.number);
    if (!row) throw new GutError("Код не найден.");
    if (row.track_id) throw new GutError("Этот код привязан к релизу: данные меняются в релизе.");
    const text = (key: string, max: number) => (key in params.values ? clean(String(params.values[key] ?? "")).slice(0, max) || null : undefined);
    const patch: Patch = Object.fromEntries(
      Object.entries({ artist: text("artist", 300), release_title: text("release_title", 300), track_title: text("track_title", 300), isrc: text("isrc", 20), upc: text("upc", 40), note: text("note", 500) }).filter(([, value]) => value !== undefined)
    );
    if (params.values.checked === true) patch.issue = null;
    await register.patch(row, patch, { text: "Изменён вручную", by: params.actor });
  });
}

/**
 * Numbers without a release on the site that an admin gives up: «now» for a cancelled booking,
 * «later» for a release that was out and is being taken down, «back» undoes either.
 */
export async function dropGuts(prisma: PrismaClient, params: { numbers: number[]; mode: "now" | "later" | "back"; actor: NonNullable<GutActor> }): Promise<void> {
  const numbers = new Set(params.numbers);
  if (numbers.size === 0 || numbers.size > 500) throw new GutError("Выберите от 1 до 500 номеров.");
  await locked(prisma, async (register) => {
    const rows = register.rows.filter((row) => numbers.has(row.number));
    if (rows.length !== numbers.size) throw new GutError("Код не найден.");
    for (const row of rows) {
      if (row.track_id || row.transfer_id || row.source === "release") throw new GutError(`${row.code} привязан к релизу или переносу на сайте: он освободится сам.`);
      if (params.mode === "now" && row.source !== "manual") throw new GutError("Сразу освободить можно только номер, занятый вручную.");
      if (params.mode === "now") await register.patch(row, { status: "free", free_at: null }, { text: "Бронь отменена, номер свободен", by: params.actor });
      else if (params.mode === "later") await register.remove(row, { text: "Отмечен удалённым", by: params.actor });
      else await register.patch(row, { status: row.source === "manual" ? "reserved" : "legacy", free_at: null }, { text: "Снова используется", by: params.actor });
    }
  });
}

/** The number the next release will get. */
export function nextGut(prisma: PrismaClient): Promise<string> {
  return locked(prisma, async (register) => {
    const free = register.rows.filter((row) => isGutFree(row, register.now)).map((row) => row.number);
    return formatGut(free.length > 0 ? Math.min(...free) : register.next);
  });
}

/** Codes of a transfer request by ISRC, given out when it has none: the Excel for Zvonko needs them. */
export async function ensureTransferGuts(prisma: PrismaClient, requests: CatalogTransferRequest[]): Promise<Map<string, string>> {
  return locked(prisma, async (register) => {
    const codes = new Map<string, string>();
    for (const request of requests) {
      await register.syncTransfer(request, true);
      for (const row of register.rows) if (row.transfer_id === request.id && row.isrc && !UNUSED.has(row.status)) codes.set(`${request.id}:${row.isrc}`, row.code);
    }
    return codes;
  });
}

/** «GUT200658–200697» for each request that has codes. */
export async function transferGutRanges(prisma: PrismaClient): Promise<Map<string, string>> {
  const rows = await prisma.gut_codes.findMany({ where: { transfer_id: { not: null }, status: { notIn: [...UNUSED] } }, select: { transfer_id: true, number: true } });
  const numbers = new Map<string, number[]>();
  for (const row of rows) numbers.set(row.transfer_id!, [...(numbers.get(row.transfer_id!) ?? []), row.number]);
  return new Map([...numbers].map(([id, list]) => [id, describeGuts(list)]));
}

export interface LegacyImportReport {
  codes: number;
  added: number;
  last: string | null;
  linkedCodes: number;
  linkedReleases: number;
  /** No such release on the site. */
  notOnSite: number;
  issues: Array<{ codes: string; artist: string; title: string; issue: string; releases: Array<{ id: string; details: string }> }>;
  /** Codes already in the register that now find their release. */
  relinked: number;
  /** Accepted releases of the site that no line of the sheet matched. */
  uncoded: Array<{ artist: string; title: string }>;
  /** Releases without a stage name, recognised by the title or the cabinet: worth putting right in the release. */
  byOwner: Array<{ codes: string; artist: string; title: string; owner: string; recorded: string }>;
  repeated: string[];
  unreadable: Array<{ line: number; text: string }>;
}

/** Loads the old sheet. With `apply` false only counts what would happen. Of the numbers already in the register only those still without a release are looked at again. */
export async function importLegacyGuts(prisma: PrismaClient, params: { matrix: unknown[][]; apply: boolean; actor: NonNullable<GutActor> }): Promise<LegacyImportReport> {
  const sheet = readLegacySheet(params.matrix);
  if (sheet.rows.length === 0) throw new GutError("Не нашли в файле кодов GUT. Нужна таблица с колонками «GUT», «Исполнитель», «Название релиза».");
  return locked(prisma, async (register, tx) => {
    const releases = await loadReleases(tx, ON_SITE);
    const owners = new Map((await tx.user.findMany({ where: { id: { in: [...new Set([...releases.values()].map((release) => release.userId))] } }, select: { id: true, name: true } })).map((user) => [user.id, clean(user.name)]));
    const candidates: MatchRelease[] = [...releases.values()]
      .filter((release) => mayTakeOldCode(release) && (release.tracks.length === 0 || release.tracks.some((track) => !register.ofTrack(track.id))))
      .map((release) => ({ ...register.asOption(release), owner: { id: release.userId, name: owners.get(release.userId) ?? "" },
        details: [
          release.upc ? `UPC ${clean(release.upc)}` : "без UPC",
          release.startDate ? `выход ${release.startDate.toISOString().slice(0, 10).split("-").reverse().join(".")}` : "",
          `треков: ${release.tracks.length}`,
          matchStatus(release, "approved") ? "принят" : "на модерации"
        ].filter(Boolean).join(", ")
      }));
    const known = new Map(register.rows.map((row) => [row.number, row]));
    // Untouched since the first load, or still marked for a check: a person's decision is not redone.
    const waiting = (row: Row) => row.source === "legacy" && row.status === "legacy" && !row.track_id && !row.release_id && (row.issue !== null || (Array.isArray(row.history) ? row.history.length : 0) <= 1);
    const settled = (number: number) => known.has(number) && !waiting(known.get(number)!);
    const matched = matchLegacyBlocks(legacyBlocks(sheet.rows), candidates);
    const given = new Set(matched.flatMap((match) => match.tracks.map((track) => track.id)));
    const left = candidates.map((release) => ({ ...release, tracks: release.tracks.map((track) => ({ ...track, coded: track.coded || given.has(track.id) })) }));
    // The release is not on the site: the code stays as a line, there is nothing to ask.
    const matches: LegacyMatch[] = matched.map((match) =>
      match.issue && !hasOpenRelease({ artist: match.block.artist, titles: [match.block.title] }, left) ? { ...match, issue: null } : match
    );
    const single = new Map(sheet.rows.filter((row) => row.from === row.to).map((row) => [row.from, [row.artist, row.title]]));

    let added = 0;
    let relinked = 0;
    for (const match of matches) {
      for (const [index, number] of match.block.numbers.entries()) {
        const release = match.release ? releases.get(match.release.id) : undefined;
        const track = release?.tracks.find((item) => item.id === match.tracks[index]?.id);
        const old = known.get(number);
        if (old) {
          if (!waiting(old)) continue;
          if (release && track) {
            relinked += 1;
            if (params.apply) await register.link(old, release, track, { text: "Найден релиз на сайте", by: params.actor });
          } else if (params.apply && old.issue !== null && match.issue) await register.patch(old, { issue: match.issue });
          continue;
        }
        added += 1;
        if (!params.apply) continue;
        const row = await tx.gut_codes.create({
          data: {
            number,
            code: formatGut(number),
            source: "legacy",
            status: "legacy",
            artist: match.block.artist || null,
            release_title: match.block.title || null,
            issue: match.issue,
            history: [{ at: register.now.toISOString(), by: params.actor.name, text: `Из старой таблицы: ${[match.block.artist, match.block.title].filter(Boolean).join(" — ") || "без названия"}` }],
            // The site never rewrites the old lines, only notices when somebody changes them.
            sheet_row: single.get(number) ?? undefined,
            sheet_keep: true
          }
        });
        register.rows.push(row);
        if (release && track) await register.link(row, release, track);
      }
    }
    const linked = matches.filter((match) => match.release);
    const linkedReleases = new Set(linked.map((match) => match.release));
    const open = matches.filter((match) => !match.block.numbers.every(settled));
    const numbers = matches.flatMap((match) => match.block.numbers);
    return {
      codes: numbers.length,
      added,
      last: numbers.length > 0 ? formatGut(Math.max(...numbers)) : null,
      linkedCodes: linked.reduce((sum, match) => sum + match.block.numbers.length, 0),
      linkedReleases: new Set(linked.map((match) => match.release!.id)).size,
      relinked,
      uncoded: candidates
        .filter((candidate) => matchStatus(releases.get(candidate.id)!, "approved") && !candidate.tracks.some((track) => track.coded) && !linkedReleases.has(candidate))
        .map(({ artist, title }) => ({ artist, title: clean(title) }))
        .sort((a, b) => a.title.localeCompare(b.title, "ru")),
      byOwner: linked.flatMap((match) => (match.byOwner ? [{ codes: describeGuts(match.block.numbers), artist: match.block.artist, title: match.block.title, owner: match.release!.owner?.name ?? "", recorded: match.release!.artist }] : [])),
      notOnSite: open.filter((match) => !match.release && !match.issue).reduce((sum, match) => sum + match.block.numbers.length, 0),
      issues: open.flatMap((match) => (match.issue ? [{ codes: describeGuts(match.block.numbers), artist: match.block.artist, title: match.block.title, issue: match.issue, releases: (match.options ?? []).slice(0, 5).map((option) => ({ id: option.id, details: option.details ?? option.title })) }] : [])),
      repeated: sheet.repeated.map(formatGut),
      unreadable: sheet.unreadable.slice(0, 50)
    };
  });
}

export interface GutListRow {
  number: number;
  code: string;
  source: string;
  status: GutStatus;
  releaseId: string | null;
  linked: boolean;
  freeAt: string | null;
  inZvonko: boolean;
  transferId: string | null;
  artist: string | null;
  releaseTitle: string | null;
  trackTitle: string | null;
  isrc: string | null;
  upc: string | null;
  issue: string | null;
  note: string | null;
  createdAt: string;
  history: Array<{ at: string; by: string | null; text: string }>;
}

export async function listGutCodes(prisma: PrismaClient): Promise<GutListRow[]> {
  const rows = await prisma.gut_codes.findMany({ orderBy: { number: "desc" } });
  return rows.map((row) => ({
    number: row.number,
    code: row.code,
    source: row.source,
    status: row.status as GutStatus,
    releaseId: row.release_id,
    linked: Boolean(row.track_id),
    freeAt: row.free_at?.toISOString() ?? null,
    inZvonko: row.in_zvonko,
    transferId: row.transfer_id,
    artist: row.artist,
    releaseTitle: row.release_title,
    trackTitle: row.track_title,
    isrc: row.isrc,
    upc: row.upc,
    issue: row.issue,
    note: row.note,
    createdAt: row.created_at.toISOString(),
    history: Array.isArray(row.history) ? (row.history as GutListRow["history"]) : []
  }));
}
