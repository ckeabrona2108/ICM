"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Download, FileSignature, FileText, Loader2 } from "lucide-react";

import { AdminAudioBatch } from "@/components/admin/admin-audio-batch";
import { AdminTransferReleases } from "@/components/admin/admin-transfer-releases";
import { TransferSheetView } from "@/components/catalog-transfer/transfer-sheet-view";
import type { AdminTransferRequest } from "@/lib/catalog-transfer";
import { TRANSFER_IMPRINT, TRANSFER_MAX_ARTIST_LINKS, TRANSFER_SHEET_COLUMNS, TRANSFER_STATUS_LABEL, isTransferArrived, isTransferPending, transferTrackCount, type CatalogTransferStatus } from "@/lib/catalog-transfer-shared";
import { cn } from "@/lib/utils";

const STATUS_TONE: Record<CatalogTransferStatus, string> = {
  review: "bg-sky-400/15 text-sky-200",
  changes: "bg-amber-400/15 text-amber-200",
  sent: "bg-[#7b61ff]/20 text-[#cfc4ff]",
  transferring: "bg-[#7b61ff]/20 text-[#cfc4ff]",
  done: "bg-emerald-400/15 text-emerald-200",
  rejected: "bg-rose-400/15 text-rose-200",
  withdrawn: "bg-white/10 text-white/55"
};

/** Admin wording: here Zvonko may be named. */
const ADMIN_LABEL: Record<CatalogTransferStatus, string> = { ...TRANSFER_STATUS_LABEL, sent: "Отправлено в Звонко" };

const MOVES: Record<CatalogTransferStatus, Array<{ to: CatalogTransferStatus; label: string; needsNote?: boolean; primary?: boolean }>> = {
  review: [
    { to: "sent", label: "Отправлено в Звонко", primary: true },
    { to: "changes", label: "Вернуть на правки", needsNote: true },
    { to: "rejected", label: "Отклонить", needsNote: true }
  ],
  changes: [{ to: "rejected", label: "Отклонить", needsNote: true }],
  sent: [
    { to: "transferring", label: "Звонко принял, переносится", primary: true },
    { to: "done", label: "Готово" },
    { to: "changes", label: "Вернуть на правки", needsNote: true },
    { to: "rejected", label: "Отклонить", needsNote: true }
  ],
  transferring: [
    { to: "done", label: "Готово", primary: true },
    { to: "changes", label: "Вернуть на правки", needsNote: true },
    { to: "rejected", label: "Отклонить", needsNote: true }
  ],
  done: [{ to: "transferring", label: "Открыть снова" }],
  rejected: [{ to: "review", label: "Вернуть на проверку" }],
  withdrawn: []
};

const TABS: Array<{ key: string; label: string; statuses: CatalogTransferStatus[] }> = [
  { key: "review", label: "Новые", statuses: ["review"] },
  { key: "progress", label: "В Звонко", statuses: ["sent", "transferring"] },
  { key: "changes", label: "На правках", statuses: ["changes"] },
  { key: "closed", label: "Закрытые", statuses: ["done", "rejected"] }
];

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Moscow" });

