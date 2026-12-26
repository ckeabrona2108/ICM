"use client";

import * as React from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Check, ChevronRight, Copy, CreditCard, ExternalLink, Link2, Music2, X } from "lucide-react";

import { cn } from "@/lib/utils";
import type { TrackQuickPreviewData } from "@/lib/track-quick-preview";
import { useBrokenCover } from "@/lib/use-broken-cover";

export interface ReleaseSheetTrack {
  num: number;
  title: string;
  isrc?: string;
  duration: string;
}

export type ReleaseSheetView = { kind: "release" } | { kind: "track"; num: number };

interface ReleaseDetailsSheetProps {
  open: boolean;
  view: ReleaseSheetView;
  releaseId: string;
  title: string;
  artist: string;
  coverSrc: string | null;
  /** Status, payment and share chips, as the release card shows them. */
  chips: React.ReactNode;
  /** The moderation stepper, as on the card. */
  stepper: React.ReactNode;
  rows: Array<{ label: string; value: string; copy?: boolean }>;
  distribution: Array<{ label: string; value: string }>;
  tracks: ReleaseSheetTrack[];
  note?: string | null;
  awaitingPayment: boolean;
  smartLink: boolean;
  /** The track view came from the release view: show a way back. */
  canGoBack: boolean;
  track: TrackQuickPreviewData | null;
  trackLoading: boolean;
  onOpenTrack: (num: number) => void;
  onBack: () => void;
  onClose: () => void;
}

const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

/**
 * Release details in a panel that slides in from the right, over the release list: the release
 * itself, and each track's details in the same panel (with a way back). The full release page stays
 * for payment returns and direct links.
 */
export function ReleaseDetailsSheet(props: ReleaseDetailsSheetProps) {
  const { open, onClose, onBack, view, canGoBack } = props;
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (view.kind === "track" && canGoBack) onBack();
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, view.kind, canGoBack, onBack, onClose]);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <>
          <motion.div
            key="shade"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.18 } }}
            transition={{ duration: 0.24 }}
            className="fixed inset-0 z-[240] bg-black/60"
            onClick={onClose}
          />
          <motion.aside
            key="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={view.kind === "track" ? "Трек" : "Релиз"}
            initial={{ x: "104%" }}
            animate={{ x: 0 }}
            exit={{ x: "104%", transition: { duration: 0.22, ease: EASE_DRAWER } }}
            transition={{ duration: 0.36, ease: EASE_DRAWER }}
            className="fixed inset-y-0 right-0 z-[250] flex w-full flex-col overflow-hidden bg-[#151516] sm:inset-y-3 sm:right-3 sm:w-[min(500px,calc(100vw-24px))] sm:rounded-2xl sm:border sm:border-white/[0.08] sm:shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]"
          >
            {view.kind === "track" ? <TrackView {...props} /> : <ReleaseView {...props} />}
          </motion.aside>
        </>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}

