"use client";

import * as React from "react";
import { Check, Loader2, Mic, RefreshCw, ShieldCheck, WrapText } from "lucide-react";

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
  audioKey,
  onReplaceLyrics,
  onMarkExplicit,
  onMarkDrugs
}: {
  lyrics: string;
  language: string;
  explicitMarked: boolean;
  drugsMarked: boolean;
  /** The track's audio file now: the moderator sees whether it changed after a line was rewritten. */
  audioKey?: string | null;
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

  /** «Изменить» on a typo: the text changes, the other findings stay where they are. */
  function applyOne(issue: LyricsIssue) {
    if (!result) return;
    const next = applyTypoFixes(lyrics, [issue]);
    if (next === lyrics) return;
    finish(issue, next);
  }

  function finish(issue: LyricsIssue, next: string) {
    if (!result) return;
    onReplaceLyrics(next);
    // A rewritten drug line takes every drug finding on that line with it.
    const issues = result.data.issues.filter(
      (item) => item !== issue && !(issue.kind === "drugs" && item.kind === "drugs" && item.line !== null && item.line === issue.line)
    );
    setResult({
      forText: next,
      data: { ...result.data, issues, drugs: issues.some((item) => item.kind === "drugs"), corrected: null }
    });
  }

  /** A drug line rewritten: the whole line changes, and the moderator gets the original. */
  function applyDrugLine(issue: LyricsIssue, newLine: string) {
    const value = newLine.trim();
    if (!issue.line || !value) return;
    const lines = lyrics.replace(/\r\n?/gu, "\n").split("\n");
    const current = lines[issue.line - 1] ?? "";
    if (current.trim() === value) return;
    lines[issue.line - 1] = `${current.match(/^\s*/u)?.[0] ?? ""}${value}`;
    const next = lines.join("\n");
    void fetch("/api/releases/lyrics-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "edit",
        before: lyrics,
        after: next,
        line: issue.line,
        from: current,
        to: lines[issue.line - 1],
        mention: drugIssues
          .filter((item) => item.line === issue.line)
          .map((item) => item.about || item.text)
          .filter((value, index, all) => all.indexOf(value) === index)
          .join(", "),
        audioKey: audioKey ?? null
      })
    }).catch(() => undefined);
    finish(issue, next);
  }

  const data = result && !stale ? result.data : null;
  const drugIssues = data?.issues.filter((issue) => issue.kind === "drugs") ?? [];
  // One card per line: «спайс» and «наркотики» on the same line are one thing to rewrite.
  const drugLines = groupByLine(drugIssues);
  // Once Explicit is ticked, the swear-word list has done its job and goes away.
  const otherIssues = data?.issues.filter((issue) => issue.kind !== "drugs" && !(issue.kind === "explicit" && explicitMarked)) ?? [];
  const openCount = drugLines.length + otherIssues.length;
  const clean = data ? openCount === 0 && !(data.explicit && !explicitMarked) && !data.drugs && !data.corrected : false;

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
            {clean
              ? data.explicit ? "Всё отмечено — можно отправлять" : "Текст чистый — можно отправлять"
              : `Есть что поправить: ${openCount || 1}`}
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
                {drugLines.map((group) => (
                  <DrugLineItem
                    key={`drugs-${group[0].line ?? group[0].text}-${group.map((item) => item.text).join("|")}`}
                    issues={group}
                    neighbours={neighbourLines(lyrics, group[0].line)}
                    onApply={(line) => applyDrugLine(group[0], line)}
                  />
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

function neighbourLines(lyrics: string, line: number | null): { before?: string; after?: string } {
  if (!line) return {};
  const lines = lyrics.replace(/\r\n?/gu, "\n").split("\n");
  return { before: lines[line - 2]?.trim() || undefined, after: lines[line]?.trim() || undefined };
}

/**
 * One drug line. «Изменить» opens clean variants to pick from, more on request, or the artist's own
 * line; the chosen one replaces the whole line in the text.
 */
function groupByLine(issues: LyricsIssue[]): LyricsIssue[][] {
  const groups: LyricsIssue[][] = [];
  for (const issue of issues) {
    const group = issue.line ? groups.find((items) => items[0].line === issue.line) : undefined;
    if (group) group.push(issue);
    else groups.push([issue]);
  }
  return groups;
}

function DrugLineItem({
  issues,
  neighbours,
  onApply
}: {
  issues: LyricsIssue[];
  neighbours: { before?: string; after?: string };
  onApply: (line: string) => void;
}) {
  const issue = issues[0];
  const fragments = issues.map((item) => item.text);
  const mention = issues.map((item) => item.about || item.text).filter((value, index, all) => all.indexOf(value) === index).join(", ");
  const [open, setOpen] = React.useState(false);
  const [variants, setVariants] = React.useState<string[]>(() => {
    const all = issues.flatMap((item) => (item.variants?.length ? item.variants : item.fix ? [item.fix] : []));
    // A variant must be clean of every fragment on the line, not only its own.
    return all
      .filter((value, index) => all.indexOf(value) === index)
      .filter((value) => !fragments.some((fragment) => value.toLowerCase().includes(fragment.toLowerCase())))
      .slice(0, 3);
  });
  const [picked, setPicked] = React.useState(0);
  const [own, setOwn] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const lineText = issue.lineText || issue.text;
  const choice = picked === -1 ? own.trim() : variants[picked] ?? "";

  async function more() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/releases/lyrics-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rewrite", lineText, mention: fragments.join(", "), ...neighbours })
      });
      const payload = (await response.json().catch(() => null)) as { variants?: string[]; error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Варианты сейчас не подобрались.");
      const fresh = (payload?.variants ?? []).filter(
        (value) => !variants.includes(value) && !fragments.some((fragment) => value.toLowerCase().includes(fragment.toLowerCase()))
      );
      if (!fresh.length) throw new Error("Новых вариантов не нашлось — впишите свой.");
      setVariants((current) => [...current, ...fresh].slice(-6));
      setPicked(Math.max(0, Math.min(variants.length, 6 - fresh.length)));
    } catch (moreError) {
      setError(moreError instanceof Error ? moreError.message : "Варианты сейчас не подобрались.");
    } finally {
      setLoading(false);
    }
  }

  function openPicker() {
    setOpen(true);
    if (!variants.length) {
      setPicked(-1);
      void more();
    }
  }

  return (
    <li className="rounded-[12px] bg-black/20 px-3 py-2.5 text-[12.5px] leading-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="text-white/45">
            {issue.line ? `Строка ${issue.line}` : "В тексте"}
            {mention ? ` · ${mention}` : ""}
          </span>
          <HighlightedLine line={lineText} fragments={fragments} />
        </div>
        {issue.line && !open ? <FixButton onClick={openPicker}>Изменить</FixButton> : null}
      </div>

      {open ? (
        <div className="icm-menu-pop mt-2.5 origin-top space-y-1.5">
          <p className="text-white/50">Выберите, чем заменить строку, — и перепишите её так же в аудио:</p>
          {variants.map((variant, index) => (
            <OptionRow key={variant} selected={picked === index} onSelect={() => setPicked(index)}>
              {variant}
            </OptionRow>
          ))}
          <OptionRow selected={picked === -1} onSelect={() => setPicked(-1)}>
            <input
              value={own}
              onChange={(event) => { setOwn(event.target.value); setPicked(-1); }}
              onFocus={() => setPicked(-1)}
              maxLength={200}
              placeholder="Свой вариант строки"
              className="w-full bg-transparent text-white/85 outline-none placeholder:text-white/35"
            />
          </OptionRow>
          {error ? <p className="text-rose-200/90">{error}</p> : null}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={!choice}
              onClick={() => onApply(choice)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#7b61ff] px-3.5 text-[12.5px] font-semibold text-white transition-[transform,background-color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#8b72ff] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Заменить строку
            </button>
            <FixButton onClick={() => void more()}>
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Другие варианты
            </FixButton>
            <button type="button" onClick={() => setOpen(false)} className="h-8 px-2 text-[12.5px] text-white/45 transition-colors duration-150 hover:text-white/75">
              Отмена
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function OptionRow({ selected, onSelect, children }: { selected: boolean; onSelect: () => void; children: React.ReactNode }) {
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(); } }}
      className={cn(
        "flex cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2 transition-colors duration-150",
        selected ? "border-[#7b61ff]/60 bg-[#7b61ff]/[0.08] text-white" : "border-white/[0.07] text-white/75 hover:border-white/15"
      )}
    >
      <span aria-hidden className={cn("grid size-3.5 shrink-0 place-items-center rounded-full border", selected ? "border-[#9d8bff]" : "border-white/25")}>
        {selected ? <span className="size-1.5 rounded-full bg-[#9d8bff]" /> : null}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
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

function HighlightedLine({ line, fragment, fragments }: { line: string; fragment?: string; fragments?: string[] }) {
  const marks = (fragments ?? (fragment ? [fragment] : [])).filter(Boolean);
  const lower = line.toLowerCase();
  const ranges: Array<[number, number]> = [];
  for (const value of marks) {
    const at = lower.indexOf(value.toLowerCase());
    if (at >= 0) ranges.push([at, at + value.length]);
  }
  ranges.sort((x, y) => x[0] - y[0]);
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    parts.push(line.slice(cursor, start));
    parts.push(<mark key={start} className="rounded bg-rose-400/25 px-0.5 text-rose-100">{line.slice(start, end)}</mark>);
    cursor = end;
  }
  parts.push(line.slice(cursor));
  return <span className="block font-medium text-white/85">«{parts}»</span>;
}