export function AdminCatalogTransfersClient({ initialRequests }: { initialRequests: AdminTransferRequest[] }) {
  const [requests, setRequests] = React.useState(initialRequests);
  const [tab, setTab] = React.useState("review");
  const [picked, setPicked] = React.useState<Set<string>>(new Set());

  const reload = async () => {
    const response = await fetch("/api/admin/catalog-transfers", { cache: "no-store" });
    const payload = (await response.json().catch(() => null)) as { requests?: AdminTransferRequest[] } | null;
    if (payload?.requests) setRequests(payload.requests);
  };

  const current = TABS.find((item) => item.key === tab) ?? TABS[0];
  const visible = requests.filter((item) => current.statuses.includes(item.status));
  const pickedLinks = requests.filter((item) => picked.has(item.id)).reduce((sum, item) => sum + (item.artistLinks?.length ?? 0), 0);
  const pickedIds = requests.filter((item) => picked.has(item.id)).map((item) => `${item.userId}:${item.id}`);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[26px] font-semibold text-white">Переносы каталога</h1>
        <p className="mt-1 max-w-3xl text-[14px] text-white/55">
          Проверьте заявку → скачайте таблицу и договор на перенос → отправьте оба файла Звонку и нажмите «Отправлено в Звонко». Когда перенос готов, загрузите каталог Звонка в{" "}
          <Link href="/admin/zvonko-catalog" className="text-[#a99bff] hover:text-white">
            «Каталог Звонко»
          </Link>{" "}
          и привяжите релизы. «Готово» нажмите сами, когда проверите, что они вышли на площадках от нас: после этого артист снимет их у прежнего дистрибьютора.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((item) => {
          const count = requests.filter((request) => item.statuses.includes(request.status)).length;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTab(item.key);
                setPicked(new Set());
              }}
              className={cn("h-9 rounded-xl px-3.5 text-[13px]", tab === item.key ? "bg-white text-[#11131b]" : "border border-white/[0.1] text-white/70 hover:text-white")}
            >
              {item.label} {count > 0 ? <span className="ml-1 opacity-60">{count}</span> : null}
            </button>
          );
        })}
        {pickedIds.length > 0 ? (
          <a
            href={`/api/admin/catalog-transfers/sheet?ids=${encodeURIComponent(pickedIds.join(","))}`}
            className="ml-auto inline-flex h-9 items-center gap-2 rounded-xl bg-[#7b61ff] px-4 text-[13px] font-semibold text-white hover:bg-[#8a52ff]"
          >
            <Download className="h-4 w-4" /> Одним файлом: {pickedIds.length}
          </a>
        ) : null}
      </div>

      {pickedLinks > TRANSFER_MAX_ARTIST_LINKS ? <p className="text-[13px] text-amber-200/80">В таблице место для карточек только {TRANSFER_MAX_ARTIST_LINKS} артистов, а в выбранных заявках их {pickedLinks}. Скачайте заявки по отдельности, иначе часть ссылок не попадёт в файл.</p> : null}
      {visible.length === 0 ? <p className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-6 text-[14px] text-white/50">Здесь пусто.</p> : null}
      {visible.map((item) => (
        <TransferCard
          key={item.id}
          request={item}
          picked={picked.has(item.id)}
          onPick={(value) =>
            setPicked((prev) => {
              const next = new Set(prev);
              if (value) next.add(item.id);
              else next.delete(item.id);
              return next;
            })
          }
          onChanged={reload}
        />
      ))}
    </div>
  );
}

