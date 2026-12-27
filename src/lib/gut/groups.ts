/** The register as people read it: one line per release, transfer or booking, not per track. */
import { describeGuts, nameKey, type GutStatus } from "@/lib/gut/codes";
import type { GutListRow } from "@/lib/gut/registry";

export interface GutGroup {
  key: string;
  kind: "release" | "transfer" | "reserved" | "legacy" | "free";
  status: GutStatus;
  title: string;
  artist: string;
  /** «GUT200211–200250» */
  codes: string;
  rows: GutListRow[];
  releaseId: string | null;
  /** The earliest term in the group. */
  freeAt: string | null;
  issues: string[];
}

const kindOf = (row: GutListRow): GutGroup["kind"] =>
  row.status === "free" ? "free" : row.linked ? "release" : row.transferId ? "transfer" : row.source === "manual" ? "reserved" : row.source === "legacy" ? "legacy" : "release";

/** Rows of one group share this key; numbers of the old sheet must also stand in a row. */
function keyOf(row: GutListRow, kind: GutGroup["kind"]): string {
  const names = `${nameKey(row.artist)}|${nameKey(row.releaseTitle)}`;
  if (kind === "transfer") return `transfer|${row.status}|${row.transferId}`;
  if (kind === "release" && row.releaseId) return `release|${row.status}|${row.releaseId}`;
  if (kind === "reserved") return `reserved|${row.status}|${row.history[0]?.at ?? row.createdAt}|${names}`;
  // Nameless numbers have nothing in common but the emptiness.
  return names === "|" ? `one|${row.number}` : `${kind}|${row.status}|${names}`;
}

/** Newest numbers first; inside a group in the order of tracks. */
export function groupGuts(rows: GutListRow[]): GutGroup[] {
  const sorted = [...rows].sort((a, b) => a.number - b.number);
  const open = new Map<string, { kind: GutGroup["kind"]; rows: GutListRow[] }>();
  const all: Array<{ key: string; kind: GutGroup["kind"]; rows: GutListRow[] }> = [];
  for (const row of sorted) {
    const kind = kindOf(row);
    const key = keyOf(row, kind);
    const before = open.get(key);
    const joins = before && (kind === "release" || kind === "transfer" || kind === "reserved" || before.rows[before.rows.length - 1]!.number === row.number - 1);
    if (joins) before.rows.push(row);
    else {
      const group = { key: `${key}|${row.number}`, kind, rows: [row] };
      open.set(key, group);
      all.push(group);
    }
  }
  const distinct = (values: Array<string | null>) => [...new Set(values.filter((value): value is string => Boolean(value)))];
  return all
    .map(({ key, kind, rows: own }): GutGroup => {
      const titles = distinct(own.map((row) => row.releaseTitle));
      const artists = distinct(own.map((row) => row.artist));
      return {
        key,
        kind,
        status: own[0]!.status,
        title: titles.length > 1 ? `${titles[0]} и ещё ${titles.length - 1}` : (titles[0] ?? ""),
        artist: artists.length > 2 ? `${artists[0]} и ещё ${artists.length - 1}` : artists.join(", "),
        codes: describeGuts(own.map((row) => row.number)),
        rows: own,
        releaseId: own[0]!.releaseId,
        freeAt: own.map((row) => row.freeAt).filter((value): value is string => value !== null).sort()[0] ?? null,
        issues: distinct(own.map((row) => row.issue))
      };
    })
    .sort((a, b) => b.rows[b.rows.length - 1]!.number - a.rows[a.rows.length - 1]!.number);
}

/** Whole days left until the term, never below zero. */
export function daysLeft(freeAt: string, now: number): number {
  return Math.max(0, Math.ceil((new Date(freeAt).getTime() - now) / 86_400_000));
}

export function plural(count: number, one: string, few: string, many: string): string {
  const tens = count % 100;
  const units = count % 10;
  const word = tens > 10 && tens < 20 ? many : units === 1 ? one : units > 1 && units < 5 ? few : many;
  return `${count} ${word}`;
}
