import {
  TRANSFER_LANGUAGES,
  TRANSFER_NO_CLIP,
  TRANSFER_TERRITORIES,
  cleanReleaseDate,
  guessReleaseType,
  ruDate,
  type CatalogTransferRelease,
  type CatalogTransferTrack
} from "@/lib/catalog-transfer-shared";

type RightsField = "copyrightShare" | "relatedShare" | "copyrightTotal" | "relatedTotal" | "year" | "rightsStart";
/** Form state keeps every value as text so half-typed numbers don't jump. */
export type TrackDraft = Omit<CatalogTransferTrack, RightsField> & Record<RightsField, string>;
export type ReleaseDraft = Omit<CatalogTransferRelease, "tracks" | "boundReleaseId"> & { key: string; tracks: Array<TrackDraft & { key: string }> };

let seq = 0;
export const nextKey = () => `k${(seq += 1)}`;

/** A blank track with what is usually the same as the release's and the previous track's. */
export function emptyTrack(producer: string, release?: ReleaseDraft): TrackDraft & { key: string } {
  const last = release?.tracks[release.tracks.length - 1];
  const date = cleanReleaseDate(release?.releaseDate);
  return {
    key: nextKey(),
    isrc: "",
    title: "",
    artist: release?.artist ?? "",
    producer: last?.producer || producer,
    language: last?.language || TRANSFER_LANGUAGES[0],
    clip: TRANSFER_NO_CLIP,
    hasLyrics: last?.hasLyrics ?? false,
    code: "",
    musicAuthors: "",
    lyricsAuthors: "",
    explicit: false,
    copyrightShare: "100",
    relatedShare: "100",
    copyrightTotal: "100",
    relatedTotal: "100",
    year: date.slice(0, 4),
    rightsStart: date
  };
}

export function emptyRelease(producer: string): ReleaseDraft {
  return {
    key: nextKey(),
    upc: "",
    title: "",
    artist: "",
    type: "Single",
    genre: "",
    subgenre: "",
    imprint: "",
    territories: TRANSFER_TERRITORIES,
    releaseDate: "",
    tracks: [emptyTrack(producer)]
  };
}

/** The next release starts with what the previous one had: usually the same artist, genre and label. */
export function likeRelease(release: ReleaseDraft, before: ReleaseDraft): ReleaseDraft {
  return withArtist({ ...release, genre: before.genre, subgenre: before.subgenre, imprint: before.imprint, territories: before.territories }, before.artist);
}

/** Tracks follow the release's artist until they get their own. */
export function withArtist(release: ReleaseDraft, artist: string): ReleaseDraft {
  return { ...release, artist, tracks: release.tracks.map((track) => (!track.artist || track.artist === release.artist ? { ...track, artist } : track)) };
}

/** The year and the start of the rights follow the release date until the artist changes them. */
export function withDate(release: ReleaseDraft, releaseDate: string): ReleaseDraft {
  const old = cleanReleaseDate(release.releaseDate);
  const date = cleanReleaseDate(releaseDate);
  return {
    ...release,
    releaseDate,
    tracks: release.tracks.map((track) => ({
      ...track,
      year: !track.year || track.year === old.slice(0, 4) ? date.slice(0, 4) : track.year,
      rightsStart: !track.rightsStart || track.rightsStart === old ? date : track.rightsStart
    }))
  };
}

/** Saved drafts and old requests may lack fields that were added later. */
export function restoreDraft(release: ReleaseDraft, producer: string): ReleaseDraft {
  const blank = emptyTrack(producer, { ...release, tracks: [] });
  return {
    ...release,
    key: nextKey(),
    tracks: release.tracks.map((track) => ({ ...blank, ...track, key: nextKey(), artist: track.artist || release.artist, year: track.year || blank.year, rightsStart: track.rightsStart || blank.rightsStart }))
  };
}

export function toDraft(release: CatalogTransferRelease, producer: string): ReleaseDraft {
  const number = (value: number | null | undefined, empty: string) => (value === null || value === undefined || Number.isNaN(value) ? empty : String(value));
  return restoreDraft(
    {
      ...release,
      key: "",
      releaseDate: /^\d{4}-\d{2}-\d{2}$/u.test(release.releaseDate) ? ruDate(release.releaseDate) : release.releaseDate,
      tracks: release.tracks.map((track) => ({
        ...track,
        key: "",
        producer: track.producer || producer,
        copyrightShare: number(track.copyrightShare, "100"),
        relatedShare: number(track.relatedShare, "100"),
        copyrightTotal: number(track.copyrightTotal, "100"),
        relatedTotal: number(track.relatedTotal, "100"),
        year: number(track.year, ""),
        rightsStart: track.rightsStart ?? ""
      }))
    },
    producer
  );
}

export function plural(n: number, one: string, few: string, many: string) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** One more track; the type follows the number of tracks until the artist picks another one. */
export function withTracks(release: ReleaseDraft, tracks: ReleaseDraft["tracks"]): ReleaseDraft {
  const auto = release.type === guessReleaseType(release.tracks.length);
  return { ...release, tracks, type: auto ? guessReleaseType(tracks.length) : release.type };
}
