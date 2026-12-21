"use client";

import * as React from "react";
import { Loader2, PencilLine, ShieldAlert, ShieldCheck } from "lucide-react";

import type { LyricsCheckResult } from "@/lib/lyrics-check";
import type { AdminTrackLyricsReport } from "@/lib/lyrics-check-service";
import { cn } from "@/lib/utils";

type ReportsState = { tracks: AdminTrackLyricsReport[] } | null;

const loads = new Map<string, Promise<ReportsState>>();

function loadReports(releaseId: string, force = false): Promise<ReportsState> {
  if (!force && loads.has(releaseId)) return loads.get(releaseId)!;
  const promise = fetch(`/api/admin/releases/${releaseId}/lyrics-check`, { cache: "no-store" })
    .then((response) => (response.ok ? (response.json() as Promise<ReportsState>) : null))
    .catch(() => null);
  loads.set(releaseId, promise);
  return promise;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" });
}

/**
 * The AI report on a track's text for the moderator: drug lines (the risky part), swearing without
 * the Explicit mark, typos and format. The artist's own check is reused when the text is the same.
 */
export function AdminLyricsReport({ releaseId, trackId }: { releaseId: string; trackId: string }) {
  const [state, setState] = React.useState<AdminTrackLyricsReport | null | undefined>(undefined);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    void loadReports(releaseId).then((data) => {
      if (alive) setState(data?.tracks.find((track) => track.trackId === trackId) ?? null);
    });
    return () => {
      alive = false;
    };
  }, [releaseId, trackId]);

  async function runCheck() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/releases/${releaseId}/lyrics-check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackId })
      });
      const payload = (await response.json().catch(() => null)) as (ReportsState & { error?: string }) | null;
      if (!response.ok || !payload?.tracks) throw new Error(payload?.error ?? "Проверка не ответила.");
      loads.set(releaseId, Promise.resolve(payload));
      setState(payload.tracks.find((track) => track.trackId === trackId) ?? null);
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "Проверка не ответила.");
    } finally {
      setBusy(false);
    }
  }

  if (state === undefined || state === null || !state.hasLyrics) return null;
  const report = state.report;

  return (
    <div className="mb-4 rounded-[16px] border border-white/10 bg-white/[0.03] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-white">
          {report ? <Verdict report={report} explicitMarked={state.explicitMarked} /> : <span className="text-white/70">AI-проверка текста ещё не запускалась</span>}
        </p>
        <div className="flex items-center gap-2 text-[12px] text-white/40">
          {state.checkedAt ? (
            <span>
              {state.checkedBy === "admin" ? "Проверял модератор" : "Проверял артист"} · {formatDate(state.checkedAt)}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void runCheck()}
            disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/12 px-3 text-[12px] font-semibold text-white/85 transition-[transform,background-color] duration-150 hover:bg-white/[0.06] active:scale-[0.97] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            {report ? "Проверить заново" : "Проверить AI"}
          </button>
        </div>
      </div>
      {error ? <p className="mt-2 text-[12px] text-rose-200">{error}</p> : null}
      {state.edits ? <EditsDetails edits={state.edits} /> : null}
      {report ? <ReportDetails report={report} explicitMarked={state.explicitMarked} /> : null}
    </div>
  );
}

function Verdict({ report, explicitMarked }: { report: LyricsCheckResult; explicitMarked: boolean }) {
  if (report.drugs) {
    return (
      <>
        <ShieldAlert className="h-4 w-4 text-rose-300" />
        <span className="text-rose-100">Опасный текст: упоминание запрещённых веществ</span>
      </>
    );
  }
  if (report.explicit && !explicitMarked) {
    return (
      <>
        <span aria-hidden className="size-1.5 rounded-full bg-amber-300" />
        Мат в тексте, а Explicit не отмечен
      </>
    );
  }
  if (report.issues.length) {
    return (
      <>
        <span aria-hidden className="size-1.5 rounded-full bg-amber-300" />
        Есть замечания: {report.issues.length}
      </>
    );
  }
  return (
    <>
      <span aria-hidden className="size-1.5 rounded-full bg-emerald-300" />
      Текст чистый
    </>
  );
}