function TransferCard({ request, picked, onPick, onChanged }: { request: AdminTransferRequest; picked: boolean; onPick: (value: boolean) => void; onChanged: () => Promise<void> }) {
  const [move, setMove] = React.useState<CatalogTransferStatus | null>(null);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState(request.status === "review");
  const [listed, setListed] = React.useState(false);
  const [audioOpen, setAudioOpen] = React.useState(false);
  const tracks = transferTrackCount(request);
  const contractUrl = `/api/admin/catalog-transfers/contract?id=${encodeURIComponent(`${request.userId}:${request.id}`)}`;
  const arrived = request.releases.filter((release) => release.boundReleaseId).length;
  const foreignUpc = new Set(request.foreign.upcs.map((item) => item.code));
  const foreignIsrc = new Set(request.foreign.isrcs.map((item) => item.code));
  const skipped = request.releases.filter((release) => release.skipped).length;
  const allHere = isTransferArrived(request);
  // Nothing to correct in a request whose releases are all here.
  const moves = MOVES[request.status].filter((item) => item.to !== "changes" || request.releases.some(isTransferPending));
  const chosen = moves.find((item) => item.to === move);

  const apply = async (to: CatalogTransferStatus) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/catalog-transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: request.userId, requestId: request.id, status: to, note, seenAt: request.updatedAt })
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        await onChanged();
        throw new Error(payload?.error ?? "Не удалось сменить статус.");
      }
      setMove(null);
      setNote("");
      await onChanged();
    } catch (applyError) {
      setError(applyError instanceof Error ? applyError.message : "Не удалось сменить статус.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-[#15161d] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <input type="checkbox" checked={picked} onChange={(event) => onPick(event.target.checked)} className="mt-1.5 h-4 w-4 accent-[#7b61ff]" aria-label="Выбрать для общего файла" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-medium", STATUS_TONE[request.status])}>{ADMIN_LABEL[request.status]}</span>
              <span className="text-[12.5px] text-white/40">{dateFormat.format(new Date(request.createdAt))}</span>
            </div>
            <p className="mt-1.5 text-[16px] font-semibold text-white">
              <Link href={`/admin/users/${request.userId}`} className="hover:text-[#cfc4ff]">
                {request.contractName || request.user.name || "Без имени"}
              </Link>
              <span className="ml-2 text-[13px] font-normal text-white/45">{request.user.email}</span>
            </p>
            <p className="mt-0.5 text-[13px] text-white/60">
              Из {request.previousDistributor} · релизов {request.releases.length}, треков {tracks}
              {arrived > 0 ? <span className="text-emerald-200"> · в кабинете {arrived} из {request.releases.length - skipped}</span> : null}
              {skipped > 0 ? <span className="text-amber-200"> · не переносим {skipped}</span> : null}
            </p>
            {request.guts ? (
              <p className="mt-0.5 text-[13px] text-white/60">
                Коды: <span className="font-mono text-white/85">{request.guts}</span>
              </p>
            ) : null}
            {request.contract ? (
              <p className="mt-0.5 text-[13px] text-emerald-200">
                Договор на перенос № {request.contract.number} подписан {dateFormat.format(new Date(request.contract.signedAt))}{" "}
                <a href={`${contractUrl}&view=1`} target="_blank" rel="noreferrer" className="ml-1 text-[#a99bff] hover:text-white">
                  Открыть
                </a>
              </p>
            ) : (
              <p className="mt-0.5 text-[13px] text-amber-200">Договор на перенос не подписан: заявка отправлена до того, как он появился. У артиста в этой заявке есть кнопка «Прочитать и подписать».</p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/admin/catalog-transfers/sheet?ids=${encodeURIComponent(`${request.userId}:${request.id}`)}`}
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-3.5 text-[13px] font-semibold text-[#11131b] hover:brightness-95"
          >
            <Download className="h-4 w-4" /> Скачать для Звонка
          </a>
          {request.contract ? (
            <a
              href={contractUrl}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-3.5 text-[13px] font-semibold text-[#11131b] hover:brightness-95"
            >
              <FileSignature className="h-4 w-4" /> Договор на перенос
            </a>
          ) : null}
          {request.verificationId ? (
            <a
              href={`/api/admin/verification/${encodeURIComponent(request.verificationId)}/contract/download`}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.12] px-3.5 text-[13px] text-white/80 hover:text-white"
            >
              <FileText className="h-4 w-4" /> Основной договор
            </a>
          ) : (
            <span className="inline-flex h-9 items-center rounded-xl px-2 text-[12.5px] text-amber-200">Договора нет</span>
          )}
        </div>
      </div>

      {request.foreign.upcs.length + request.foreign.isrcs.length > 0 ? (
        <div className="mt-3 flex gap-2 rounded-xl border border-rose-400/30 bg-rose-500/[0.08] px-4 py-3 text-[13px] text-rose-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            Коды уже принадлежат другому аккаунту у нас — проверьте, не чужой ли это каталог.
            {request.foreign.upcs.map((item) => (
              <p key={`u${item.code}`} className="text-rose-100/80">
                UPC {item.code} — «{item.title}»
              </p>
            ))}
            {request.foreign.isrcs.map((item) => (
              <p key={`i${item.code}`} className="text-rose-100/80">
                ISRC {item.code} — «{item.title}»
              </p>
            ))}
          </div>
        </div>
      ) : null}

      {request.claimedByOthers.length > 0 ? (
        <div className="mt-3 flex gap-2 rounded-xl border border-rose-400/30 bg-rose-500/[0.08] px-4 py-3 text-[13px] text-rose-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            Эти же релизы просит перенести другой артист. Выясните, чьи они, до отправки.
            {request.claimedByOthers.slice(0, 10).map((item) => (
              <p key={`${item.code}${item.artist}`} className="text-rose-100/80">
                UPC {item.code}: {item.artist}
              </p>
            ))}
          </div>
        </div>
      ) : null}

      {request.comment ? <p className="mt-3 text-[13px] text-white/55">Комментарий артисту: {request.comment}</p> : null}

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-[#a99bff]">
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)} className="hover:text-white">
          {expanded ? "Скрыть таблицу" : "Показать таблицу"}
        </button>
        <button type="button" aria-expanded={listed} onClick={() => setListed((value) => !value)} className="hover:text-white">
          {listed ? "Скрыть коды и релизы" : "Коды и релизы"}
        </button>
        {arrived > 0 ? (
          <button type="button" aria-expanded={audioOpen} onClick={() => setAudioOpen((value) => !value)} className="hover:text-white">
            {audioOpen ? "Скрыть аудио" : request.withoutAudio > 0 ? `Загрузить аудио: нет у ${request.withoutAudio}` : "Аудио"}
          </button>
        ) : null}
      </div>
      {audioOpen ? <AdminAudioBatch releaseIds={request.releases.flatMap((release) => release.boundReleaseId ?? [])} onDone={() => void onChanged()} /> : null}
      {listed ? <AdminTransferReleases request={request} onChanged={onChanged} /> : null}
      {expanded ? (
        <div className="mt-3 space-y-3">
          {(request.artistLinks ?? []).length > 0 ? (
            <ul className="space-y-1 text-[13px] text-white/60">
              {(request.artistLinks ?? []).map((item) => (
                <li key={item.artist} className="flex flex-wrap gap-x-3">
                  <span className="text-white/85">{item.artist}</span>
                  {([["ВК", item.vk], ["Apple Music", item.apple], ["Spotify", item.spotify]] as const).map(([name, url]) =>
                    url ? (
                      <a key={name} href={url} target="_blank" rel="noreferrer noopener" className="text-[#a99bff] hover:text-white">
                        {name}
                      </a>
                    ) : null
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-white/45">Карточки артистов не указаны</p>
          )}
          <TransferSheetView
            releases={request.releases}
            releaseHref={(release) => (release.boundReleaseId ? `/admin/releases/${release.boundReleaseId}` : null)}
            mark={(release, track, column) => {
              const name = TRANSFER_SHEET_COLUMNS[column];
              if (name === "Импринт" && release.imprint !== TRANSFER_IMPRINT) return "text-amber-200";
              if ((name === "UPC" && foreignUpc.has(release.upc)) || (name === "ISRC" && foreignIsrc.has(track.isrc))) return "text-rose-300";
              return undefined;
            }}
          />
          {request.releases.some((release) => release.imprint !== TRANSFER_IMPRINT) ? <p className="text-[13px] text-amber-200/80">Жёлтым отмечен не наш импринт: проверьте, что лейбл принадлежит артисту.</p> : null}
        </div>
      ) : null}

      {allHere && request.status === "transferring" ? (
        <p className="mt-4 text-[13px] text-emerald-200">Все релизы в кабинете. Уточните у Звонко, что они вышли на площадках от нас, и нажмите «Готово»: артисту придёт, что релизы можно снять у прежнего дистрибьютора.</p>
      ) : null}
      {moves.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {moves.map((item) => (
            <button
              key={item.to}
              type="button"
              disabled={busy}
              onClick={() => (item.needsNote || (item.to === "done" && !allHere) ? setMove(move === item.to ? null : item.to) : void apply(item.to))}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-[13px] disabled:opacity-50",
                item.primary ? "bg-[#7b61ff] font-semibold text-white hover:bg-[#8a52ff]" : "border border-white/[0.12] text-white/75 hover:text-white",
                move === item.to && "border-white/40 text-white"
              )}
            >
              {busy && !item.needsNote ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
      {chosen?.to === "done" ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-amber-200/90">
          <span>
            В кабинете {arrived} из {request.releases.length - skipped}. Сначала привяжите остальные в «Каталоге Звонко» или отметьте «Не переносим» в «Коды и релизы».
          </span>
        </div>
      ) : null}
      {chosen?.needsNote ? (
        <div className="mt-3 flex flex-wrap items-start gap-2">
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={2}
            placeholder={chosen.to === "changes" ? "Что исправить: например, у трека 3 неверный ISRC" : "Причина отказа"}
            className="min-w-[320px] flex-1 rounded-xl border border-white/[0.1] bg-black/30 p-3 text-[13px] text-white outline-none focus:border-[#7b61ff]/70"
          />
          <button type="button" disabled={busy || note.trim().length < 3} onClick={() => void apply(chosen.to)} className="h-10 rounded-xl bg-white px-4 text-[13px] font-semibold text-[#11131b] disabled:opacity-50">
            {chosen.label}
          </button>
        </div>
      ) : null}
      {error ? <p className="mt-2 text-[13px] text-rose-300">{error}</p> : null}
    </section>
  );
}