function SheetHeader({
  eyebrow,
  title,
  subtitle,
  onBack,
  onClose,
  leading
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  onBack?: () => void;
  onClose: () => void;
  leading?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 border-b border-white/[0.06] px-5 pb-4 pt-[max(16px,env(safe-area-inset-top))] sm:pt-5">
      {onBack ? (
        <button type="button" onClick={onBack} aria-label="Назад к релизу" className={iconButton}>
          <ArrowLeft className="h-4 w-4" />
        </button>
      ) : null}
      {leading}
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/50">{eyebrow}</p>
        <h3 className="mt-0.5 truncate text-[19px] font-bold leading-tight tracking-[-0.01em] text-white">{title}</h3>
        {subtitle ? <p className="mt-0.5 truncate text-[13px] font-medium text-white/55">{subtitle}</p> : null}
      </div>
      <button type="button" onClick={onClose} aria-label="Закрыть" className={iconButton}>
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

const iconButton =
  "grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/[0.1] bg-white/[0.03] text-white/70 transition-[transform,background-color,color] duration-150 hover:bg-white/[0.08] hover:text-white active:scale-[0.95]";

function ReleaseView(props: ReleaseDetailsSheetProps) {
  const { releaseId, title, artist, coverSrc, chips, stepper, rows, distribution, tracks, note, awaitingPayment, smartLink } =
    props;
  const cover = useBrokenCover(coverSrc);
  return (
    <>
      <SheetHeader
        eyebrow="Релиз"
        title={title}
        subtitle={artist}
        onClose={props.onClose}
        leading={
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-[12px] bg-white/[0.05]">
            {coverSrc && !cover.broken ? (
              <img src={coverSrc} alt="" className="h-full w-full object-cover" ref={cover.ref} onError={cover.onError} />
            ) : (
              <div className="grid h-full w-full place-items-center">
                <Music2 className="h-5 w-5 text-white/50" />
              </div>
            )}
          </div>
        }
      />

      <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">{chips}</div>
        {note ? (
          <p className="rounded-[14px] border border-white/[0.1] bg-white/[0.05] px-3.5 py-2.5 text-[13px] leading-[1.5] text-white/85">{note}</p>
        ) : null}
        {awaitingPayment ? (
          <Link
            href={`/dashboard/releases/${releaseId}?pay=1`}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#7b61ff] text-[14px] font-semibold text-white transition-[transform,background-color] duration-150 hover:bg-[#8a73ff] active:scale-[0.98]"
          >
            <CreditCard className="h-4 w-4" />
            Оплатить релиз
          </Link>
        ) : null}

        <div>{stepper}</div>

        <Section title="Релиз">
          {rows.map((row) => (
            <InfoRow key={row.label} label={row.label} value={row.value} copy={row.copy} />
          ))}
        </Section>

        <Section title="Дистрибуция">
          {distribution.map((row) => (
            <InfoRow key={row.label} label={row.label} value={row.value} />
          ))}
        </Section>

        <Section title={`Треки · ${tracks.length}`} flush>
          {tracks.length === 0 ? (
            <p className="px-4 py-3 text-[13px] text-white/50">Треков пока нет</p>
          ) : (
            tracks.map((track) => (
              <button
                key={track.num}
                type="button"
                onClick={() => props.onOpenTrack(track.num)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-white/[0.04] active:bg-white/[0.06]"
              >
                <span className="w-5 shrink-0 text-[13px] font-semibold tabular-nums text-white/50">{track.num}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-white">{track.title}</span>
                  <span className="block truncate text-[12px] text-white/60">{track.isrc ? `ISRC ${track.isrc}` : "ISRC появится после выхода"}</span>
                </span>
                <span className="shrink-0 text-[12.5px] tabular-nums text-white/60">{track.duration}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-white/50" />
              </button>
            ))
          )}
        </Section>
      </div>

      <div className="flex gap-2 border-t border-white/[0.06] px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-3.5">
        {smartLink ? (
          <Link
            href={`/dashboard/releases/${releaseId}/smart-link`}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-white/[0.08] text-[13.5px] font-semibold text-white transition-[transform,background-color] duration-150 hover:bg-white/[0.12] active:scale-[0.97]"
          >
            <Link2 className="h-4 w-4" />
            Smart Link
          </Link>
        ) : null}
        <Link
          href={`/dashboard/releases/${releaseId}`}
          className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-white/[0.1] text-[13.5px] font-semibold text-white/80 transition-[transform,background-color,color] duration-150 hover:bg-white/[0.05] hover:text-white active:scale-[0.97]"
        >
          <ExternalLink className="h-4 w-4" />
          Страница релиза
        </Link>
      </div>
    </>
  );
}

function TrackView(props: ReleaseDetailsSheetProps) {
  const { track, trackLoading, canGoBack, onBack, onClose } = props;
  const listed = props.view.kind === "track" ? props.tracks.find((t) => t.num === (props.view as { num: number }).num) : undefined;
  const roles = track
    ? [
        ["Исполнитель", track.roles.performer],
        ["feat", track.roles.feat],
        ["Соисполнитель", track.roles.coPerformer],
        ["Ремиксер", track.roles.remixer],
        ["Продюсер", track.roles.producer],
        ["Автор музыки", track.roles.musicAuthor],
        ["Автор слов", track.roles.lyricsAuthor]
      ].filter(([, names]) => (names as string[]).length > 0)
    : [];
  return (
    <>
      <SheetHeader
        eyebrow={listed ? `Трек ${listed.num}` : "Трек"}
        title={cleanValue(track?.title) || listed?.title || "Трек"}
        subtitle={cleanValue(track?.subtitle) || undefined}
        onBack={canGoBack ? onBack : undefined}
        onClose={onClose}
      />
      <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
        {trackLoading || !track ? (
          <>
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </>
        ) : (
          <>
            <Section title="Идентификация">
              <InfoRow label="ISRC" value={track.identification.isrc} copy />
              <InfoRow label="Код партнёра" value={track.identification.partnerCode} copy />
            </Section>
            <Section title="Персоны и роли">
              {roles.length === 0 ? (
                <InfoRow label="Персоны" value="" />
              ) : (
                roles.map(([label, names]) => <InfoRow key={label as string} label={label as string} value={(names as string[]).join(", ")} />)
              )}
            </Section>
            <Section title="Права">
              <InfoRow label="Авторские права" value={track.rights.copyrightPct} />
              <InfoRow label="Смежные права" value={track.rights.relatedRightsPct} />
            </Section>
            <Section title="Параметры">
              <InfoRow label="Explicit" value={track.additional.explicit ? "Да" : "Нет"} />
              <InfoRow label="Фокус-трек" value={track.additional.focusTrack ? "Да" : "Нет"} />
              <InfoRow label="Начало превью" value={track.additional.previewStart} />
              <InfoRow label="Язык" value={track.additional.language} />
            </Section>
            <p className="px-1 text-[12.5px] leading-[1.5] text-white/50">Изменить данные трека можно в редактировании релиза.</p>
          </>
        )}
      </div>
    </>
  );
}

function Section({ title, children, flush }: { title: string; children: React.ReactNode; flush?: boolean }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02]">
      <h4 className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-white/50">{title}</h4>
      <div className={cn(flush ? "pb-1.5" : "divide-y divide-white/[0.05] px-4 pb-1")}>{children}</div>
    </section>
  );
}

function InfoRow({ label, value, copy }: { label: string; value: string; copy?: boolean }) {
  const shown = cleanValue(value);
  const [copied, setCopied] = React.useState(false);
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <span className="shrink-0 text-[13px] text-white/60">{label}</span>
      {shown && copy ? (
        <button
          type="button"
          title="Скопировать"
          onClick={() => {
            void navigator.clipboard?.writeText(shown).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="inline-flex min-w-0 items-center gap-1.5 text-[13.5px] font-semibold tabular-nums text-white transition-colors hover:text-white/80"
        >
          <span className="truncate">{shown}</span>
          {copied ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 shrink-0 text-white/50" />}
        </button>
      ) : (
        <span className={cn("min-w-0 text-right text-[13.5px] font-semibold", shown ? "text-white" : "text-white/50")}>{shown || "—"}</span>
      )}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4">
      <div className="h-3 w-24 animate-pulse rounded bg-white/10" />
      <div className="mt-3 space-y-2">
        <div className="h-3 w-full animate-pulse rounded bg-white/[0.07]" />
        <div className="h-3 w-4/5 animate-pulse rounded bg-white/[0.07]" />
      </div>
    </div>
  );
}

/** The track preview fills gaps with «Данные не указаны»: show those as an empty value instead. */
function cleanValue(value: string | undefined | null): string {
  const text = value?.trim() ?? "";
  return text === "Данные не указаны" ? "" : text;
}
