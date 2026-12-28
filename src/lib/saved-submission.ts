import { releaseSubmissionDataSchema, type ReleaseSubmissionData } from "@/lib/release-policy";

type Path = Array<string | number>;

function parentOf(root: unknown, path: Path): Record<string | number, unknown> | null {
  let node: unknown = root;
  for (const key of path.slice(0, -1)) {
    if (!node || typeof node !== "object") return null;
    node = (node as Record<string | number, unknown>)[key];
  }
  return node && typeof node === "object" ? (node as Record<string | number, unknown>) : null;
}

/** The value a required field gets when what is saved cannot be read; undefined: the field is dropped. */
function emptyValue(path: Path, expected: string | undefined): unknown {
  const key = path[path.length - 1];
  const inTrack = path[0] === "tracks" && path.length === 3;
  if (inTrack && key === "fileName") return `track-${String(Number(path[1]) + 1).padStart(2, "0")}`;
  if (path.length === 1 && key === "territoryMode") return "all";
  if (path.length === 1 && (key === "type" || key === "cover")) return null;
  if (expected === "string") return "";
  if (expected === "array") return [];
  return undefined;
}

/**
 * Release data already in the database, read without losing it. Approval and admin edits write null into
 * optional fields (the moderator's comment, a subtitle, a date), and the strict check refuses the whole
 * release for one of them: the form then opened without its authors, audio and lyrics. Only the field
 * that cannot be read is emptied here. Data coming in from a request keeps the strict check.
 */
export function readSavedSubmission(value: unknown): ReleaseSubmissionData | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const direct = releaseSubmissionDataSchema.safeParse(value);
  if (direct.success) return direct.data;

  const data = structuredClone(value) as Record<string, unknown>;
  // Nothing of the form in it: the caller builds the release from its columns instead.
  if (!Array.isArray(data.tracks) && !Array.isArray(data.persons)) return null;
  // Only track files, left by an admin's audio upload to a release that never had a form.
  if (!Array.isArray(data.persons) && typeof data.title !== "string") return null;
  const tried = new Set<string>();
  for (let round = 0; round < 12; round += 1) {
    const parsed = releaseSubmissionDataSchema.safeParse(data);
    if (parsed.success) return parsed.data;
    const handled: string[] = [];
    for (const issue of parsed.error.issues) {
      let path: Path = issue.path;
      // Already gone with the object emptied for another of its fields.
      if (handled.some((done) => `${path.join(".")}.`.startsWith(`${done}.`))) continue;
      // Emptying the field did not help: the object it belongs to cannot be read (a file without its key).
      while (path.length > 1 && tried.has(path.join("."))) path = path.slice(0, -1);
      if (path.length === 0) return null;
      const id = path.join(".");
      if (tried.has(id)) return null;
      tried.add(id);
      handled.push(id);
      const parent = parentOf(data, path);
      if (!parent) continue;
      const key = path[path.length - 1];
      const expected = path === issue.path && issue.code === "invalid_type" ? String(issue.expected) : undefined;
      const empty = emptyValue(path, expected);
      if (empty !== undefined) parent[key] = empty;
      else if (Array.isArray(parent)) parent[key as number] = {};
      else delete parent[key];
    }
  }
  return null;
}
