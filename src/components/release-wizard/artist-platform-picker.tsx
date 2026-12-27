"use client";

import * as React from "react";
import { Check, Loader2, X } from "lucide-react";

import { withCurrentPhotos } from "@/lib/artist-photo";

import { PersonAvatar } from "./release-art";
import type { PersonPlatformProfile, PersonRole } from "./wizard-context";

const PERFORMER_ROLES = new Set(["исполнитель", "feat.", "remixer", "соисполнитель"]);

interface PlatformProfile {
  platform: string;
  externalId: string;
  name: string;
  url: string;
  imageUrl: string | null;
}

interface ArtistEntry {
  key: string;
  name: string;
  imageUrl: string | null;
  hint: string | null;
  latestRelease: string | null;
  profiles: PlatformProfile[];
}

interface SearchResult {
  known: PlatformProfile[];
  artists: ArtistEntry[];
}

export function isPerformerRole(role: string): boolean {
  return PERFORMER_ROLES.has(role.trim().toLowerCase());
}

const PLATFORM_NAMES: Record<string, string> = {
  yandex: "Яндекс Музыка",
  yandex_music: "Яндекс Музыка",
  vk: "VK Музыка",
  vk_music: "VK Музыка",
  apple: "Apple Music",
  apple_music: "Apple Music",
  itunes: "Apple Music",
  spotify: "Spotify",
  deezer: "Deezer",
  tidal: "TIDAL",
  youtube_music: "YouTube Music",
  zvuk: "Звук"
};

function platformNames(profiles: PersonPlatformProfile[]): string {
  return [...new Set(profiles.map((profile) => PLATFORM_NAMES[profile.platform.toLowerCase()] ?? profile.platform))].join(", ");
}

function toPicked(profile: PlatformProfile): PersonPlatformProfile {
  return {
    platform: profile.platform,
    externalId: profile.externalId,
    name: profile.name,
    url: profile.url,
    imageUrl: profile.imageUrl
  };
}

const searches = new Map<string, Promise<SearchResult>>();

/** The same artist stands in many tracks: one search per name while the page is open. */
function searchArtist(name: string): Promise<SearchResult> {
  const key = name.toLocaleLowerCase("ru-RU");
  const running = searches.get(key);
  if (running) return running;
  const search = fetch(`/api/platform-links/artist-search?name=${encodeURIComponent(name)}`, { cache: "no-store" }).then(async (response) => {
    if (!response.ok) throw new Error("search failed");
    return (await response.json()) as SearchResult;
  });
  searches.set(key, search);
  search.catch(() => searches.delete(key));
  return search;
}

/**
 * Under a performer name in the wizard: the artist found on platforms as one card, "Это он" picks all of
 * its profiles at once. They go with the release, so links are found by this artist and not a namesake.
 */
