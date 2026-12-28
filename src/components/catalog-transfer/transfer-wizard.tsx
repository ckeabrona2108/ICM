"use client";

import * as React from "react";
import { ArrowLeft, ChevronRight, ClipboardPaste, Copy, Download, Loader2, Minus, Plus, X } from "lucide-react";

import { ctaClass } from "@/components/ui/cta";
import { DateField } from "@/components/ui/date-field";
import { subgenresOf } from "@/lib/genres";
import {
  PREVIOUS_DISTRIBUTORS,
  TRANSFER_IMPRINT,
  TRANSFER_MAX_ARTIST_LINKS,
  TRANSFER_MAX_RELEASES,
  TRANSFER_MAX_TRACKS_PER_RELEASE,
  cleanReleaseDate,
  pastedTextToRows,
  rowsToTransferReleases,
  isTransferPending,
  validateTransferDraft,
  type CatalogTransferRelease,
  type CatalogTransferRequest,
  type SheetImport,
  type TransferArtistLinks,
  type TransferHintField
} from "@/lib/catalog-transfer-shared";
import { cn } from "@/lib/utils";

import { TransferContractDialog } from "./transfer-contract-dialog";
import { TransferCell } from "./transfer-cell";
import { CountriesQuestion } from "./transfer-countries";
import { emptyRelease, emptyTrack, likeRelease, plural, restoreDraft, toDraft, withArtist, withDate, withTracks, type ReleaseDraft, type TrackDraft } from "./transfer-draft";
import { NamesQuestion, splitNames, NO_LYRICS } from "./transfer-names";
import { TransferSheetView } from "./transfer-sheet-view";
import { Card, Choice, FieldError, Heading, INPUT, LINK, Reveal, SheetStack } from "./transfer-ui";

type Screen = { kind: "from" } | { kind: "count" } | { kind: "release"; r: number } | { kind: "track"; r: number; t: number } | { kind: "review" };

/** Releases shown at once on the last screen. */
const PAGE = 20;
/** The old screen fades out before the next one comes in: .icm-step[data-leaving] in globals.css. */
const LEAVE_MS = 130;
const DRAFT_KEY = "icm:catalog-transfer-draft";

interface SavedDraft {
  /** Whose draft it is: another artist may sign in in the same browser. */
  owner: string;
  distributor: string;
  otherDistributor: string;
  releases: ReleaseDraft[];
  links: TransferArtistLinks[];
  screen: Screen;
}

/** Half-filled answers live in the browser: a big catalogue is not filled in at one sitting. */
function readDraft(owner: string): SavedDraft | null {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as SavedDraft | null;
    if (!saved || saved.owner !== owner || !saved.releases.length) return null;
    // Keys restart from one after a reload.
    return { ...saved, releases: saved.releases.map((release) => restoreDraft(release, owner)) };
  } catch {
    return null;
  }
}

function writeDraft(draft: SavedDraft | null) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Storage is off or full: the form works without it.
  }
}

const trackFilled = (track: TrackDraft) => Boolean(track.title || track.isrc || track.musicAuthors || track.lyricsAuthors);
const releaseFilled = (release: ReleaseDraft) => Boolean(release.title || release.upc || release.releaseDate || release.tracks.some(trackFilled));
/** There is something typed in and not sent yet. */
export const hasTransferDraft = (owner: string) => Boolean(readDraft(owner)?.releases.some(releaseFilled));
/** Lists only get shorter down to the last filled item: nothing typed is dropped silently. */
function filledCount<T>(list: T[], filled: (item: T) => boolean): number {
  let count = list.length;
  while (count > 1 && !filled(list[count - 1])) count -= 1;
  return count;
}

interface TransferWizardProps {
  initial: CatalogTransferRequest | null;
  producer: string;
  ownImprint: string | null;
  /** The artist's main contract: its signature goes under the transfer contract. */
  contractNumber: number | null;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}

