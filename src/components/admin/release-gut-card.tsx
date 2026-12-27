"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Check, Copy, Loader2 } from "lucide-react";

import type { ReleaseGuts } from "@/lib/gut/registry";

function CopyButton({ text, label, children }: { text: string; label: string; children?: React.ReactNode }) {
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
      className="inline-flex h-9 min-w-9 items-center justify-center gap-2 rounded-lg border border-white/[0.12] px-2.5 text-[13px] text-white/75 hover:text-white active:scale-[0.97]"
    >
      {done ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
      {children}
    </button>
  );
}

/** The GUT code of every track, next to its name, ready to be copied into Zvonko. */
export function ReleaseGutCard({ releaseId, guts }: { releaseId: string; guts: ReleaseGuts }) {
  const router = useRouter();
  const initial = React.useMemo(() => Object.fromEntries(guts.tracks.map((track) => [track.id, track.code ?? ""])), [guts]);
  const [editing, setEditing] = React.useState(false);
  const [values, setValues] = React.useState<Record<string, string>>(initial);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const codes = guts.tracks.flatMap((track) => (track.code ? [track.code] : []));
  const missing = guts.tracks.length - codes.length;

  const send = async (body: { codes?: Record<string, string>; issue?: true; inZvonko?: boolean }) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/releases/${releaseId}/gut`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить коды.");
      setEditing(false);
      router.refresh();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Не удалось сохранить коды.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-4 rounded-2xl border border-white/[0.08] bg-[#0d0f16] px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-medium text-white/80">GUT для Звонко</h2>
        <div className="flex flex-wrap gap-2">
          {codes.length > 1 && !editing ? (
            <CopyButton text={codes.join("\n")} label="Скопировать все коды столбцом">
              Скопировать столбцом
            </CopyButton>
          ) : null}
          {!editing ? (
            <button type="button" onClick={() => { setValues(initial); setEditing(true); }} className="h-9 rounded-lg px-2.5 text-[13px] text-white/60 hover:text-white">
              {missing > 0 ? "Вписать код" : "Изменить"}
            </button>
          ) : null}
        </div>
      </div>
      {guts.hint ? <p className="mt-2 text-[13px] text-amber-200">{guts.hint}</p> : null}
      <ul className="mt-2 max-h-[340px] space-y-1.5 overflow-y-auto">
        {guts.tracks.map((track, index) => (
          <li key={track.id} className="flex items-center gap-3">
            <span className="w-5 shrink-0 text-right text-[12px] tabular-nums text-white/40">{index + 1}</span>
            <span className="min-w-0 flex-1 truncate text-[13.5px] text-white/80" title={track.title}>{track.title}</span>
            {editing ? (
              <input
                value={values[track.id] ?? ""}
                onChange={(event) => setValues((current) => ({ ...current, [track.id]: event.target.value.toUpperCase() }))}
                aria-label={`GUT трека ${track.title}`}
                placeholder="GUT200658"
                spellCheck={false}
                className="h-9 w-[130px] shrink-0 rounded-lg border border-white/[0.12] bg-black/25 px-2.5 font-mono text-[13px] text-white outline-none focus:border-[#7b61ff]/60"
              />
            ) : track.code ? (
              <>
                <span className="shrink-0 font-mono text-[14px] text-white">{track.code}</span>
                <CopyButton text={track.code} label={`Скопировать ${track.code}`} />
              </>
            ) : (
              <span className="shrink-0 text-[13px] text-white/45">нет кода</span>
            )}
          </li>
        ))}
      </ul>
      {editing || missing > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {editing ? (
            <>
              <button type="button" disabled={busy} onClick={() => void send({ codes: values })} className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#7b61ff] px-3 text-[13px] font-semibold text-white hover:bg-[#8a52ff] disabled:opacity-50">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Сохранить
              </button>
              <button type="button" disabled={busy} onClick={() => { setEditing(false); setError(null); }} className="h-9 rounded-lg border border-white/[0.12] px-3 text-[13px] text-white/70 hover:text-white">
                Отмена
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => void send({ issue: true })} className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/[0.12] px-3 text-[13px] text-white/80 hover:text-white disabled:opacity-50">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Выдать новый код
            </button>
          )}
        </div>
      ) : null}
      {guts.inZvonko !== null && !editing ? (
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[13px] text-white/75">
          <input type="checkbox" checked={guts.inZvonko} disabled={busy} onChange={(event) => void send({ inZvonko: event.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 accent-[#7b61ff]" />
          <span>
            Коды уже внесены в Звонко
            <span className="block text-white/50">{guts.inZvonko ? "Останутся за релизом, даже если он надолго уйдёт на доработку." : "Без отметки номер ждёт релиз на доработке 30 дней."}</span>
          </span>
        </label>
      ) : null}
      {error ? <p role="alert" className="mt-2 text-[13px] text-rose-300">{error}</p> : null}
    </section>
  );
}