export function ArtistPlatformPicker({
  person,
  roles = [person.role],
  onChange
}: {
  person: PersonRole;
  /** All roles of this person: one performing role is enough to look for the artist. */
  roles?: string[];
  onChange: (patch: Pick<PersonRole, "platformProfiles" | "isNewArtist">) => void;
}) {
  const name = person.name.trim();
  const picked = React.useMemo(() => person.platformProfiles ?? [], [person.platformProfiles]);
  const [result, setResult] = React.useState<SearchResult | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [showOthers, setShowOthers] = React.useState(false);
  // While no role is ticked the artist is looked up too: the name is usually typed first.
  const searched = roles.every((role) => !role.trim()) || roles.some(isPerformerRole);
  const autoAppliedFor = React.useRef<string | null>(null);

  React.useEffect(() => {
    setResult(null);
    setFailed(false);
    setShowOthers(false);
    if (name.length < 2 || !searched) return;
    let current = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      searchArtist(name)
        .then((found) => current && setResult(found))
        .catch(() => current && setFailed(true))
        .finally(() => current && setLoading(false));
    }, 700);
    return () => {
      current = false;
      window.clearTimeout(timer);
      setLoading(false);
    };
  }, [name, searched]);

  // The cabinet already knows this artist from earlier releases: use those profiles right away.
  React.useEffect(() => {
    if (!result || result.known.length === 0 || picked.length > 0 || person.isNewArtist) return;
    if (autoAppliedFor.current === name) return;
    autoAppliedFor.current = name;
    onChange({ platformProfiles: result.known.map(toPicked), isNewArtist: false });
  }, [result, picked.length, person.isNewArtist, name, onChange]);

  // The saved photo grows old: the one the artist has on the platforms now takes its place by itself.
  React.useEffect(() => {
    if (!result || picked.length === 0) return;
    const now = withCurrentPhotos(picked, [...result.known, ...result.artists.flatMap((artist) => artist.profiles)]);
    if (now !== picked) onChange({ platformProfiles: now, isNewArtist: false });
  }, [result, picked, onChange]);

  if (!searched || name.length < 2) return null;

  if (person.isNewArtist) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-[13px] text-white/70">
        <span>{name} — новый артист. Профили на площадках привяжутся сами после выхода релиза.</span>
        <button type="button" onClick={() => onChange({ platformProfiles: [], isNewArtist: false })} className="text-white/60 hover:text-white">
          Отменить
        </button>
      </div>
    );
  }

  if (picked.length > 0 && !showOthers) {
    const fromCabinet = Boolean(result?.known.length) &&
      picked.every((profile) => result!.known.some((known) => known.externalId === profile.externalId));
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-[13px]">
        <p className="flex min-w-0 items-center gap-1.5 text-white/60">
          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
          {fromCabinet ? "Ваш артист из прошлых релизов" : "Профиль найден"}: {platformNames(picked)}
        </p>
        <button
          type="button"
          onClick={() => setShowOthers(true)}
          className="text-[#c4b5fd] transition-colors hover:text-white"
        >
          Это другой артист
        </button>
      </div>
    );
  }

  const artists = result?.artists ?? [];
  return (
    <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.02]">
      {loading ? (
        <p className="flex items-center gap-2 px-4 py-3 text-[13px] text-white/60">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Ищем «{name}» на площадках…
        </p>
      ) : failed ? (
        <p className="px-4 py-3 text-[13px] text-white/60">Поиск на площадках сейчас недоступен — ссылки можно будет вставить после выхода.</p>
      ) : result && artists.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-white/60">На площадках не нашли артиста «{name}».</p>
      ) : artists.length > 0 ? (
        <>
          <p className="px-4 pb-1 pt-3 text-[12px] text-white/60">Это он? Выберите артиста — по нему найдём ссылки после выхода</p>
          <ul className="divide-y divide-white/[0.05]">
            {artists.map((artist) => (
              <li key={artist.key}>
                <button
                  type="button"
                  onClick={() => {
                    setShowOthers(false);
                    onChange({ platformProfiles: artist.profiles.map(toPicked), isNewArtist: false });
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-white/[0.04]"
                >
                  <PersonAvatar src={artist.imageUrl} className="size-11" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] text-white">{artist.name}</span>
                    <span className="block truncate text-[12px] text-white/60">
                      {[artist.hint, artist.latestRelease ? `последний: ${artist.latestRelease}` : null].filter(Boolean).join(" · ") || " "}
                    </span>
                  </span>
                  <span className="hidden h-8 shrink-0 items-center gap-1 rounded-[10px] bg-white/[0.1] px-3 text-[13px] font-medium text-white sm:inline-flex">
                    <Check className="h-3.5 w-3.5" /> Это он
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <div className="flex items-center justify-between gap-2 border-t border-white/[0.05] px-4 py-2.5">
        <button
          type="button"
          onClick={() => {
            setShowOthers(false);
            onChange({ platformProfiles: [], isNewArtist: true });
          }}
          className="rounded-[10px] border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-[12.5px] font-medium text-white/85 transition hover:border-white/[0.2] hover:bg-white/[0.09] hover:text-white"
        >
          Новый артист, первый релиз
        </button>
        {showOthers ? (
          <button type="button" onClick={() => setShowOthers(false)} className="inline-flex items-center gap-1 text-[12.5px] text-white/60 hover:text-white">
            <X className="h-3 w-3" /> Оставить выбранного
          </button>
        ) : null}
      </div>
    </div>
  );
}
