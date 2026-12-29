"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { AdminTransferGuesses } from "@/components/admin/admin-transfer-guesses";
import { StatusNote } from "@/components/admin/catalog-transfers/transfer-status-note";
import { FileDrop, card, plain, plural, primary } from "@/components/admin/report-import/shared";
import type { AdminTransferRequest, TransferGuess } from "@/lib/catalog-transfer";
import { isTransferPending } from "@/lib/catalog-transfer-shared";
import { cn } from "@/lib/utils";
import type { ZvonkoCatalogReport } from "@/lib/zvonko-catalog";
import { BIND_PART, bindInParts } from "@/lib/zvonko-catalog-bind-client";
import type { CatalogBindingResult } from "@/lib/zvonko-catalog-binding";

const TYPES = [".xlsx", ".xls", ".csv"];

/** Zvonko's catalogue file: the request's releases are picked out of it and put into the artist's cabinet. */
export function TransferArrival({ request, busy, onAccepted, onChanged }: { request: AdminTransferRequest; busy: boolean; onAccepted: () => void; onChanged: () => Promise<void> }) {
  const [file, setFile] = React.useState<File | null>(null);
  const [found, setFound] = React.useState<Array<{ upc: string; title: string; artist: string }> | null>(null);
  const [guesses, setGuesses] = React.useState<TransferGuess[]>([]);
  const [reading, setReading] = React.useState(false);
  const [binding, setBinding] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<CatalogBindingResult | null>(null);
  const waiting = request.releases.filter(isTransferPending).length;

  const read = async (next: File | null) => {
    // Read again after an answer to «Это он?»: the old lines stay meanwhile, with the answer's error if any.
    if (next !== file) {
      setFound(null);
      setGuesses([]);
    }
    setFile(next);
    setError(null);
    if (!next) return;
    setReading(true);
    try {
      const body = new FormData();
      body.append("file", next);
      const response = await fetch("/api/admin/zvonko-catalog/preview", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as { error?: string; report?: ZvonkoCatalogReport; guesses?: TransferGuess[] } | null;
      if (!response.ok || !payload?.report) throw new Error(payload?.error ?? "Не удалось прочитать файл.");
      setFound(payload.report.notInOurs.filter((row) => row.transfer?.requestId === request.id));
      setGuesses((payload.guesses ?? []).filter((guess) => guess.requestId === request.id));
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : "Не удалось прочитать файл.");
    } finally {
      setReading(false);
    }
  };

  const bind = async () => {
    if (!file || !found?.length) return;
    setError(null);
    setBinding("");
    try {
      await bindInParts({
        file,
        userId: request.userId,
        upcs: found.map((row) => row.upc),
        onStart: (from) => setBinding(found.length > BIND_PART ? `: ${from} из ${found.length}` : ""),
        onPart: (total) => setResult(total)
      });
      setFile(null);
      setFound(null);
    } catch (bindError) {
      setError(bindError instanceof Error ? bindError.message : "Не удалось добавить релизы.");
    } finally {
      await onChanged();
      setBinding(null);
    }
  };

  return (
    <>
      {waiting > 0 ? (
        <section className={cn(card, "p-5")}>
          <h2 className="text-[17px] font-semibold text-white">Загрузите каталог Звонко</h2>
          <p className="mt-1 max-w-[70ch] text-[14px] leading-relaxed text-white/60">Когда Звонко перенесёт релизы, скачайте у них файл с каталогом и положите сюда. Мы найдём в нём релизы из этой заявки, и они появятся в кабинете артиста.</p>
          <div className="mt-4">
            <FileDrop title="Перетащите каталог Звонко" file={file} disabled={reading || binding !== null} onFile={(next) => void read(next)} accept={TYPES} kinds="Excel или CSV" />
          </div>
          {reading ? <p className="mt-4 flex items-center gap-2 text-[14px] text-white/60"><Loader2 className="h-4 w-4 animate-spin" /> Ищем релизы в файле…</p> : null}
          {found && found.length > 0 ? (
            <div className="mt-4">
              <p className="text-[15px] font-medium text-white">Нашли {found.length} из {waiting}</p>
              <ul className="mt-1.5 space-y-0.5 text-[14px] text-white/70">
                {found.slice(0, 8).map((row) => <li key={row.upc}>{row.artist} — {row.title}</li>)}
                {found.length > 8 ? <li className="text-white/50">И ещё {found.length - 8}</li> : null}
              </ul>
              <button type="button" disabled={binding !== null} onClick={() => void bind()} className={cn(primary, "mt-4")}>
                {binding !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {binding !== null ? `Добавляем${binding}` : `Добавить в кабинет: ${found.length}`}
              </button>
              <p className="mt-2 text-[13.5px] text-white/55">
                {request.status === "sent" && found.length === waiting ? "Статус сам станет «Переносится», сообщение артисту не уйдёт." : "Статус не поменяется."}
              </p>
            </div>
          ) : null}
          {found?.length === 0 && guesses.length === 0 ? <p className="mt-4 text-[14px] text-amber-200">Релизов из этой заявки в файле пока нет. Звонко их ещё не перенёс или файл старый.</p> : null}
          {request.status === "sent" && !file ? (
            <div className="mt-5 border-t border-white/[0.07] pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-[14px] text-white/60">Звонко ответил, что взял релизы в работу?</p>
                <button type="button" disabled={busy} onClick={onAccepted} className={plain}>Да, взял</button>
              </div>
              <StatusNote to="transferring" />
            </div>
          ) : null}
        </section>
      ) : null}
      {guesses.length > 0 ? <AdminTransferGuesses guesses={guesses} onChanged={async () => { await onChanged(); await read(file); }} /> : null}
      {error ? <p role="alert" className="text-[14px] text-rose-300">{error}</p> : null}
      {result ? (
        <section role="status" className={cn(card, "space-y-1 p-5 text-[14px]")}>
          <p className="text-emerald-200">Добавили {plural(result.created.length, "релиз", "релиза", "релизов")}. Артист уже видит их у себя.</p>
          {result.created.filter((item) => !item.cover).map((item) => (
            <p key={item.releaseId} className="text-amber-200">
              Нет обложки у «{item.title}».{" "}
              <Link href={`/admin/releases/${item.releaseId}`} target="_blank" className="underline underline-offset-4 hover:text-white">Загрузить</Link>
            </p>
          ))}
          {result.skipped.map((item) => <p key={item.upc} className="text-amber-200">Не добавили UPC {item.upc}: {item.reason}</p>)}
          {result.isrcSkipped.map((item) => <p key={`${item.upc}-${item.isrc}`} className="text-amber-200">ISRC {item.isrc} («{item.track}») не поставили: он уже у трека другого артиста.</p>)}
        </section>
      ) : null}
    </>
  );
}
