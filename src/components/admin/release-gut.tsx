"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Check, Copy, Loader2 } from "lucide-react";

import type { ReleaseGuts } from "@/lib/gut/registry";
import { cn } from "@/lib/utils";

const small = "inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] px-2.5 text-[13px] text-white/75 hover:text-white active:scale-[0.97] disabled:opacity-50";

export function CopyGut({ text, label, children }: { text: string; label: string; children?: React.ReactNode }) {
  const [done, setDone] = React.useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        });
      }}
      className={small}
    >
      {done ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
      {children}
    </button>
  );
}

/** The GUT line of a track in «Идентификация»: copied into Zvonko from here, corrected here too. */
export function TrackGut({ releaseId, track }: { releaseId: string; track: ReleaseGuts["tracks"][number] }) {
  const router = useRouter();
  const [value, setValue] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const send = async (body: { codes?: Record<string, string>; issue?: true }) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/releases/${releaseId}/gut`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить код.");
      setValue(null);
      router.refresh();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Не удалось сохранить код.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2 align-middle">
      {value !== null ? (
        <>
          <input
            value={value}
            onChange={(event) => setValue(event.target.value.toUpperCase())}
            aria-label={`GUT трека ${track.title}`}
            placeholder="GUT200658"
            spellCheck={false}
            className="h-8 w-[120px] rounded-lg border border-white/[0.12] bg-black/25 px-2 font-mono text-[13px] text-white outline-none focus:border-[#7b61ff]/60"
          />
          <button type="button" disabled={busy} onClick={() => void send({ codes: { [track.id]: value } })} className={small}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Сохранить
          </button>
          <button type="button" disabled={busy} onClick={() => { setValue(null); setError(null); }} className={small}>Отмена</button>
        </>
      ) : (
        <>
          {track.code ? (
            <>
              <span className="font-mono text-[14px] text-white">{track.code}</span>
              <CopyGut text={track.code} label={`Скопировать ${track.code}`} />
            </>
          ) : (
            <>
              нет кода
              <button type="button" disabled={busy} onClick={() => void send({ issue: true })} className={small}>
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Выдать новый
              </button>
            </>
          )}
          <button type="button" disabled={busy} onClick={() => setValue(track.code ?? "")} className={small}>{track.code ? "Изменить" : "Вписать"}</button>
        </>
      )}
      {error ? <span role="alert" className="w-full text-[13px] text-rose-300">{error}</span> : null}
    </span>
  );
}

export interface GutAnswer {
  /** The codes are still being looked up, or the question is not answered yet. */
  pending: boolean;
  inZvonko: boolean | null;
}
export const NO_GUT_ANSWER: GutAnswer = { pending: true, inZvonko: null };
export const GUT_ANSWER_NEEDED = "Отметьте, стоит ли код GUT в Звонко.";

/** In the window that sends a release back: a code Zvonko already has must stay with this release. */
export function ReturnGutCheck({ releaseId, answer, onAnswer }: { releaseId: string; answer: GutAnswer; onAnswer: (answer: GutAnswer) => void }) {
  const [guts, setGuts] = React.useState<ReleaseGuts | null>(null);
  const report = React.useRef(onAnswer);
  report.current = onAnswer;
  React.useEffect(() => {
    let stale = false;
    report.current(NO_GUT_ANSWER);
    void fetch(`/api/admin/releases/${releaseId}/gut`)
      .then(async (response) => (response.ok ? ((await response.json()) as { guts: ReleaseGuts }).guts : null))
      .catch(() => null)
      .then((loaded) => {
        if (stale) return;
        setGuts(loaded);
        // Nothing to ask: no codes, an edit of an accepted release, or the register is out of reach.
        const ask = loaded !== null && loaded.inZvonko !== null;
        report.current({ pending: ask && !loaded.inZvonko, inZvonko: ask && loaded.inZvonko ? true : null });
      });
    return () => void (stale = true);
  }, [releaseId]);

  if (!guts || guts.inZvonko === null) return null;
  const several = guts.tracks.length > 1;
  return (
    <fieldset className="mt-3 rounded-xl border border-white/[0.1] bg-black/20 p-3">
      <legend className="sr-only">Код GUT в Звонко</legend>
      <p className="text-[14px] font-medium text-white">{several ? "Эти коды уже стоят в Звонко?" : "Этот код уже стоит в Звонко?"}</p>
      <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-[13.5px]">
        {guts.tracks.map((track) => (
          <li key={track.id} className="flex gap-3">
            <span className="shrink-0 font-mono text-white">{track.code ?? "нет кода"}</span>
            <span className="min-w-0 break-words text-white/60">{track.title}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        {([[true, "Да, стоит"], [false, "Нет, ещё не вписан"]] as const).map(([value, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={answer.inZvonko === value}
            onClick={() => onAnswer({ pending: false, inZvonko: value })}
            className={cn("h-9 rounded-lg border px-3 text-[13.5px]", answer.inZvonko === value ? "border-[#7b61ff] bg-[#7b61ff]/25 text-white" : "border-white/[0.14] text-white/75 hover:text-white")}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[13px] text-white/55">
        {answer.inZvonko === true ? "Код останется за этим релизом." : answer.inZvonko === false ? "Код ждёт релиз 30 дней, потом уйдёт следующему." : "Если в Звонко стоит другой код, сначала исправьте его в карточке трека."}
      </p>
    </fieldset>
  );
}
