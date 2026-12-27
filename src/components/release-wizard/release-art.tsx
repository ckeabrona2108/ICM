"use client";

import * as React from "react";
import { Disc3, UserRound } from "lucide-react";

import { buildCoverImageSrcCandidates } from "@/lib/image-src";
import { cn } from "@/lib/utils";

import { useWizard, type PersonRole } from "./wizard-context";

/** The first cover address that opens: a file just picked, or one of the stored copies. */
export function useReleaseCoverSrc(cover: string | null | undefined) {
  const [index, setIndex] = React.useState(0);
  const candidates = React.useMemo(() => buildCoverImageSrcCandidates(cover ?? null), [cover]);
  React.useEffect(() => setIndex(0), [cover, candidates.length]);
  const local = cover && (cover.startsWith("data:image/") || cover.startsWith("blob:")) ? cover : null;
  const src = local ?? candidates[index] ?? null;
  const [failed, setFailed] = React.useState<string | null>(null);
  const onError = React.useCallback(() => {
    if (local) setFailed(local);
    else setIndex((value) => value + 1);
  }, [local]);
  // A picture that failed before the page woke up never fires onError.
  const ref = React.useCallback(
    (img: HTMLImageElement | null) => {
      if (src && img && img.complete && img.naturalWidth === 0) onError();
    },
    [src, onError]
  );
  return { src: src === failed ? null : src, onError, ref };
}

/** Small release cover for headers and track rows. */
export function ReleaseCoverThumb({ className }: { className?: string }) {
  const { data } = useWizard();
  const { src, onError, ref } = useReleaseCoverSrc(data.cover);
  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden rounded-lg bg-white/[0.06] text-white/40", className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- blob: and data: previews
        <img ref={ref} src={src} alt="" onError={onError} className="h-full w-full object-cover outline outline-1 -outline-offset-1 outline-white/10" />
      ) : (
        <Disc3 className="h-1/2 w-1/2" strokeWidth={1.5} aria-hidden />
      )}
    </span>
  );
}

type PersonLike = Pick<PersonRole, "name" | "role" | "platformProfiles">;

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase("ru-RU") === b.trim().toLocaleLowerCase("ru-RU");

/** In a track: the card chosen for this artist on the release, until the track has its own choice. */
export function artistWithReleaseChoice(person: PersonRole, releasePersons: PersonRole[]): PersonRole {
  if (person.platformProfiles?.length || person.isNewArtist || !person.name.trim()) return person;
  const same = releasePersons.find((other) => sameName(other.name, person.name) && (other.platformProfiles?.length || other.isNewArtist));
  return same ? { ...person, platformProfiles: same.platformProfiles, isNewArtist: same.isNewArtist } : person;
}

/** The photo from the chosen platform profiles, the first one that has it. */
export function personPhoto(person: PersonLike, others: PersonLike[] = []): string | null {
  const own = [person, ...others.filter((other) => person.name.trim() && sameName(other.name, person.name))];
  return own.flatMap((item) => item.platformProfiles ?? []).find((profile) => profile.imageUrl)?.imageUrl ?? null;
}

export function PersonAvatar({ src, className }: { src: string | null; className?: string }) {
  const [broken, setBroken] = React.useState<string | null>(null);
  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden rounded-full bg-white/[0.07] text-white/45", className)}>
      {src && broken !== src ? (
        // eslint-disable-next-line @next/next/no-img-element -- photos live on the platforms' own hosts
        <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(src)} className="h-full w-full object-cover outline outline-1 -outline-offset-1 outline-white/10" />
      ) : (
        <UserRound className="h-1/2 w-1/2" strokeWidth={1.6} aria-hidden />
      )}
    </span>
  );
}

/** Avatar, name and role in one line. */
export function PersonChip({ person, others }: { person: PersonLike; others?: PersonLike[] }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <PersonAvatar src={personPhoto(person, others)} className="size-10" />
      <div className="min-w-0">
        <p className="truncate text-[14px] font-medium text-white">{person.name || "—"}</p>
        <p className="truncate text-[12.5px] text-white/55">{person.role || "Роль не указана"}</p>
      </div>
    </div>
  );
}