/** The transfer request as a questionnaire: from where, how many releases, then release by release, one screen at a time. */
export function TransferWizard({ initial, producer, ownImprint, contractNumber, onCancel, onSaved }: TransferWizardProps) {
  const [saved] = React.useState(() => (initial ? null : readDraft(producer)));
  const knownDistributor = initial && (PREVIOUS_DISTRIBUTORS as readonly string[]).includes(initial.previousDistributor);
  const [distributor, setDistributor] = React.useState<string>(initial ? (knownDistributor ? initial.previousDistributor : "Другой") : saved?.distributor ?? "");
  const [otherDistributor, setOtherDistributor] = React.useState(initial && !knownDistributor ? initial.previousDistributor : saved?.otherDistributor ?? "");
  const [releases, setReleases] = React.useState<ReleaseDraft[]>(() => (initial ? initial.releases.filter(isTransferPending).map((release) => toDraft(release, producer)) : saved?.releases ?? [emptyRelease(producer)]));
  const [links, setLinks] = React.useState<TransferArtistLinks[]>(initial?.artistLinks ?? saved?.links ?? []);
  const [screen, setScreen] = React.useState<Screen>(initial ? { kind: "review" } : saved?.screen ?? { kind: "from" });
  /** The screen was opened from the last one: «Дальше» ends there again. */
  const [fromReview, setFromReview] = React.useState(false);
  /** Mistakes show only after an attempt to go on. */
  const [showErrors, setShowErrors] = React.useState(false);
  const [serverErrors, setServerErrors] = React.useState<Record<string, string>>({});
  const [consent, setConsent] = React.useState(false);
  const [sign, setSign] = React.useState(false);
  const [readingContract, setReadingContract] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [importNote, setImportNote] = React.useState<string | null>(null);
  const [warnings, setWarnings] = React.useState<string[]>([]);
  const [reading, setReading] = React.useState(false);
  const top = React.useRef<HTMLDivElement>(null);
  const moved = React.useRef(false);

  const from = distributor === "Другой" ? otherDistributor : distributor;
  const checked = React.useMemo(() => validateTransferDraft({ previousDistributor: from, releases, artistLinks: links, consent: true }), [from, releases, links]);
  const errors = React.useMemo(() => ({ ...checked.errors, ...serverErrors }), [checked, serverErrors]);
  const imprints = React.useMemo(() => [...new Set([TRANSFER_IMPRINT, ownImprint ?? "", ...releases.map((item) => item.imprint.trim())])].filter(Boolean), [ownImprint, releases]);
  const people = React.useMemo(() => {
    const names = releases.flatMap((item) => item.tracks.flatMap((track) => [track.musicAuthors, track.lyricsAuthors, track.producer].flatMap(splitNames)));
    return [...new Set([producer.trim(), ...names])].filter((name) => name.length > 4 && name !== NO_LYRICS);
  }, [producer, releases]);
  const artists = React.useMemo(() => [...new Set(releases.flatMap((item) => [item.artist, ...item.tracks.map((track) => track.artist)].flatMap(splitNames)))].filter((name) => name.length > 1), [releases]);

  /** What to keep in the browser; null — nothing (an already sent request is edited, or this one was just sent). */
  const draft = React.useRef<SavedDraft | null>(null);
  const sent = React.useRef(false);
  React.useEffect(() => {
    if (initial || sent.current) return;
    draft.current = { owner: producer, distributor, otherDistributor, releases, links, screen };
    const timer = window.setTimeout(() => writeDraft(draft.current), 300);
    return () => window.clearTimeout(timer);
  }, [initial, producer, distributor, otherDistributor, releases, links, screen]);
  React.useEffect(() => {
    // The last keystrokes before a reload or closing the form.
    const flush = () => {
      if (draft.current) writeDraft(draft.current);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  React.useEffect(() => {
    if (!moved.current) return;
    top.current?.scrollIntoView({ block: "start" });
    // With a mouse the first field is ready to type in; on a phone the keyboard would cover the question.
    if (window.matchMedia("(hover: hover)").matches) top.current?.querySelector<HTMLInputElement>("[data-first] input")?.focus({ preventScroll: true });
  }, [screen]);

  /** Which way the screens move: 1 — on, -1 — back. */
  const [direction, setDirection] = React.useState<1 | -1>(1);
  const [leaving, setLeaving] = React.useState(false);
  const timer = React.useRef(0);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);

  const go = (next: Screen, review = fromReview, way: 1 | -1 = 1) => {
    if (leaving) return;
    setDirection(way);
    setLeaving(true);
    timer.current = window.setTimeout(() => {
      moved.current = true;
      setLeaving(false);
      setShowErrors(false);
      setFromReview(next.kind === "review" ? false : review);
      setScreen(next);
    }, LEAVE_MS);
  };

  /** The card grows or shrinks to the next screen's height instead of jumping. */
  const body = React.useRef<HTMLDivElement>(null);
  const height = React.useRef(0);
  React.useLayoutEffect(() => {
    const node = body.current;
    if (!node || !leaving) return;
    height.current = node.offsetHeight;
  }, [leaving]);
  React.useLayoutEffect(() => {
    const node = body.current;
    if (!node || !height.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [was, now] = [height.current, node.offsetHeight];
    height.current = 0;
    if (was === now) return;
    const run = node.animate([{ height: `${was}px`, overflow: "clip" }, { height: `${now}px`, overflow: "clip" }], { duration: 380, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
    return () => run.cancel();
  }, [screen]);

  const patchRelease = (r: number, change: (item: ReleaseDraft) => ReleaseDraft) => {
    setReleases((list) => list.map((item, index) => (index === r ? change(item) : item)));
    setServerErrors((found) => Object.fromEntries(Object.entries(found).filter(([name]) => !name.startsWith(`r${r}.`))));
  };

  const setCount = (count: number) => setReleases((list) => (count < list.length ? list.slice(0, count) : [...list, ...Array.from({ length: count - list.length }, () => emptyRelease(producer))]));

  /** An untouched release starts with what the previous one had: usually the same artist and genre. */
  const openRelease = (r: number, review = fromReview) => {
    const before = releases[r - 1];
    if (before && releases[r] && !releaseFilled(releases[r]) && !releases[r].artist) {
      patchRelease(r, (item) => likeRelease(item, before));
    }
    go({ kind: "release", r }, review);
  };

  const openTrack = (r: number, t: number) => {
    const release = releases[r];
    // A single is called like its track.
    if (release.tracks.length === 1 && !release.tracks[0].title) patchRelease(r, (item) => ({ ...item, tracks: item.tracks.map((track) => ({ ...track, title: item.title })) }));
    go({ kind: "track", r, t });
  };

  const screenHasErrors = (): boolean => {
    if (screen.kind === "from") return Boolean(errors.previousDistributor);
    if (screen.kind === "release") return Object.keys(errors).some((name) => name.startsWith(`r${screen.r}.`) && !/^r\d+\.t\d+\./u.test(name)) || !releases[screen.r].title.trim();
    if (screen.kind === "track") return Object.keys(errors).some((name) => name.startsWith(`r${screen.r}.t${screen.t}.`));
    return false;
  };

  const next = () => {
    if (leaving) return;
    if (screenHasErrors()) {
      setShowErrors(true);
      window.setTimeout(() => top.current?.querySelector<HTMLElement>("[aria-invalid=true], [data-invalid=true]")?.focus(), 0);
      return;
    }
    if (screen.kind === "from") go(fromReview ? { kind: "review" } : { kind: "count" });
    else if (screen.kind === "count") openRelease(0);
    else if (screen.kind === "release") openTrack(screen.r, 0);
    else if (screen.kind === "track") {
      if (screen.t + 1 < releases[screen.r].tracks.length) openTrack(screen.r, screen.t + 1);
      else if (fromReview || screen.r + 1 >= releases.length) go({ kind: "review" });
      else openRelease(screen.r + 1);
    }
  };

  const back = () => {
    const to = (next: Screen) => go(next, fromReview, -1);
    if (screen.kind === "track") to(screen.t > 0 ? { kind: "track", r: screen.r, t: screen.t - 1 } : { kind: "release", r: screen.r });
    else if (fromReview) to({ kind: "review" });
    else if (screen.kind === "count") to({ kind: "from" });
    else if (screen.kind === "release") to(screen.r > 0 ? { kind: "track", r: screen.r - 1, t: releases[screen.r - 1].tracks.length - 1 } : { kind: "count" });
    else if (screen.kind === "review") to({ kind: "track", r: releases.length - 1, t: releases[releases.length - 1].tracks.length - 1 });
  };

  const removeRelease = (r: number) => {
    setReleases((list) => list.filter((_, index) => index !== r));
    // Server errors are kept by the release's number, and the numbers have moved.
    setServerErrors({});
  };

  const removeTrack = (r: number, t: number) => {
    if (leaving) return;
    go(t > 0 ? { kind: "track", r, t: t - 1 } : { kind: "release", r }, fromReview, -1);
    // Once its screen is gone: until then the screen still shows this track.
    window.setTimeout(() => patchRelease(r, (item) => withTracks(item, item.tracks.filter((_, index) => index !== t))), LEAVE_MS);
  };

  const importSheet = ({ releases: found, artistLinks, skipped, warnings: notes }: SheetImport) => {
    setWarnings([]);
    if (found.length === 0) {
      setImportNote("Нет строк, где заполнены и UPC, и ISRC.");
      return;
    }
    const keep = releases.filter(releaseFilled);
    const have = new Set(keep.map((item) => item.upc.replace(/\D/gu, "")));
    const fresh = found.filter((item) => !have.has(item.upc));
    const added = fresh.slice(0, Math.max(0, TRANSFER_MAX_RELEASES - keep.length));
    if (keep.length + added.length > 0) setReleases([...keep, ...added.map((item) => toDraft(item, producer))]);
    if (artistLinks.length > 0) setLinks(artistLinks);
    const tracks = added.reduce((sum, item) => sum + item.tracks.length, 0);
    const already = found.length - fresh.length;
    const over = fresh.length - added.length;
    setImportNote(
      `Добавили ${added.length} ${plural(added.length, "релиз", "релиза", "релизов")} и ${tracks} ${plural(tracks, "трек", "трека", "треков")}.` +
        (skipped > 0 ? ` Пропустили строк без UPC или ISRC: ${skipped}.` : "") +
        (already > 0 ? ` Уже были в заявке: ${already}.` : "") +
        (over > 0 ? ` Не поместились: ${over}. В одной заявке до ${TRANSFER_MAX_RELEASES} релизов.` : "")
    );
    setWarnings(notes);
    setServerErrors({});
    go({ kind: "review" });
  };

  const uploadFile = async (file: File) => {
    setImportNote(null);
    setWarnings([]);
    setReading(true);
    const body = new FormData();
    body.append("file", file);
    try {
      const response = await fetch("/api/catalog-transfers/parse", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as (Partial<SheetImport> & { error?: string }) | null;
      if (!response.ok || !payload?.releases) throw new Error(payload?.error ?? "Не удалось прочитать файл.");
      importSheet({ releases: payload.releases, artistLinks: payload.artistLinks ?? [], skipped: payload.skipped ?? 0, warnings: payload.warnings ?? [] });
    } catch (uploadError) {
      setImportNote(uploadError instanceof Error ? uploadError.message : "Не удалось прочитать файл.");
    } finally {
      setReading(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    setFormError(null);
    try {
      const response = await fetch("/api/catalog-transfers", {
        method: initial ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: initial?.id, previousDistributor: from, releases, artistLinks: links, consent, sign })
      });
      const payload = (await response.json().catch(() => null)) as { error?: string; errors?: Record<string, string> } | null;
      if (!response.ok) {
        setServerErrors(payload?.errors ?? {});
        setFormError(payload?.errors?.form ?? payload?.error ?? "Не удалось отправить заявку.");
        return;
      }
      if (!initial) {
        sent.current = true;
        draft.current = null;
        writeDraft(null);
      }
      await onSaved();
    } catch {
      setFormError("Не удалось отправить заявку. Проверьте интернет и попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  };

  const trackTotal = releases.reduce((sum, item) => sum + item.tracks.length, 0);
  const before = (r: number) => releases.slice(0, r).reduce((sum, item) => sum + 1 + item.tracks.length, 0);
  const position = screen.kind === "from" ? 0 : screen.kind === "count" ? 1 : screen.kind === "review" ? 2 + releases.length + trackTotal : 2 + before(screen.r) + (screen.kind === "track" ? 1 + screen.t : 0);
  const progress = position / (2 + releases.length + trackTotal);
  const key = screen.kind === "track" ? `t${screen.r}.${screen.t}` : screen.kind === "release" ? `r${screen.r}` : screen.kind;
  const release = screen.kind === "release" || screen.kind === "track" ? releases[screen.r] : null;
  const lastOfAll = screen.kind === "track" && release && screen.t + 1 >= release.tracks.length && (fromReview || screen.r + 1 >= releases.length);

  return (
    <Card>
      <div ref={top} className="scroll-mt-28">
        <div className="flex items-center gap-3">
          <button type="button" onClick={back} disabled={(screen.kind === "from" && !fromReview) || (screen.kind === "review" && Boolean(initial))} aria-label="Назад" className="-ml-2 grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/60 transition-[background-color,color,transform,opacity] duration-150 active:scale-[0.94] disabled:pointer-events-none disabled:opacity-0 [@media(hover:hover)]:hover:bg-white/[0.07] [@media(hover:hover)]:hover:text-white">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.08]" role="progressbar" aria-label="Заполнено" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full origin-left rounded-full bg-[#7b61ff] transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]" style={{ transform: `scaleX(${progress})` }} />
          </div>
          <button type="button" onClick={onCancel} aria-label="Закрыть" className="-mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/45 transition-[background-color,color,transform] duration-150 active:scale-[0.94] [@media(hover:hover)]:hover:bg-white/[0.07] [@media(hover:hover)]:hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div ref={body}>
          <form
          key={key}
          data-back={direction < 0 ? "" : undefined}
          data-leaving={leaving ? "" : undefined}
          className={cn("icm-step mx-auto w-full pb-2 pt-6", screen.kind === "review" ? "max-w-3xl" : "max-w-xl")}
          onSubmit={(event) => {
            event.preventDefault();
            if (screen.kind !== "review") next();
          }}
        >
          {screen.kind === "from" ? (
            <>
              <Heading first="Откуда переносим?" second="Где ваши релизы сейчас" />
              <div className="mt-6 flex flex-wrap gap-2" role="radiogroup" aria-label="Прежний дистрибьютор">
                {[...PREVIOUS_DISTRIBUTORS, "Другой"].map((item) => (
                  <Choice key={item} active={distributor === item} onClick={() => setDistributor(item)}>
                    {item}
                  </Choice>
                ))}
              </div>
              {distributor === "Другой" ? <Reveal><input value={otherDistributor} onChange={(event) => setOtherDistributor(event.target.value)} maxLength={80} placeholder="Название дистрибьютора" aria-label="Название дистрибьютора" className={cn(INPUT, "mt-3")} /></Reveal> : null}
              <FieldError message={showErrors ? errors.previousDistributor : undefined} />
            </>
          ) : null}

          {screen.kind === "count" ? (
            <>
              <Heading first="Сколько релизов переносим?" second="Сингл, EP или альбом считаются за один" />
              <Stepper label="Релизов" value={releases.length} min={filledCount(releases, releaseFilled)} max={TRANSFER_MAX_RELEASES} onChange={setCount} />
              <SheetImportPanel
                reading={reading}
                note={importNote}
                onFile={(file) => void uploadFile(file)}
                onPaste={(value) => importSheet(rowsToTransferReleases(pastedTextToRows(value)))}
              />
            </>
          ) : null}

          {screen.kind === "release" && release ? (
            <ReleaseQuestions
              release={release}
              title={releases.length > 1 ? `Релиз ${screen.r + 1} из ${releases.length}` : "Ваш релиз"}
              prefix={`r${screen.r}.`}
              errors={showErrors ? (release.title.trim() ? errors : { ...errors, [`r${screen.r}.title`]: "Укажите название релиза." }) : {}}
              imprints={imprints}
              onChange={(change) => patchRelease(screen.r, change)}
              producer={producer}
              artists={artists}
            />
          ) : null}

          {screen.kind === "track" && release ? (
            <TrackQuestions
              track={release.tracks[screen.t]}
              title={release.tracks.length > 1 ? `Трек ${screen.t + 1} из ${release.tracks.length}` : "Трек"}
              context={`${releases.length > 1 ? `Релиз ${screen.r + 1} из ${releases.length}, ` : ""}«${release.title}»`}
              prefix={`r${screen.r}.t${screen.t}.`}
              errors={showErrors ? errors : {}}
              people={people}
              artists={artists}
              previous={screen.t > 0 ? release.tracks[screen.t - 1] : undefined}
              onChange={(patch) => patchRelease(screen.r, (item) => ({ ...item, tracks: item.tracks.map((track, index) => (index === screen.t ? { ...track, ...patch } : track)) }))}
              onRemove={release.tracks.length > 1 ? () => removeTrack(screen.r, screen.t) : undefined}
            />
          ) : null}

          {screen.kind === "review" ? (
            <Review
              from={from}
              releases={releases}
              errors={errors}
              note={importNote}
              warnings={warnings}
              sheet={checked.value?.releases ?? null}
              onFrom={() => go({ kind: "from" }, true)}
              onOpen={(r) => {
                openRelease(r, true);
                const wrong = Object.keys(errors).some((name) => name.startsWith(`r${r}.`)) && releaseFilled(releases[r]);
                // After the screen has changed: the change itself hides them.
                if (wrong) window.setTimeout(() => setShowErrors(true), LEAVE_MS + 20);
              }}
              onRemove={releases.length > 1 ? removeRelease : undefined}
              onAdd={
                releases.length < TRANSFER_MAX_RELEASES
                  ? () => {
                      const last = releases[releases.length - 1];
                      setReleases([...releases, likeRelease(emptyRelease(producer), last)]);
                      go({ kind: "release", r: releases.length }, true);
                    }
                  : undefined
              }
            >
              <ArtistLinksEditor links={links} onChange={setLinks} error={errors.artistLinks} />
              <label className="mt-8 flex cursor-pointer items-start gap-3 border-t border-white/[0.08] pt-6 text-[14px] leading-[1.55] text-white/60">
                <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-[3px] h-[18px] w-[18px] shrink-0 accent-[#7b61ff]" />
                <span>Права на эти релизы принадлежат мне, данные верные. Договор с прежним дистрибьютором я решаю сам и не сниму релизы у него, пока перенос не закончен.</span>
              </label>
              <label className="mt-4 flex cursor-pointer items-start gap-3 text-[14px] leading-[1.55] text-white/60">
                <input type="checkbox" checked={sign} onChange={(event) => setSign(event.target.checked)} className="mt-[3px] h-[18px] w-[18px] shrink-0 accent-[#7b61ff]" />
                <span>
                  Я прочитал(а) договор на перенос этих релизов и подписываю его своей подписью из договора № {contractNumber}. Он действует 5 лет и продлевается сам, если никто из нас не откажется.
                </span>
              </label>
              <button type="button" onClick={() => setReadingContract(true)} disabled={Object.keys(errors).length > 0} className={ctaClass("outline", "sm", "ml-[30px] mt-3 !h-9 !rounded-xl")}>
                Прочитать договор
              </button>
              {readingContract ? (
                <TransferContractDialog
                  load={() =>
                    fetch("/api/catalog-transfers/contract", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ requestId: initial?.id, previousDistributor: from, releases, artistLinks: links })
                    })
                  }
                  onClose={() => setReadingContract(false)}
                />
              ) : null}
              {formError ? (
                <p role="alert" className="mt-4 text-[14px] text-rose-300">
                  {formError}
                </p>
              ) : null}
              <button type="button" onClick={() => void submit()} disabled={busy || !consent || !sign || Object.keys(errors).length > 0} className={ctaClass("primary", "lg", "mt-6 w-full !h-12 !rounded-xl")}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {initial ? "Подписать и отправить снова" : "Подписать и отправить"}
              </button>
            </Review>
          ) : (
            <button type="submit" className={ctaClass("primary", "lg", "mt-8 w-full !h-12 !rounded-xl")}>
              {lastOfAll ? "К проверке" : "Дальше"}
            </button>
          )}
        </form>
        </div>
      </div>
    </Card>
  );
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const [typed, setTyped] = React.useState<string | null>(null);
  const apply = (count: number) => onChange(Math.min(max, Math.max(min, count)));
  const button = "grid h-12 w-12 place-items-center rounded-full bg-white/[0.07] text-white transition-[background-color,transform,opacity] duration-150 active:scale-[0.95] disabled:pointer-events-none disabled:opacity-30 [@media(hover:hover)]:hover:bg-white/[0.12]";
  return (
    <div className="mt-6">
      <div className="flex items-center gap-3">
        <button type="button" disabled={value <= min} onClick={() => apply(value - 1)} aria-label={`${label}: меньше`} className={button}>
          <Minus className="h-5 w-5" />
        </button>
        <input
          value={typed ?? String(value)}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/gu, "").slice(0, 3);
            setTyped(digits);
            if (Number(digits) >= min) apply(Number(digits));
          }}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={() => setTyped(null)}
          inputMode="numeric"
          aria-label={label}
          className="h-12 w-20 bg-transparent text-center text-[34px] font-semibold tabular-nums tracking-[-0.03em] text-white outline-none focus-visible:text-[#b9abff]"
        />
        <button type="button" disabled={value >= max} onClick={() => apply(value + 1)} aria-label={`${label}: больше`} className={button}>
          <Plus className="h-5 w-5" />
        </button>
      </div>
      {min > 1 && value === min ? <p className="mt-2 text-[13px] text-white/40">{label === "Треков" ? "Лишний трек можно убрать на его экране" : "Лишний релиз можно убрать на последнем экране"}</p> : null}
    </div>
  );
}

/** A question with a short explanation right under it. */
function Question({ field, label, hint, value, onChange, error, placeholder, offers, first, children }: { field: TransferHintField; label: string; hint?: string; value: string; onChange: (value: string) => void; error?: string; placeholder?: string; offers?: readonly string[]; first?: boolean; children?: React.ReactNode }) {
  const id = React.useId();
  return (
    <div data-first={first ? "" : undefined}>
      <label htmlFor={id} className="block text-[15px] font-semibold text-white">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="mt-0.5 text-[13.5px] leading-[1.5] text-white/45">
          {hint}
        </p>
      ) : null}
      <div className="mt-2">
        <TransferCell id={id} describedBy={hint ? `${id}-hint` : undefined} field={field} value={value} onChange={onChange} error={Boolean(error)} placeholder={placeholder} offers={offers} />
      </div>
      <FieldError message={error} />
      {children}
    </div>
  );
}

function Switch({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)} className="flex w-full items-center justify-between gap-4 text-left">
      <span>
        <span className="block text-[15px] font-semibold text-white">{label}</span>
        {hint ? <span className="mt-0.5 block text-[13.5px] leading-[1.5] text-white/45">{hint}</span> : null}
      </span>
      <span className={cn("relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-150", value ? "bg-[#7b61ff]" : "bg-white/[0.14]")}>
        <span className={cn("absolute left-[3px] top-[3px] h-5 w-5 rounded-full bg-white transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]", value && "translate-x-[18px]")} />
      </span>
    </button>
  );
}