function ReportDetails({ report, explicitMarked }: { report: LyricsCheckResult; explicitMarked: boolean }) {
  const drugs = report.issues.filter((issue) => issue.kind === "drugs");
  const rest = report.issues.filter((issue) => issue.kind !== "drugs");
  if (!report.issues.length) return null;
  return (
    <div className="mt-2.5 space-y-1.5 text-[12.5px] leading-5">
      {drugs.map((issue, index) => (
        <div key={`d-${index}`} className="rounded-[12px] border border-rose-300/20 bg-rose-500/[0.06] px-3 py-2">
          <span className="text-rose-200/80">
            {issue.line ? `Строка ${issue.line}` : "В тексте"}
            {issue.about ? ` · ${issue.about}` : ""}
          </span>
          <span className="block font-medium text-white/90">«{issue.lineText || issue.text}»</span>
          <span className="block text-white/55">Фрагмент: «{issue.text}»{issue.fix ? ` · чистый вариант строки: «${issue.fix}»` : ""}</span>
        </div>
      ))}
      {rest.length ? (
        <ul className="space-y-1">
          {rest.map((issue, index) => (
            <li key={`r-${index}`} className="flex gap-2 text-white/60">
              <span aria-hidden className={cn("mt-2 size-1.5 shrink-0 rounded-full", issue.kind === "explicit" ? "bg-amber-300" : "bg-white/35")} />
              <span>
                {issue.line ? <span className="text-white/40">Строка {issue.line}: </span> : null}
                {issue.text ? <span className="text-white/80">«{issue.text}» </span> : null}
                {issue.kind === "explicit" ? (explicitMarked ? "мат (Explicit отмечен)" : "мат — Explicit не отмечен") : issue.hint}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Drug lines the artist rewrote in the wizard: the original, the new line, and whether the audio changed too. */
function EditsDetails({ edits }: { edits: NonNullable<AdminTrackLyricsReport["edits"]> }) {
  const [showOriginal, setShowOriginal] = React.useState(false);
  const audioNote =
    edits.audioReplaced === true
      ? { tone: "text-emerald-200/85", text: "Аудио заменено после правки — проверьте, что в записи новые строки." }
      : edits.audioReplaced === false
        ? { tone: "text-rose-200", text: "Аудио не менялось: в записи, скорее всего, звучит исходный текст." }
        : { tone: "text-amber-200/90", text: "Не удалось сверить аудио — прослушайте эти строки." };
  return (
    <div className="mt-2.5 rounded-[12px] border border-amber-300/25 bg-amber-400/[0.05] px-3 py-2.5 text-[12.5px] leading-5">
      <p className="flex items-center gap-2 font-semibold text-amber-100">
        <PencilLine className="h-3.5 w-3.5" />
        Артист исправил строки после AI-проверки: {edits.edits.length}
      </p>
      <p className={cn("mt-0.5", audioNote.tone)}>{audioNote.text}</p>
      <ul className="mt-2 space-y-1.5">
        {edits.edits.map((edit, index) => (
          <li key={`${edit.line}-${index}`} className="rounded-[10px] bg-black/20 px-2.5 py-2">
            <span className="text-white/45">Строка {edit.line}{edit.mention ? ` · ${edit.mention}` : ""}</span>
            <span className="block text-white/55 line-through decoration-rose-300/60">«{edit.from}»</span>
            <span className="block font-medium text-white/90">«{edit.to}»</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => setShowOriginal((value) => !value)}
        className="mt-2 text-[12px] font-semibold text-white/60 transition-colors duration-150 hover:text-white"
      >
        {showOriginal ? "Скрыть исходный текст" : "Показать исходный текст"}
      </button>
      {showOriginal ? (
        <pre className="mt-1.5 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-[10px] bg-black/25 px-3 py-2 font-sans text-[12.5px] text-white/70">{edits.original}</pre>
      ) : null}
    </div>
  );
}
