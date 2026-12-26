/**
 * One person with several roles. Releases store a row per person and role (stores, moderation, reports
 * and the API read them that way); the form shows those rows as one line. The group id lives in the
 * form only and is never sent.
 */
export interface PersonRow {
  id: string;
  name: string;
  role: string;
  groupId?: string;
}

export interface PersonGroup<T extends PersonRow> {
  key: string;
  name: string;
  roles: string[];
  /** The first row: its photo, platform profiles and id stand for the person. */
  lead: T;
}

const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/gu, " ");
const keyOf = (row: PersonRow) => row.groupId ?? row.id;

/** Rows of the same name become one line; a row without a name stays on its own. */
export function withPersonGroups<T extends PersonRow>(rows: readonly T[]): T[] {
  const byName = new Map<string, string>();
  return rows.map((row) => {
    const name = norm(row.name);
    if (!name) return { ...row, groupId: keyOf(row) };
    const groupId = byName.get(name) ?? keyOf(row);
    byName.set(name, groupId);
    return { ...row, groupId };
  });
}

export function groupPersonRows<T extends PersonRow>(rows: readonly T[]): PersonGroup<T>[] {
  const groups = new Map<string, PersonGroup<T>>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key) ?? { key, name: row.name, roles: [], lead: row };
    if (row.role.trim() && !group.roles.some((role) => norm(role) === norm(row.role))) group.roles.push(row.role);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function patchPersonGroup<T extends PersonRow>(rows: readonly T[], key: string, patch: Partial<T>): T[] {
  return rows.map((row) => (keyOf(row) === key ? { ...row, ...patch } : row));
}

export function removePersonGroup<T extends PersonRow>(rows: readonly T[], key: string): T[] {
  return rows.filter((row) => keyOf(row) !== key);
}

/** Rows of the kept roles stay as they are, new roles are added after them; with no role one empty row stays. */
export function setPersonGroupRoles<T extends PersonRow>(rows: readonly T[], key: string, roles: readonly string[], createId: () => string): T[] {
  const own = rows.filter((row) => keyOf(row) === key);
  if (own.length === 0) return [...rows];
  const lead = own[0];
  const next = (roles.length ? roles : [""]).map((role) => {
    const existing = own.find((row) => row.role.trim() && norm(row.role) === norm(role));
    if (existing) return { ...existing, groupId: key };
    return { ...lead, id: createId(), role, groupId: key };
  });
  const at = rows.findIndex((row) => keyOf(row) === key);
  const others = rows.filter((row) => keyOf(row) !== key);
  const before = rows.slice(0, at).filter((row) => keyOf(row) !== key).length;
  return [...others.slice(0, before), ...next, ...others.slice(before)];
}

const AUTHOR = /автор/iu;

/** Stores want a legal first and last name for authors, not a stage name. */
export function authorNeedsLegalName(group: { name: string; roles: readonly string[] }): boolean {
  return Boolean(group.name.trim()) && group.roles.some((role) => AUTHOR.test(role)) && group.name.trim().split(/\s+/u).length < 2;
}
