/**
 * Which file belongs to which track, by the file's name and folder: masters downloaded in a pile are
 * laid out over the tracks of several releases at once. Anything doubtful is left for a person.
 */
import { titleKey } from "@/lib/catalog-transfer-shared";

export interface AudioTargetTrack {
  id: string;
  releaseId: string;
  releaseTitle: string;
  artist: string;
  upc: string | null;
  index: number;
  title: string;
  subtitle: string | null;
  isrc: string | null;
  hasAudio: boolean;
}

export interface AudioMatchResult {
  /** Track id → file id. One file may serve a single and the album it is on. */
  byTrack: Record<string, string>;
  /** Files nobody claimed. */
  unmatched: string[];
  /** Files whose tracks have audio already. */
  notNeeded: string[];
}

const ISRC_IN_NAME = /(?<![A-Z0-9])([A-Z]{2})[-_ ]?([A-Z0-9]{3})[-_ ]?(\d{2})[-_ ]?(\d{5})(?!\d)/gu;
const bare = (code: string | null) => (code ?? "").replace(/\D/gu, "").replace(/^0+/u, "");
const isrcKey = (code: string | null) => (code ?? "").toUpperCase().replace(/[^A-Z0-9]/gu, "");

function findTracks(path: string, tracks: AudioTargetTrack[]): AudioTargetTrack[] {
  const parts = path.normalize("NFKC").split("/").filter(Boolean);
  const name = (parts.pop() ?? "").replace(/\.[^.]+$/u, "");

  const codes = [...path.toUpperCase().matchAll(ISRC_IN_NAME)].map((match) => match.slice(1).join(""));
  const upcs = (path.match(/\d{11,14}/gu) ?? []).map(bare);
  const byUpc = tracks.filter((track) => track.upc && upcs.includes(bare(track.upc)));

  if (codes.length > 0) {
    const same = tracks.filter((track) => codes.includes(isrcKey(track.isrc)));
    const inRelease = same.filter((track) => byUpc.includes(track));
    // The code names the recording. When we do not have it, a title that looks alike proves nothing.
    return inRelease.length > 0 ? inRelease : same;
  }

  const folder = titleKey(parts[parts.length - 1] ?? "");
  const byFolder = folder ? tracks.filter((track) => titleKey(track.releaseTitle).length > 1 && (folder === titleKey(track.releaseTitle) || folder === titleKey(`${track.artist}${track.releaseTitle}`))) : [];
  const scoped = byUpc.length > 0 ? byUpc : byFolder;
  const scope = scoped.length > 0 ? scoped : tracks;

  const number = Number(/^\s*(\d{1,3})(?=$|[\s._)-])/u.exec(name)?.[1] ?? NaN);
  const rest = name.replace(/^\s*\d{1,3}(?=[\s._)-])[\s._)-]+/u, "");
  const names = new Set(
    [name, rest].flatMap((value) => {
      const pieces = value.split(/\s+[-–—]\s+|_-_/u);
      return [value, pieces.slice(1).join(" "), pieces[pieces.length - 1]].map(titleKey);
    }).filter(Boolean)
  );
  const full = (track: AudioTargetTrack) => titleKey(`${track.title}${track.subtitle ?? ""}`);
  let found = scope.filter((track) => names.has(full(track)));
  if (found.length === 0) found = scope.filter((track) => names.has(titleKey(track.title)));
  if (found.length > 1) {
    const numbered = found.filter((track) => track.index === number);
    if (numbered.length > 0 && numbered.length < found.length && scoped.length > 0) found = numbered;
  }
  // «01.wav» in the release's own folder: only the number says which one it is.
  if (found.length === 0 && scoped.length > 0 && /^\d+$/u.test(name.trim())) found = scoped.filter((track) => track.index === number);
  const recordings = new Set(found.map((track) => isrcKey(track.isrc) || track.id));
  return recordings.size === 1 ? found : [];
}

export function matchAudioFiles(files: Array<{ id: string; path: string }>, tracks: AudioTargetTrack[]): AudioMatchResult {
  const result: AudioMatchResult = { byTrack: {}, unmatched: [], notNeeded: [] };
  for (const file of files) {
    const found = findTracks(file.path, tracks);
    const waiting = found.filter((track) => !track.hasAudio);
    const free = waiting.filter((track) => !result.byTrack[track.id]);
    if (found.length > 0 && waiting.length === 0) result.notNeeded.push(file.id);
    // The second file for a track already taken: a person decides which one is right.
    else if (free.length === 0) result.unmatched.push(file.id);
    else for (const track of free) result.byTrack[track.id] = file.id;
  }
  return result;
}
