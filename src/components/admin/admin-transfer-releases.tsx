"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import type { AdminTransferRequest } from "@/lib/catalog-transfer";
import type { CatalogTransferRelease } from "@/lib/catalog-transfer-shared";
import { cn } from "@/lib/utils";

const FIELD = "h-10 w-full rounded-xl border border-white/[0.1] bg-black/30 px-3 font-mono text-[13px] text-white outline-none focus:border-[#7b61ff]/70";
const QUIET = "text-[13px] text-[#a99bff] hover:text-white disabled:opacity-50";
const FIRST_SHOWN = 10;

const dayFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" });

/** «Коды и релизы»: correct a wrong UPC or ISRC, or take one release out without returning the request. */
export function AdminTransferReleases({ request, onChanged }: { request: AdminTransferRequest; onChanged: () => Promise<void> }) {
  const [active, setActive] = React.useState<{ upc: string; form: "codes" | "skip" } | null>(null);
  const [all, setAll] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const editable = ["review", "sent", "transferring"].includes(request.status);
  const atZvonko = request.status === "sent" || request.status === "transferring";
  const shown = all ? request.releases : request.releases.slice(0, FIRST_SHOWN);

  const save = async (release: CatalogTransferRelease, body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/catalog-transfers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: request.userId, requestId: request.id, seenAt: request.updatedAt, upc: release.upc, ...body })
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить.");
      setActive(null);
      setNotice(done);
      await onChanged();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Не удалось сохранить.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3">
      <ul className="divide-y divide-white/[0.06]">
        {shown.map((release) => {
          const open = active?.upc === release.upc ? active.form : null;
          const toggle = (form: "codes" | "skip") => {
            setError(null);
            setNotice(null);
            setActive(open === form ? null : { upc: release.upc, form });
          };
          return (
            <li key={release.upc} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <p className={cn("truncate text-[14px]", release.skipped ? "text-white/50" : "text-white")}>
                    {release.artist} — {release.title}
                  </p>
                  <p className="text-[12.5px] text-white/50">
                    <span className="font-mono">UPC {release.upc}</span>
                    {release.boundReleaseId ? (
                      <>
                        {" · "}
                        <Link href={`/admin/releases/${release.boundReleaseId}`} className="text-emerald-200 hover:text-white">
                          в кабинете
                        </Link>
                      </>
                    ) : atZvonko && !release.skipped ? (
                      " · ждём от Звонко"
                    ) : null}
                    {release.skipped ? <span className="text-amber-200"> · не переносим: {release.skipped.reason}</span> : null}
                  </p>
                </div>
                {editable && !release.boundReleaseId ? (
                  <div className="flex gap-4">
                    {release.skipped ? (
                      <button type="button" disabled={busy} onClick={() => void save(release, { action: "restore" }, `«${release.title}» снова переносим, артисту сообщили.`)} className={QUIET}>
                        Вернуть в перенос
                      </button>
                    ) : (
                      <button type="button" aria-expanded={open !== null} onClick={() => toggle(open ?? "codes")} className={QUIET}>
                        {open ? "Закрыть" : "Изменить"}
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
              {open === "codes" ? (
                <CodesForm
                  release={release}
                  busy={busy}
                  atZvonko={atZvonko}
                  onSkip={() => setActive({ upc: release.upc, form: "skip" })}
                  onSave={(upc, isrcs) => void save(release, { action: "codes", newUpc: upc, isrcs }, atZvonko ? "Коды исправлены. Напишите об этом Звонко: в их файле остался старый код." : "Коды исправлены.")}
                />
              ) : null}
              {open === "skip" ? <SkipForm busy={busy} onSave={(reason) => void save(release, { action: "skip", reason }, `«${release.title}» не переносим, артисту сообщили.`)} /> : null}
            </li>
          );
        })}
      </ul>
      {request.releases.length > FIRST_SHOWN ? (
        <button type="button" onClick={() => setAll((value) => !value)} className={cn(QUIET, "py-3")}>
          {all ? "Свернуть" : `Показать все (${request.releases.length})`}
        </button>
      ) : null}
      {error ? <p role="alert" className="border-t border-white/[0.06] py-3 text-[13px] text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="border-t border-white/[0.06] py-3 text-[13px] text-emerald-200">{notice}</p> : null}
      {(request.edits ?? []).length > 0 ? (
        <div className="border-t border-white/[0.06] py-3 text-[12.5px] text-white/50">
          <p className="text-white/70">Что меняли</p>
          {[...(request.edits ?? [])].reverse().slice(0, 10).map((edit, index) => (
            <p key={`${edit.at}:${index}`} className="mt-1 break-words">
              {dayFormat.format(new Date(edit.at))} · {edit.text}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function CodesForm({ release, busy, atZvonko, onSkip, onSave }: { release: CatalogTransferRelease; busy: boolean; atZvonko: boolean; onSkip: () => void; onSave: (upc: string, isrcs: string[]) => void }) {
  const [upc, setUpc] = React.useState(release.upc);
  const [isrcs, setIsrcs] = React.useState(() => release.tracks.map((track) => track.isrc));
  const changed = upc.trim() !== release.upc || isrcs.some((isrc, index) => isrc.trim() !== release.tracks[index].isrc);
  return (
    <form
      className="mt-3 max-w-xl space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(upc, isrcs);
      }}
    >
      <label className="block text-[12.5px] text-white/60">
        UPC релиза
        <input value={upc} onChange={(event) => setUpc(event.target.value)} inputMode="numeric" className={cn(FIELD, "mt-1")} />
      </label>
      {release.tracks.map((track, index) => (
        <label key={index} className="block text-[12.5px] text-white/60">
          ISRC «{track.title}»
          <input value={isrcs[index]} onChange={(event) => setIsrcs((list) => list.map((item, i) => (i === index ? event.target.value : item)))} className={cn(FIELD, "mt-1 uppercase")} />
        </label>
      ))}
      <p className="text-[12.5px] text-white/50">
        Договор переподписывать не нужно: этих кодов в нём нет.{atZvonko ? " Звонко уже получил файл со старым кодом, напишите им отдельно." : ""}
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <SaveButton busy={busy} disabled={!changed}>
          Сохранить коды
        </SaveButton>
        <button type="button" onClick={onSkip} className="text-[13px] text-white/60 hover:text-white">
          Не переносить этот релиз
        </button>
      </div>
    </form>
  );
}

function SkipForm({ busy, onSave }: { busy: boolean; onSave: (reason: string) => void }) {
  const [reason, setReason] = React.useState("");
  return (
    <form
      className="mt-3 max-w-xl space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(reason);
      }}
    >
      <label className="block text-[12.5px] text-white/60">
        Причина, её увидит артист
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={2}
          placeholder="Например: прежний дистрибьютор не подтвердил права на этот релиз."
          className="mt-1 w-full rounded-xl border border-white/[0.1] bg-black/30 p-3 text-[13px] text-white outline-none focus:border-[#7b61ff]/70"
        />
      </label>
      <SaveButton busy={busy} disabled={reason.trim().length < 3}>
        Не переносить и сообщить артисту
      </SaveButton>
    </form>
  );
}

function SaveButton({ busy, disabled, children }: { busy: boolean; disabled: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={busy || disabled} className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-4 text-[13px] font-semibold text-[#11131b] disabled:opacity-50">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
}
