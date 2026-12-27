/** The codes an accepted release already has (UPC, ISRC): an edit of it keeps them. */

const UPC = /^\d{12,14}$/u;
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/u;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const titleKey = (value: unknown) => text(value).toLocaleLowerCase("ru-RU").replace(/\s+/gu, " ");

/** A stored code in the form the check accepts, or an empty string: a broken one must not block sending. */
export function readUpc(value: unknown): string {
  const code = text(value);
  return UPC.test(code) ? code : "";
}

export function readIsrc(value: unknown): string {
  const code = text(value).replace(/[\s-]/gu, "").toUpperCase();
  return ISRC.test(code) ? code : "";
}

interface CodedTrack {
  title?: string | null;
  isrc?: string | null;
}

/**
 * ISRC for every track of a release saved with the codes its database rows got at acceptance.
 * Both lists describe the same release: an only title match first, then the same place.
 */
export function storedIsrcs(tracks: ReadonlyArray<CodedTrack>, stored: ReadonlyArray<CodedTrack>): string[] {
  return tracks.map((track, index) => {
    const key = titleKey(track.title);
    const sameTitle = key ? stored.filter((item) => titleKey(item.title) === key) : [];
    const twins = tracks.filter((item) => titleKey(item.title) === key).length;
    const match = sameTitle.length === 1 && twins === 1 ? sameTitle[0] : stored.length === tracks.length ? stored[index] : undefined;
    return readIsrc(match?.isrc);
  });
}

/** The saved form data of an accepted release with the ISRC of its rows, to compare an edit with. */
export function withStoredIsrcs(submission: unknown, stored: ReadonlyArray<CodedTrack>): unknown {
  if (!submission || typeof submission !== "object" || Array.isArray(submission)) return submission;
  const tracks = (submission as { tracks?: unknown }).tracks;
  if (!Array.isArray(tracks)) return submission;
  const rows = tracks.map((track) => (track && typeof track === "object" ? (track as CodedTrack) : {}));
  const codes = storedIsrcs(rows, stored);
  return { ...submission, tracks: tracks.map((track, index) => (codes[index] ? { ...track, isrc: codes[index] } : track)) };
}

interface SeedLike {
  upc?: string;
  tracks?: Array<{ audioUpload?: { storageKey?: string | null } | null; meta: { title: string; isrc: string } }>;
}

/** An edit started before codes were carried over gets them from the original; a new recording gets none. */
export function fillCodesFromOriginal<T extends SeedLike>(copy: T, original: SeedLike): T {
  const source = original.tracks ?? [];
  const only = (matches: typeof source) => (matches.length === 1 ? matches[0] : undefined);
  return {
    ...copy,
    upc: copy.upc || original.upc || "",
    tracks: copy.tracks?.map((track) => {
      if (track.meta.isrc.trim()) return track;
      const file = track.audioUpload?.storageKey;
      const match =
        only(file ? source.filter((item) => item.audioUpload?.storageKey === file) : []) ??
        only(source.filter((item) => titleKey(item.meta.title) && titleKey(item.meta.title) === titleKey(track.meta.title)));
      const isrc = match?.meta.isrc ?? "";
      const taken = copy.tracks?.some((item) => item !== track && readIsrc(item.meta.isrc) === isrc);
      return isrc && !taken ? { ...track, meta: { ...track.meta, isrc } } : track;
    })
  };
}