/** A part of the screen, named like the part of the sheet it fills. */
function Part({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-white/[0.08] pt-6">
      <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-white">{title}</h3>
      {hint ? <p className="mt-0.5 text-[13.5px] leading-[1.5] text-white/45">{hint}</p> : null}
      <div className="mt-5 space-y-6">{children}</div>
    </section>
  );
}

function DateQuestion({ label, hint, value, onChange, error }: { label: string; hint: string; value: string; onChange: (value: string) => void; error?: string }) {
  return (
    <div role="group" aria-label={label}>
      <p className="text-[15px] font-semibold text-white">{label}</p>
      <p className="mt-0.5 text-[13.5px] leading-[1.5] text-white/45">{hint}</p>
      <DateField className="mt-2" value={cleanReleaseDate(value)} onChange={onChange} placeholder="Выберите дату" min="1950-01-01" max={new Date().toLocaleDateString("en-CA")} pickYear invalid={Boolean(error)} />
      <FieldError message={error} />
    </div>
  );
}

/** The label the release came out under: picked on purpose, never put in silently. */
function ImprintQuestion({ value, onChange, own, error }: { value: string; onChange: (value: string) => void; own: string[]; error?: string }) {
  const [asked, setAsked] = React.useState(false);
  const none = value === TRANSFER_IMPRINT;
  const named = !none && (asked || Boolean(value));
  return (
    <div>
      <p className="text-[15px] font-semibold text-white">Под каким лейблом вышел? (импринт)</p>
      <p className="mt-0.5 text-[13.5px] leading-[1.5] text-white/45">Он написан на странице релиза на площадках, рядом с годом</p>
      <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Под каким лейблом вышел?">
        <Choice
          active={named}
          invalid={Boolean(error) && !named}
          onClick={() => {
            if (named) return;
            setAsked(true);
            onChange(own[0] ?? "");
          }}
        >
          Есть свой лейбл
        </Choice>
        <Choice active={none} onClick={() => onChange(TRANSFER_IMPRINT)}>
          Своего лейбла нет
        </Choice>
      </div>
      {named ? (
        <Reveal key="own">
          <div className="pt-3">
            <Question field="imprint" label="Название лейбла" hint="Точно как на площадках" value={value} onChange={onChange} offers={own} error={error} />
          </div>
        </Reveal>
      ) : (
        <>
          {none ? (
            <Reveal key="none">
              <p className="pt-3 text-[13.5px] leading-[1.5] text-white/60">После переноса в релизе будет указан лейбл {TRANSFER_IMPRINT}</p>
            </Reveal>
          ) : null}
          <FieldError message={error} />
        </>
      )}
    </div>
  );
}

