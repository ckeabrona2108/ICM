import { withPersonGroups } from "@/lib/person-groups";
import type { TrackFile, TrackMeta } from "@/components/release-wizard/wizard-context";

/** One press in a track copies one thing to every other track of the release. */
export type TrackCopyItem = { role: string } | "copyright" | "params" | "version" | "language";

export const TRACK_COPY_ROLES = [
  { role: "Исполнитель", label: "Исполнителей" },
  { role: "Соисполнитель", label: "Соисполнителей" },
  { role: "feat.", label: "feat." },
  { role: "Автор музыки", label: "Авторов музыки" },
  { role: "Автор слов", label: "Авторов слов" },
  { role: "Remixer", label: "Remixer" },
  { role: "Продюсер", label: "Продюсеров" }
] as const;

const norm = (value: string) => value.trim().toLowerCase();

export function hasTrackRole(meta: TrackMeta, role: string): boolean {
  return meta.trackPersons.some((person) => person.name.trim() && norm(person.role) === norm(role));
}

/** Focus and Instant Gratification marks have a limit per release, so they stay with their track. */
function copiedFields(source: TrackMeta, item: Exclude<TrackCopyItem, { role: string }>): Partial<TrackMeta> {
  switch (item) {
    case "copyright":
      return { copyrightPct: source.copyrightPct };
    case "params":
      return { previewStart: source.previewStart };
    case "language":
      return { metadataLanguage: source.metadataLanguage };
    case "version":
      return {
        versionExplicit: source.versionExplicit,
        versionLive: source.versionLive,
        versionCover: source.versionCover,
        versionRemix: source.versionRemix,
        versionInstrumental: source.versionInstrumental,
        versionDrugReference: source.versionDrugReference
      };
  }
}

/** Copied people replace the same role in the other tracks; people in other roles stay. */
export function copyToOtherTracks(tracks: TrackFile[], sourceId: string, item: TrackCopyItem): TrackFile[] {
  const source = tracks.find((track) => track.id === sourceId)?.meta;
  if (!source) return tracks;
  if (typeof item === "string") {
    const fields = copiedFields(source, item);
    return tracks.map((track) => (track.id === sourceId ? track : { ...track, meta: { ...track.meta, ...fields } }));
  }
  const role = norm(item.role);
  const people = source.trackPersons.filter((person) => person.name.trim() && norm(person.role) === role);
  if (people.length === 0) return tracks;
  return tracks.map((track) => {
    if (track.id === sourceId) return track;
    const kept = track.meta.trackPersons.filter((person) => person.name.trim() && norm(person.role) !== role);
    const copies = people.map((person) => ({ ...person, id: crypto.randomUUID(), groupId: undefined }));
    return { ...track, meta: { ...track.meta, trackPersons: withPersonGroups([...copies, ...kept]) } };
  });
}
