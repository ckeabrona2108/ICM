"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Check, Copy, Link2, Loader2, Pencil, Search, Split, Upload, Users, X } from "lucide-react";

import { PartnerCoverImage } from "@/components/dashboard/partner-cover-image";
import { cn } from "@/lib/utils";

async function post(body: Record<string, unknown>): Promise<{ url?: string; error?: string }> {
  const response = await fetch("/api/partner/artists", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = (await response.json().catch(() => null)) as { url?: string; error?: string } | null;
  if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить.");
  return payload ?? {};
}

const ghostButton =
  "inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-[13.5px] font-semibold text-white/85 transition hover:text-white disabled:opacity-60";

const numberFormat = new Intl.NumberFormat("ru-RU");

export interface ArtistTile {
  key: string;
  name: string;
  photoUrl: string | null;
  released: number;
  onModeration: number;
  streams30d: number;
  streamsChangePercent: number | null;
}

function plural(count: number, one: string, few: string, many: string) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function ChangeBadge({ value }: { value: number | null }) {
  if (value === null) return null;
  const up = value >= 0;
  return (
    <span className={up ? "text-emerald-300" : "text-rose-300"}>
      {up ? "↑" : "↓"} {Math.abs(Math.round(value))}%
    </span>
  );
}

/** The label's artists as tiles, with a search and a sort. */
export function PartnerArtistsGrid({ artists }: { artists: ArtistTile[] }) {
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<"streams" | "releases" | "name">("streams");
  const shown = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = needle ? artists.filter((artist) => artist.name.toLowerCase().includes(needle)) : [...artists];
    if (sort === "releases") list.sort((a, b) => b.released - a.released || b.streams30d - a.streams30d);
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    return list;
  }, [artists, query, sort]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Найти артиста"
            className="h-11 w-full rounded-xl border border-white/[0.1] bg-black/25 pl-10 pr-3.5 text-[14px] text-white outline-none placeholder:text-white/30 focus:border-[var(--ux-accent)]"
          />
        </label>
        <div className="flex rounded-xl border border-white/[0.1] bg-black/20 p-1">
          {(
            [
              ["streams", "Прослушивания"],
              ["releases", "Релизы"],
              ["name", "По имени"]
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setSort(value)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition",
                sort === value ? "bg-white/[0.1] text-white" : "text-white/50 hover:text-white"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="rounded-2xl border border-white/[0.06] bg-black/15 px-4 py-5 text-[14px] text-white/55">Никого не нашли.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((artist) => (
            <a
              key={artist.key}
              href={`/dashboard/partner/artists/${encodeURIComponent(artist.key)}`}
              className="group rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3 transition hover:border-white/[0.15] hover:bg-white/[0.05]"
            >
              <PartnerCoverImage url={artist.photoUrl} className="aspect-square w-full rounded-xl" />
              <p className="mt-2.5 truncate text-[14.5px] font-semibold text-white">{artist.name}</p>
              <p className="mt-0.5 text-[12.5px] text-white/50">
                {artist.released} {plural(artist.released, "релиз", "релиза", "релизов")}
                {artist.onModeration > 0 ? <span className="text-sky-300"> · {artist.onModeration} на модерации</span> : null}
              </p>
              <p className="mt-1 text-[12.5px] text-white/70">
                {numberFormat.format(artist.streams30d)} за 30 дней <ChangeBadge value={artist.streamsChangePercent} />
              </p>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/** "Похоже, это один артист": merges the second into the first. */
export function MergeSuggestion({ keys, names }: { keys: [string, string]; names: [string, string] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300/20 bg-amber-400/[0.07] px-4 py-3 text-[13.5px] text-amber-100">
      <Users className="h-4 w-4 shrink-0 text-amber-300" />
      <span className="min-w-0 flex-1">
        Похоже, это один артист: «{names[0]}» и «{names[1]}».
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          void post({ action: "merge", from: keys[1], into: keys[0] })
            .then(() => router.refresh())
            .catch((reason: Error) => setError(reason.message))
            .finally(() => setBusy(false));
        }}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-300/90 px-3.5 text-[13px] font-semibold text-black/85 hover:bg-amber-300 disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        Объединить
      </button>
      {error ? <span className="w-full text-rose-300">{error}</span> : null}
    </div>
  );
}

/** Merge this artist into another one, chosen from the list. */
export function MergeIntoPicker({ artistKey, others }: { artistKey: string; others: Array<{ key: string; name: string }> }) {
  const router = useRouter();
  const [into, setInto] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  if (others.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={into}
        onChange={(event) => setInto(event.target.value)}
        className="h-10 rounded-xl border border-white/[0.1] bg-black/25 px-3 text-[13.5px] text-white outline-none"
      >
        <option value="">Это тот же артист, что и…</option>
        {others.map((other) => (
          <option key={other.key} value={other.key}>
            {other.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={!into || busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          void post({ action: "merge", from: artistKey, into })
            .then(() => router.push(`/dashboard/partner/artists/${encodeURIComponent(into)}`))
            .catch((reason: Error) => setError(reason.message))
            .finally(() => setBusy(false));
        }}
        className={ghostButton}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
        Объединить
      </button>
      {error ? <span className="text-[13px] text-rose-300">{error}</span> : null}
    </div>
  );
}

export function UnmergeButton({ artistKey }: { artistKey: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void post({ action: "unmerge", key: artistKey })
          .then(() => router.refresh())
          .finally(() => setBusy(false));
      }}
      className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-white/50 hover:text-white"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Split className="h-3.5 w-3.5" />}
      Разъединить
    </button>
  );
}

/** Name and photo the label shows for the artist. */
export function ArtistProfileEditor({
  artistKey,
  name,
  photoUrl,
  hasOwnPhoto
}: {
  artistKey: string;
  name: string;
  photoUrl: string | null;
  hasOwnPhoto: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState(name);
  const [photo, setPhoto] = React.useState<string | null>(hasOwnPhoto ? photoUrl : null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={ghostButton}>
        <Pencil className="h-4 w-4" />
        Имя и фото
      </button>
    );
  }

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/partner/artists", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!response.ok || !payload?.url) throw new Error(payload?.error ?? "Не удалось загрузить фото.");
      setPhoto(payload.url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить фото.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full rounded-2xl border border-white/[0.08] bg-black/20 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <PartnerCoverImage url={photo ?? photoUrl} className="h-14 w-14 rounded-full" />
        <input
          value={value}
          maxLength={60}
          onChange={(event) => setValue(event.target.value)}
          className="h-11 min-w-[180px] flex-1 rounded-xl border border-white/[0.1] bg-black/25 px-3.5 text-[14px] text-white outline-none focus:border-[var(--ux-accent)]"
        />
        <label className={cn(ghostButton, "cursor-pointer", busy && "pointer-events-none opacity-60")}>
          <Upload className="h-4 w-4" />
          Фото
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            void post({ action: "profile", key: artistKey, name: value, photoUrl: photo ?? "" })
              .then(() => {
                setOpen(false);
                router.refresh();
              })
              .catch((reason: Error) => setError(reason.message))
              .finally(() => setBusy(false));
          }}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--ux-accent)] px-4 text-[13.5px] font-semibold text-white hover:brightness-110 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Сохранить
        </button>
        {photo ? (
          <button type="button" onClick={() => setPhoto(null)} className="text-[13px] text-white/50 hover:text-white">
            Убрать фото
          </button>
        ) : null}
        <button type="button" onClick={() => setOpen(false)} className="ml-auto text-[13px] text-white/50 hover:text-white">
          Отмена
        </button>
      </div>
      {error ? <p className="mt-2 text-[13px] text-rose-300">{error}</p> : null}
    </div>
  );
}

/** «Поделиться с артистом»: makes the private summary link, copies it, or revokes it. */
export function ArtistShareControl({ artistKey, initialUrl }: { artistKey: string; initialUrl: string | null }) {
  const [url, setUrl] = React.useState(initialUrl);
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const copy = (value: string) =>
    navigator.clipboard
      ?.writeText(value)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => undefined);

  if (!url) {
    return (
      <div className="flex flex-col items-start gap-1">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            void post({ action: "share", key: artistKey })
              .then((payload) => {
                if (payload.url) {
                  setUrl(payload.url);
                  void copy(payload.url);
                }
              })
              .catch((reason: Error) => setError(reason.message))
              .finally(() => setBusy(false));
          }}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--ux-accent)] px-4 text-[13.5px] font-semibold text-white hover:brightness-110 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
          Поделиться с артистом
        </button>
        {error ? <span className="text-[12.5px] text-rose-300">{error}</span> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="max-w-[280px] truncate rounded-xl border border-white/[0.08] bg-black/25 px-3 py-2 font-mono text-[12px] text-white/75">
        {url.replace(/^https:\/\//u, "")}
      </span>
      <button type="button" onClick={() => void copy(url)} className={ghostButton}>
        {copied ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
        {copied ? "Скопировано" : "Скопировать"}
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label="Отозвать ссылку"
        title="Отозвать ссылку: она перестанет открываться"
        onClick={() => {
          setBusy(true);
          void post({ action: "revoke", key: artistKey })
            .then(() => setUrl(null))
            .finally(() => setBusy(false));
        }}
        className="grid h-10 w-10 place-items-center rounded-xl border border-white/[0.1] text-white/50 hover:text-rose-300"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
      </button>
    </div>
  );
}