function ReleaseQuestions({ release, title, prefix, errors, imprints, producer, artists, onChange }: { release: ReleaseDraft; title: string; prefix: string; errors: Record<string, string>; imprints: string[]; producer: string; artists: string[]; onChange: (change: (item: ReleaseDraft) => ReleaseDraft) => void }) {
  const set = (patch: Partial<ReleaseDraft>) => onChange((item) => ({ ...item, ...patch }));
  const error = (name: string): string | undefined => errors[prefix + name];
  const subgenres = subgenresOf(release.genre);
  const setTracks = (count: number) =>
    onChange((item) => {
      const tracks = item.tracks.slice(0, count);
      while (tracks.length < count) tracks.push(emptyTrack(producer, { ...item, tracks }));
      return withTracks(item, tracks);
    });
  return (
    <>
      <Heading first={title} second="Возьмите данные у прежнего дистрибьютора" />
      <div className="icm-step-list mt-7 space-y-6">
        <Question first field="releaseTitle" label="Как называется релиз?" hint="Точно как на площадках" value={release.title} onChange={(value) => set({ title: value })} error={error("title")} />
        <NamesQuestion label="Кто исполнитель?" hint="Имя артиста, как на обложке, а не ФИО" placeholder="Alex Wave" addLabel="Добавить артиста" value={release.artist} onChange={(value) => onChange((item) => withArtist(item, value))} error={error("artist")} known={artists} />
        <div>
          <p className="text-[15px] font-semibold text-white">Сколько в нём треков?</p>
          <div className="-mt-3">
            <Stepper label="Треков" value={release.tracks.length} min={filledCount(release.tracks, trackFilled)} max={TRANSFER_MAX_TRACKS_PER_RELEASE} onChange={setTracks} />
          </div>
          <FieldError message={error("tracks")} />
        </div>
        <Question field="type" label="Тип релиза" hint="Определили по числу треков. Если на площадках другой, выберите его" value={release.type} onChange={(value) => set({ type: value })} error={error("type")} />
        <DateQuestion label="Когда он вышел?" hint="День, когда релиз впервые появился на площадках" value={release.releaseDate} onChange={(value) => onChange((item) => withDate(item, value))} error={error("releaseDate")} />
        <Question field="upc" label="UPC релиза" hint="Код из 12–13 цифр. Он есть на странице релиза в кабинете прежнего дистрибьютора" value={release.upc} onChange={(value) => set({ upc: value })} error={error("upc")} />
        <Question field="genre" label="Какой жанр?" hint="Выберите из списка или впишите свой" value={release.genre} onChange={(value) => set(subgenresOf(release.genre)?.includes(release.subgenre) && value !== release.genre ? { genre: value, subgenre: "" } : { genre: value })} error={error("genre")} />
        {release.genre.trim() && (subgenres === null || subgenres.length > 0 || release.subgenre) ? (
          <Reveal>
            <Question field="subgenre" label="Какой поджанр?" hint="Выберите из списка. Если не было, оставьте пустым" value={release.subgenre} onChange={(value) => set({ subgenre: value })} placeholder="Необязательно" offers={subgenres ?? undefined} />
          </Reveal>
        ) : null}
        <ImprintQuestion value={release.imprint} onChange={(value) => set({ imprint: value })} own={imprints.filter((name) => name !== TRANSFER_IMPRINT)} error={error("imprint")} />
        <CountriesQuestion value={release.territories} onChange={(value) => set({ territories: value })} error={error("territories")} />
      </div>
    </>
  );
}

