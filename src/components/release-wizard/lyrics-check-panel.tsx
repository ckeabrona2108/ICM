"use client";

import * as React from "react";
import { Check, Loader2, Mic, ShieldCheck, WrapText } from "lucide-react";

import { cn } from "@/lib/utils";
import { applyTypoFixes, type LyricsCheckResult, type LyricsIssue, type LyricsIssueKind } from "@/lib/lyrics-check";

const KIND_DOT: Record<LyricsIssueKind, string> = {
  format: "bg-white/40",
  typo: "bg-amber-300",
  explicit: "bg-rose-300",
  drugs: "bg-rose-300"
};
const KIND_LABEL: Record<LyricsIssueKind, string> = {
  format: "Оформление",
  typo: "Опечатка",
  explicit: "Explicit",
  drugs: "224-ФЗ"
};

/**
 * Two buttons under the lyrics field: «Проверить текст» (format rules + AI hints) and «Разбить на
 * строки» (a pasted paragraph comes back in lines and verses). Nothing changes in the release until
 * the artist presses one of the offered fixes.
 */
export function LyricsCheckPanel({
  lyrics,
  language,
  explicitMarked,
  drugsMarked,
  onReplaceLyrics,
  onMarkExplicit,
  onMarkDrugs
}: {
  lyrics: string;
  language: string;
  explicitMarked: boolean;
  drugsMarked: boolean;
  onReplaceLyrics: (lyrics: string) => void;
  onMarkExplicit: () => void;
  onMarkDrugs: () => void;
}) {
  const [busy, setBusy] = React.useState<"check" | "layout" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<{ forText: string; data: LyricsCheckResult } | null>(null);
  const hasText = lyrics.trim().length > 0;
  const stale = Boolean(result && result.forText !== lyrics);

  async function run(action: "check" | "layout") {
    if (busy || !hasText) return;
    setBusy(action);
    setError(null);
    try {
      const response = await fetch("/api/releases/lyrics-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lyrics, language, action })
      });
      const payload = (await response.json().catch(() => null)) as (LyricsCheckResult & { lyrics?: string; error?: string }) | null;
      if (!response.ok || !payload) throw new Error(payload?.error ?? "Проверка сейчас недоступна. Попробуйте чуть позже.");
      if (action === "layout") {
        if (payload.lyrics) {
          onReplaceLyrics(payload.lyrics);
          setResult(null);
        }
      } else {
        setResult({ forText: lyrics, data: payload });
      }
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "Проверка сейчас недоступна.");
    } finally {
      setBusy(null);
    }
  }

  /** «Изменить» on one line: the text changes, the other findings stay where they are. */
  function applyOne(issue: LyricsIssue) {
    if (!result) return;
    const next = applyTypoFixes(lyrics, [issue]);
    if (next === lyrics) return;
    onReplaceLyrics(next);
    const issues = result.data.issues.filter((item) => item !== issue);
    setResult({
      forText: next,
      data: {
        ...result.data,
        issues,
        drugs: issues.some((item) => item.kind === "drugs"),
        corrected: null
      }
    });
  }

  const data = result && !stale ? result.data : null;
  const drugIssues = data?.issues.filter((issue) => issue.kind === "drugs") ?? [];
  const otherIssues = data?.issues.filter((issue) => issue.kind !== "drugs") ?? [];
  const clean = data ? data.issues.length === 0 && !data.explicit && !data.drugs : false;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void run("check")}
          disabled={!hasText || busy !== null}
          className="inline-flex h-9 items-center gap-2 rounded-full bg-[#7b61ff] px-4 text-[13px] font-semibold text-white transition-[transform,background-color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#8b72ff] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy === "check" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          {busy === "check" ? "Проверяем…" : "Проверить текст"}
        </button>
        <button
          type="button"
          onClick={() => void run("layout")}
          disabled={!hasText || busy !== null}
          title="Для текста, вставленного одним абзацем: разложит на строки и куплеты, слова не меняет"
          className="inline-flex h-9 items-center gap-2 rounded-full border border-white/12 px-4 text-[13px] font-semibold text-white/85 transition-[transform,background-color,color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-white/[0.05] hover:text-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy === "layout" ? <Loader2 className="h-4 w-4 animate-spin" /> : <WrapText className="h-4 w-4" />}
          {busy === "layout" ? "Раскладываем…" : "Разбить на строки"}
        </button>
        <span className="text-[12px] text-white/40">Бесплатно · проверка подсказывает, но не заменяет модерацию</span>
      </div>

      {error ? <p className="text-[12.5px] text-rose-200">{error}</p> : null}
      {stale ? <p className="text-[12.5px] text-white/50">Текст изменился — проверьте ещё раз.</p> : null}

      {data ? (
        <div className="icm-menu-pop origin-top rounded-[16px] border border-white/10 bg-white/[0.03] p-3.5 sm:p-4">
          <p className="flex items-center gap-2 text-[13.5px] font-semibold text-white">
            <span aria-hidden className={cn("size-1.5 rounded-full", clean ? "bg-emerald-300" : "bg-amber-300")} />
            {clean ? "Текст чистый — можно отправлять" : `Есть что поправить: ${data.issues.length || 1}`}
          </p>
          {!data.aiChecked ? (
            <p className="mt-1 text-[12px] text-white/45">Проверили только оформление: AI-проверка опечаток сейчас недоступна.</p>
          ) : null}

          {drugIssues.length ? (
            <div className="mt-3 rounded-[14px] border border-rose-300/20 bg-rose-500/[0.05] p-3">
              <p className="flex items-start gap-2 text-[13px] font-semibold text-rose-100">
                <Mic className="mt-0.5 h-4 w-4 shrink-0 text-rose-200" />
                Упоминание запрещённых веществ — нужно поменять и аудио
              </p>
              <p className="mt-1 pl-6 text-[12.5px] leading-5 text-white/60">
                По закону такие треки не выпускаются. Перезапишите эти строки в треке и замените их в тексте — текст и запись должны совпадать.
              </p>
              <ul className="mt-2.5 space-y-1.5">
                {drugIssues.map((issue, index) => (
                  <li key={`drugs-${issue.line}-${index}`} className="rounded-[12px] bg-black/20 px-3 py-2.5 text-[12.5px] leading-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-white/45">
                          {issue.line ? `Строка ${issue.line}` : "В тексте"}
                          {issue.about ? ` · ${issue.about}` : ""}
                        </span>
                        <HighlightedLine line={issue.lineText || issue.text} fragment={issue.text} />
                        {issue.fix ? (
                          <span className="mt-0.5 block text-white/60">
                            Вариант строки: <span className="text-emerald-200/90">«{issue.fix}»</span>
                          </span>
                        ) : null}
                      </div>
                      {issue.fix && issue.line ? <FixButton onClick={() => applyOne(issue)}>Изменить</FixButton> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {otherIssues.length ? (
            <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {otherIssues.map((issue, index) => (
                <li key={`${issue.kind}-${issue.line}-${index}`} className="flex gap-3 rounded-[12px] bg-white/[0.03] px-3 py-2 text-[12.5px] leading-5">
                  <span className="mt-1.5 flex shrink-0 items-center gap-1.5 text-white/45">
                    <span aria-hidden className={cn("size-1.5 rounded-full", KIND_DOT[issue.kind])} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-white/45">
                      {KIND_LABEL[issue.kind]}{issue.line ? ` · строка ${issue.line}` : ""}
                    </span>
                    {issue.text ? <span className="block truncate font-medium text-white/85">{issue.text}</span> : null}
                    <span className="block text-white/60">{issue.hint}</span>
                  </span>
                  {issue.kind === "typo" && issue.fix && issue.line ? (
                    <span className="shrink-0 self-center"><FixButton onClick={() => applyOne(issue)}>Изменить</FixButton></span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          {data.corrected || (data.explicit && !explicitMarked) || (data.drugs && !drugsMarked) ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {data.corrected ? (
                <FixButton onClick={() => { onReplaceLyrics(data.corrected ?? lyrics); setResult(null); }}>
                  Исправить оформление и опечатки
                </FixButton>
              ) : null}
              {data.explicit && !explicitMarked ? <FixButton onClick={onMarkExplicit}>Отметить Explicit</FixButton> : null}
              {data.drugs && !drugsMarked ? <FixButton onClick={onMarkDrugs}>Отметить упоминание веществ</FixButton> : null}
            </div>
          ) : null}
          {(data.explicit && explicitMarked) || (data.drugs && drugsMarked) ? (
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-emerald-200/80">
              <Check className="h-3.5 w-3.5" /> Нужные отметки уже стоят в «Версии трека».
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function FixButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/12 px-3.5 text-[12.5px] font-semibold text-white/85 transition-[transform,background-color,color] duration-150 hover:bg-white/[0.05] hover:text-white active:scale-[0.97]"
    >
      {children}
    </button>
  );
}

function HighlightedLine({ line, fragment }: { line: string; fragment: string }) {
  const at = fragment ? line.toLowerCase().indexOf(fragment.toLowerCase()) : -1;
  if (at < 0) return <span className="block font-medium text-white/85">«{line}»</span>;
  return (
    <span className="block font-medium text-white/85">
      «{line.slice(0, at)}
      <mark className="rounded bg-rose-400/25 px-0.5 text-rose-100">{line.slice(at, at + fragment.length)}</mark>
      {line.slice(at + fragment.length)}»
    </span>
  );
}