interface TrackQuestionsProps {
  track: TrackDraft;
  /** The track before this one in the release. */
  previous?: TrackDraft;
  title: string;
  context: string;
  prefix: string;
  errors: Record<string, string>;
  people: string[];
  artists: string[];
  onChange: (patch: Partial<TrackDraft>) => void;
  onRemove?: () => void;
}

function TrackQuestions({ track, previous, title, context, prefix, errors, people, artists, onChange, onRemove }: TrackQuestionsProps) {
  const error = (name: string): string | undefined => errors[prefix + name];
  const copy = () => {
    if (!previous) return;
    const { musicAuthors, lyricsAuthors, producer, language, copyrightShare, relatedShare, copyrightTotal, relatedTotal, year, rightsStart } = previous;
    onChange({ musicAuthors, lyricsAuthors, producer, language, copyrightShare, relatedShare, copyrightTotal, relatedTotal, year, rightsStart });
  };
  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <Heading first={title} second={context} />
        {onRemove ? (
          <button type="button" onClick={onRemove} className="mt-1 shrink-0 text-[14px] text-white/40 transition-colors duration-150 [@media(hover:hover)]:hover:text-white">
            Убрать трек
          </button>
        ) : null}
      </div>
      <div className="icm-step-list mt-7 space-y-6">
        <Question first field="title" label="Как называется трек?" value={track.title} onChange={(value) => onChange({ title: value })} error={error("title")} />
        <NamesQuestion label="Кто исполняет трек?" hint="Имена артистов. Есть гость? Добавьте его" placeholder="Alex Wave" addLabel="Добавить артиста" value={track.artist} onChange={(value) => onChange({ artist: value })} known={artists} />
        <Question field="isrc" label="ISRC трека" hint="Код из 12 знаков, у каждого трека свой. Без старого кода прослушивания не сохранятся" value={track.isrc} onChange={(value) => onChange({ isrc: value })} error={error("isrc")} />
        <Part title="Авторы" hint="Здесь нужны ФИО, а не псевдонимы">
          {previous && (previous.musicAuthors || previous.lyricsAuthors) ? (
            <button type="button" onClick={copy} className={LINK}>
              <Copy className="h-4 w-4" /> Авторы и права как в прошлом треке
            </button>
          ) : null}
          <NamesQuestion label="Кто написал музыку?" hint="Если бит писал битмейкер, то его ФИО" placeholder="Иванов Иван Иванович" addLabel="Добавить автора" value={track.musicAuthors} onChange={(value) => onChange({ musicAuthors: value })} error={error("musicAuthors")} known={people} />
          <NamesQuestion label="Кто написал текст?" hint="Если в треке нет слов, нажмите «Без слов»" placeholder="Петров Пётр Петрович" addLabel="Добавить автора" value={track.lyricsAuthors} onChange={(value) => onChange({ lyricsAuthors: value })} error={error("lyricsAuthors")} known={people} allowNone />
          <NamesQuestion label="Изготовитель фонограммы" hint="Кому принадлежит запись. Обычно это сам артист" placeholder="Петров Пётр Петрович" addLabel="Добавить владельца" value={track.producer} onChange={(value) => onChange({ producer: value })} error={error("producer")} known={people} />
        </Part>
        <Part title="Права" hint="Поставили обычные значения. Проверьте и исправьте, если у вас иначе">
          <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2 sm:items-end">
            <Question field="copyrightShare" label="Доля авторских прав, %" hint="Ваша часть прав на музыку и текст" value={track.copyrightShare} onChange={(value) => onChange({ copyrightShare: value })} error={error("copyrightShare")} />
            <Question field="copyrightTotal" label="Общий объём авторских прав, %" hint="У всех владельцев вместе" value={track.copyrightTotal} onChange={(value) => onChange({ copyrightTotal: value })} error={error("copyrightTotal")} />
            <Question field="relatedShare" label="Доля смежных прав, %" hint="Ваша часть прав на запись" value={track.relatedShare} onChange={(value) => onChange({ relatedShare: value })} error={error("relatedShare")} />
            <Question field="relatedTotal" label="Общий объём смежных прав, %" hint="У всех владельцев вместе" value={track.relatedTotal} onChange={(value) => onChange({ relatedTotal: value })} error={error("relatedTotal")} />
            <Question field="year" label="Год выпуска" hint="Когда трек вышел впервые" value={track.year} onChange={(value) => onChange({ year: value })} error={error("year")} />
            <DateQuestion label="Начало действия прав" hint="Обычно это дата выпуска" value={track.rightsStart} onChange={(value) => onChange({ rightsStart: value })} error={error("rightsStart")} />
          </div>
        </Part>
        <Part title="Остальное">
          <Question field="language" label="На каком языке поют?" value={track.language} onChange={(value) => onChange({ language: value })} error={error("language")} />
          <Question field="clip" label="Начало отрывка для TikTok и рингтона" hint="Если не выбирали, оставьте нули" value={track.clip} onChange={(value) => onChange({ clip: value })} error={error("clip")} />
          <Switch label="Есть мат? (Explicit)" hint="Поставьте так же, как сейчас на площадках" value={track.explicit} onChange={(value) => onChange({ explicit: value })} />
          <Switch label="Текст песни есть на площадках?" hint="Да, если вы загружали его прежнему дистрибьютору" value={track.hasLyrics} onChange={(value) => onChange({ hasLyrics: value })} />
        </Part>
      </div>
    </>
  );
}

function SheetImportPanel({ reading, note, onFile, onPaste }: { reading: boolean; note: string | null; onFile: (file: File) => void; onPaste: (value: string) => void }) {
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);
  const [pasteOpen, setPasteOpen] = React.useState(false);
  const [paste, setPaste] = React.useState("");
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file && !reading) onFile(file);
      }}
      className={cn("mt-8 flex flex-col items-center rounded-2xl border border-dashed px-5 pb-6 pt-7 text-center transition-[border-color,background-color] duration-200", dragging ? "border-[#7b61ff] bg-[#7b61ff]/[0.08]" : "border-white/[0.14] bg-white/[0.015]")}
    >
      <SheetStack lifted={dragging} />
      <p className="mt-4 text-[16px] font-semibold text-white">{reading ? "Читаем таблицу…" : dragging ? "Отпускайте" : "Релизов много? Заполните шаблон"}</p>
      <p className="mt-1 max-w-sm text-[14px] leading-[1.5] text-white/45">Скачайте, заполните в Excel и загрузите сюда. Внутри есть подсказки и пример</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <a href="/api/catalog-transfers/parse" className={ctaClass("outline", "md", "!h-11 !rounded-xl")}>
          <Download className="h-4 w-4" /> Скачать шаблон
        </a>
        <button type="button" disabled={reading} onClick={() => fileRef.current?.click()} className={ctaClass("outline", "md", "!h-11 !rounded-xl")}>
          {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Загрузить заполненный
        </button>
      </div>
      <button type="button" onClick={() => setPasteOpen((value) => !value)} aria-expanded={pasteOpen} className={cn(LINK, "mt-4 text-[13.5px]")}>
        <ClipboardPaste className="h-3.5 w-3.5" /> Вставить строки из буфера
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      {pasteOpen ? (
        <div className="mt-4 w-full text-left">
          <textarea value={paste} onChange={(event) => setPaste(event.target.value)} rows={5} aria-label="Строки таблицы" placeholder="Выделите строки таблицы целиком, скопируйте и вставьте сюда" className={cn(INPUT, "h-auto py-3 text-[13px]")} />
          <button type="button" disabled={!paste.trim()} onClick={() => onPaste(paste)} className={ctaClass("outline", "sm", "mt-2 !h-9 !rounded-xl")}>
            Добавить строки
          </button>
        </div>
      ) : null}
      {note ? (
        <p role="status" className="mt-4 text-[14px] text-white/75">
          {note}
        </p>
      ) : null}
    </div>
  );
}

function Review({ from, releases, errors, note, warnings, sheet, onFrom, onOpen, onRemove, onAdd, children }: { from: string; releases: ReleaseDraft[]; errors: Record<string, string>; note: string | null; warnings: string[]; sheet: CatalogTransferRelease[] | null; onFrom: () => void; onOpen: (r: number) => void; onRemove?: (r: number) => void; onAdd?: () => void; children: React.ReactNode }) {
  const [limit, setLimit] = React.useState(PAGE);
  const [table, setTable] = React.useState(false);
  const mistakes = new Map<number, number>();
  for (const name of Object.keys(errors)) {
    const r = /^r(\d+)\./u.exec(name)?.[1];
    if (r !== undefined) mistakes.set(Number(r), (mistakes.get(Number(r)) ?? 0) + 1);
  }
  const firstBad = mistakes.size > 0 ? Math.min(...mistakes.keys()) : null;
  return (
    <>
      <Heading first="Проверьте и отправьте" second={`${releases.length} ${plural(releases.length, "релиз", "релиза", "релизов")} из ${from || "…"}`} />
      <button type="button" onClick={onFrom} className={cn(LINK, "mt-2")}>
        Изменить дистрибьютора
      </button>
      <FieldError message={errors.previousDistributor} />
      {note ? (
        <p role="status" className="mt-4 text-[14px] text-white/75">
          {note}
        </p>
      ) : null}
      {warnings.length > 0 ? (
        <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-[13px] text-white/85">
          {warnings.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
      {firstBad !== null ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-400/[0.08] px-4 py-3">
          <p className="text-[14px] text-rose-100">
            Нужно дозаполнить: {mistakes.size} {plural(mistakes.size, "релиз", "релиза", "релизов")}
          </p>
          <button type="button" onClick={() => onOpen(firstBad)} className={ctaClass("primary", "sm", "!h-9 !rounded-xl")}>
            Исправить
          </button>
        </div>
      ) : null}
      <ul className="mt-5 divide-y divide-white/[0.07] border-y border-white/[0.07]">
        {releases.slice(0, limit).map((release, r) => {
          const count = mistakes.get(r) ?? 0;
          return (
            <li key={release.key} className="flex items-center gap-1">
              <button type="button" onClick={() => onOpen(r)} className="group flex min-w-0 flex-1 items-center gap-3 py-3.5 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-white">{release.title || release.tracks[0]?.title || `Релиз ${r + 1}`}</span>
                  <span className="block truncate text-[13.5px] text-white/45">
                    {count > 0 ? <span className="text-rose-300">Исправить: {count} · </span> : null}
                    {[release.artist, release.type, `${release.tracks.length} ${plural(release.tracks.length, "трек", "трека", "треков")}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-white/30 transition-colors duration-150 [@media(hover:hover)]:group-hover:text-white" />
              </button>
              {onRemove ? (
                <button type="button" onClick={() => onRemove(r)} aria-label={`Убрать релиз ${r + 1}`} title="Убрать релиз" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/40 transition-[background-color,color] duration-150 [@media(hover:hover)]:hover:bg-white/[0.07] [@media(hover:hover)]:hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        {onAdd ? (
          <button type="button" onClick={onAdd} className={ctaClass("outline", "sm", "!h-9 !rounded-xl")}>
            <Plus className="h-4 w-4" /> Добавить релиз
          </button>
        ) : null}
        {releases.length > limit ? (
          <button type="button" onClick={() => setLimit((value) => value + PAGE)} className={ctaClass("outline", "sm", "!h-9 !rounded-xl")}>
            Показать ещё {Math.min(PAGE, releases.length - limit)} из {releases.length - limit}
          </button>
        ) : null}
      </div>
      {sheet ? (
        <div className="mt-6">
          <button type="button" onClick={() => setTable((value) => !value)} aria-expanded={table} className={LINK}>
            {table ? "Скрыть таблицу" : "Посмотреть таблицей"}
          </button>
          {table ? (
            <Reveal className="mt-3">
              <TransferSheetView releases={sheet} />
            </Reveal>
          ) : null}
        </div>
      ) : null}
      <div className="mt-10">{children}</div>
    </>
  );
}

function ArtistLinksEditor({ links, onChange, error }: { links: TransferArtistLinks[]; onChange: (links: TransferArtistLinks[]) => void; error?: string }) {
  const set = (index: number, patch: Partial<TransferArtistLinks>) => onChange(links.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const fields: Array<[keyof TransferArtistLinks, string]> = [
    ["artist", "Имя артиста"],
    ["vk", "Ссылка ВК"],
    ["apple", "Ссылка Apple Music"],
    ["spotify", "Ссылка Spotify"]
  ];
  return (
    <div>
      <Heading first="Карточки артистов" second="Необязательно, если нет страниц на площадках" />
      {links.map((item, index) => (
        <div key={index} className="mt-4 flex items-start gap-1">
          <div className="grid flex-1 gap-2 sm:grid-cols-2">
            {fields.map(([name, label]) => (
              <input key={name} value={item[name]} onChange={(event) => set(index, { [name]: event.target.value })} placeholder={label} aria-label={`${label}, ${index + 1}`} className={INPUT} />
            ))}
          </div>
          <button type="button" onClick={() => onChange(links.filter((_, i) => i !== index))} className="grid h-12 w-10 place-items-center text-white/30 transition-colors duration-150 [@media(hover:hover)]:hover:text-white" aria-label={`Убрать артиста ${index + 1}`}>
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      <FieldError message={error} />
      {links.length < TRANSFER_MAX_ARTIST_LINKS ? (
        <button type="button" onClick={() => onChange([...links, { artist: "", vk: "", apple: "", spotify: "" }])} className={cn(LINK, "mt-4")}>
          <Plus className="h-4 w-4" /> Добавить артиста
        </button>
      ) : null}
    </div>
  );
}
