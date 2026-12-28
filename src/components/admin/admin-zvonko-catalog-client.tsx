"use client";

import * as React from "react";
import Link from "next/link";
import { Download, FileSpreadsheet, Link2, Loader2, Search, Upload, X } from "lucide-react";

import { AdminAudioBatch } from "@/components/admin/admin-audio-batch";
import { AdminTransferGuesses } from "@/components/admin/admin-transfer-guesses";
import type { TransferGuess } from "@/lib/catalog-transfer";
import { cn } from "@/lib/utils";
import type { ZvonkoCatalogReport } from "@/lib/zvonko-catalog";
import type { CatalogBindingResult } from "@/lib/zvonko-catalog-binding";

type TabKey = "fill" | "conflict" | "unmatched" | "notInZvonko" | "notInOurs";

const cardClass = "rounded-2xl border border-white/[0.08] bg-[#15161d]/90 p-5";
const thClass = "px-3 py-2 text-left text-[12px] font-medium uppercase tracking-wide text-white/45";
const tdClass = "px-3 py-2 align-top text-[13px] text-white/85";

function downloadCsv(fileName: string, header: string[], rows: Array<Array<string | number | null | undefined>>) {
  const escape = (value: string | number | null | undefined) => {
    const text = String(value ?? "");
    return /[";\n]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text;
  };
  const csv = [header, ...rows].map((row) => row.map(escape).join(";")).join("\n");
  const blob = new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function Stat({ label, value, tone, active, onClick }: {
  label: string;
  value: number;
  tone?: "good" | "warn" | "bad";
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        "rounded-xl border px-4 py-3 text-left transition-colors",
        active ? "border-[#7b61ff]/70 bg-[#7b61ff]/15" : "border-white/[0.08] bg-black/20",
        onClick && !active && "hover:border-white/20"
      )}
    >
      <p
        className={cn(
          "text-[22px] font-semibold tabular-nums",
          tone === "good" && "text-emerald-300",
          tone === "warn" && "text-amber-300",
          tone === "bad" && "text-rose-300",
          !tone && "text-white"
        )}
      >
        {value.toLocaleString("ru-RU")}
      </p>
      <p className="mt-0.5 text-[12px] text-white/55">{label}</p>
    </button>
  );
}

/** Releases bound by one request. */
const BIND_PART = 20;

type BindUser = { id: string; name: string; email: string; releaseCount: number };

function BindPanel({ file, report, onBound }: {
  file: File;
  report: ZvonkoCatalogReport;
  onBound: () => Promise<void>;
}) {
  const [filter, setFilter] = React.useState("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [userQuery, setUserQuery] = React.useState("");
  const [users, setUsers] = React.useState<BindUser[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [user, setUser] = React.useState<BindUser | null>(null);
  const [binding, setBinding] = React.useState(false);
  const [progress, setProgress] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<CatalogBindingResult | null>(null);

  const filterKey = filter.trim().toLowerCase();
  const visible = React.useMemo(
    () =>
      filterKey
        ? report.notInOurs.filter((row) => `${row.artist} ${row.title} ${row.upc}`.toLowerCase().includes(filterKey))
        : report.notInOurs,
    [report, filterKey]
  );
  const allVisibleSelected = visible.length > 0 && visible.every((row) => selected.has(row.upc));
  const [transfersComplete, setTransfersComplete] = React.useState(0);
  // Releases an artist asked to transfer to us, grouped by his request.
  const transferGroups = React.useMemo(() => {
    const groups = new Map<string, { requestId: string; userId: string; userName: string; upcs: string[] }>();
    for (const row of report.notInOurs) {
      if (!row.transfer) continue;
      const group = groups.get(row.transfer.requestId) ?? { ...row.transfer, upcs: [] };
      group.upcs.push(row.upc);
      groups.set(row.transfer.requestId, group);
    }
    return [...groups.values()];
  }, [report]);

  React.useEffect(() => {
    const query = userQuery.trim();
    if (user || query.length < 2) {
      setUsers([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const response = await fetch(`/api/admin/users?perPage=8&q=${encodeURIComponent(query)}`, {
          signal: controller.signal
        });
        const payload = (await response.json().catch(() => null)) as { items?: BindUser[] } | null;
        setUsers(payload?.items ?? []);
      } catch {
        // aborted or offline: keep the previous list
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [userQuery, user]);

  const bind = async () => {
    if (!user || selected.size === 0) return;
    setBinding(true);
    setError(null);
    setResult(null);
    try {
      // In parts: covers are looked up one by one, and a big catalogue would outlast one request.
      const upcs = [...selected];
      const total: CatalogBindingResult = { created: [], skipped: [], isrcSkipped: [] };
      let complete = 0;
      for (let from = 0; from < upcs.length; from += BIND_PART) {
        setProgress(upcs.length > BIND_PART ? `${from} из ${upcs.length}` : "");
        const part = upcs.slice(from, from + BIND_PART);
        const body = new FormData();
        body.append("file", file);
        body.append("userId", user.id);
        body.append("upcs", JSON.stringify(part));
        const response = await fetch("/api/admin/zvonko-catalog/bind", { method: "POST", body });
        const payload = (await response.json().catch(() => null)) as ({ error?: string; transfersComplete?: number } & Partial<CatalogBindingResult>) | null;
        if (!response.ok || !payload?.created) throw new Error(`${payload?.error ?? "Не удалось привязать релизы."}${from > 0 ? ` Первые ${from} обработаны, остальные выбраны: нажмите ещё раз.` : ""}`);
        total.created.push(...payload.created);
        total.skipped.push(...(payload.skipped ?? []));
        total.isrcSkipped.push(...(payload.isrcSkipped ?? []));
        complete += Number(payload.transfersComplete ?? 0);
        setResult({ ...total });
        setTransfersComplete(complete);
        setSelected(new Set(upcs.slice(from + BIND_PART)));
      }
      await onBound();
    } catch (bindError) {
      setError(bindError instanceof Error ? bindError.message : "Не удалось привязать релизы.");
    } finally {
      setProgress("");
      setBinding(false);
    }
  };

  return (
    <div className="mt-4 space-y-4">
      {transferGroups.length > 0 ? (
        <div className="rounded-xl border border-emerald-300/30 bg-emerald-400/[0.07] p-4">
          <p className="text-[14px] font-semibold text-white">Пришли релизы по заявкам на перенос</p>
          <div className="mt-2 space-y-2">
            {transferGroups.map((group) => (
              <div key={group.requestId} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className="text-white/80">
                  {group.userName} · релизов из заявки в файле: {group.upcs.length}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setUser({ id: group.userId, name: group.userName, email: "", releaseCount: 0 });
                    setSelected(new Set(group.upcs));
                  }}
                  className="h-8 rounded-lg bg-emerald-400/20 px-3 text-[12.5px] font-medium text-emerald-100 hover:bg-emerald-400/30"
                >
                  Выбрать артиста и релизы
                </button>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-white/50">После привязки релизы появятся в кабинете артиста. «Готово» в заявке нажмите сами, когда они выйдут на площадках.</p>
        </div>
      ) : null}
      <div className="rounded-xl border border-[#7b61ff]/30 bg-[#7b61ff]/[0.07] p-4">
        <p className="text-[14px] font-semibold text-white">Привязать к кабинету артиста</p>
        <p className="mt-1 text-[12px] text-white/55">
          Релизы появятся у артиста как «на площадках»: название, треки, UPC и ISRC из файла, обложка с Apple Music или
          Deezer. Ничего заново не отгружается, оплата и лимит тарифа не тратятся. Аудио загрузите после привязки: скачайте релизы из Звонко и перетащите их сюда.
        </p>
        <div className="mt-3 flex flex-wrap items-start gap-3">
          {user ? (
            <div className="flex h-11 items-center gap-2 rounded-xl border border-white/[0.12] bg-black/25 px-4 text-[14px] text-white">
              <span className="max-w-[320px] truncate">
                {user.name || "Без имени"} {user.email ? <span className="text-white/45">· {user.email}</span> : null}
              </span>
              <button type="button" onClick={() => setUser(null)} className="text-white/50 hover:text-white" aria-label="Сменить артиста">
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="relative w-full max-w-[360px]">
              <div className="flex h-11 items-center gap-2 rounded-xl border border-white/[0.12] bg-black/25 px-3">
                {searching ? <Loader2 className="h-4 w-4 animate-spin text-white/50" /> : <Search className="h-4 w-4 text-white/50" />}
                <input
                  value={userQuery}
                  onChange={(event) => setUserQuery(event.target.value)}
                  placeholder="Артист: имя или email"
                  className="h-full w-full bg-transparent text-[14px] text-white outline-none placeholder:text-white/35"
                />
              </div>
              {users.length > 0 ? (
                <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-white/[0.12] bg-[#1b1c24] shadow-xl">
                  {users.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setUser(item);
                        setUsers([]);
                      }}
                      className="block w-full px-3 py-2 text-left text-[13px] text-white/85 hover:bg-white/[0.06]"
                    >
                      {item.name || "Без имени"}
                      <span className="block text-[11px] text-white/45">
                        {item.email} · релизов: {item.releaseCount}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          )}
          <button
            type="button"
            onClick={() => void bind()}
            disabled={binding || !user || selected.size === 0}
            className="flex h-11 items-center gap-2 rounded-xl bg-[#7b61ff] px-5 text-[14px] font-semibold text-white hover:bg-[#8a52ff] disabled:opacity-50"
          >
            {binding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
            {binding && progress ? `Привязываем: ${progress}` : `Привязать ${selected.size}`}
          </button>
        </div>
        {error ? <p className="mt-3 text-[13px] text-rose-300">{error}</p> : null}
        {result ? (
          <div className="mt-3 space-y-1 text-[13px]">
            <p className="text-emerald-300">
              Привязано: {result.created.length}
              {result.created.some((item) => !item.cover)
                ? `, без обложки: ${result.created.filter((item) => !item.cover).length}`
                : ""}
              .{transfersComplete > 0 ? (
                <>
                  {" "}
                  Заявок на перенос, где пришли все релизы: {transfersComplete}. Проверьте, что релизы вышли на площадках, и нажмите «Готово» в{" "}
                  <Link href="/admin/catalog-transfers" className="underline hover:text-white">
                    «Переносах каталога»
                  </Link>
                  .
                </>
              ) : null}
            </p>
            {result.created.map((item) => (
              <p key={item.releaseId}>
                <ReleaseLink id={item.releaseId}>{item.title}</ReleaseLink>{" "}
                <span className="text-white/40">
                  UPC {item.upc} · треков {item.tracks}
                  {item.cover ? "" : " · обложку загрузите в карточке"}
                </span>
              </p>
            ))}
            {result.created.length > 0 && !binding ? (
              <details className="pt-1">
                <summary className="cursor-pointer text-[#a99bff] hover:text-white">Загрузить аудио этих релизов</summary>
                <AdminAudioBatch releaseIds={result.created.map((item) => item.releaseId)} />
              </details>
            ) : null}
            {result.skipped.map((item) => (
              <p key={item.upc} className="text-amber-200">
                Пропущен UPC {item.upc}: {item.reason}
              </p>
            ))}
            {result.isrcSkipped.map((item) => (
              <p key={`${item.upc}-${item.isrc}`} className="text-amber-200">
                ISRC {item.isrc} («{item.track}») не поставлен: он уже у трека другого артиста.
              </p>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex h-10 max-w-[360px] items-center gap-2 rounded-xl border border-white/[0.12] bg-black/20 px-3">
        <Search className="h-4 w-4 text-white/45" />
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Фильтр: артист, название, UPC"
          className="h-full w-full bg-transparent text-[13px] text-white outline-none placeholder:text-white/35"
        />
      </div>

      <div className="max-h-[560px] overflow-auto rounded-xl border border-white/[0.06]">
        <table className="w-full min-w-[760px]">
          <thead className="sticky top-0 bg-[#15161d]">
            <tr>
              <th className={thClass}>
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={(event) =>
                    setSelected((prev) => {
                      const next = new Set(prev);
                      for (const row of visible) {
                        if (event.target.checked) next.add(row.upc);
                        else next.delete(row.upc);
                      }
                      return next;
                    })
                  }
                />
              </th>
              <th className={thClass}>Релиз в Звонко</th>
              <th className={thClass}>UPC</th>
              <th className={thClass}>Треков</th>
              <th className={thClass}>Дата</th>
              <th className={thClass}>Похожий у нас</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.upc} className="border-t border-white/[0.05]">
                <td className={tdClass}>
                  <input
                    type="checkbox"
                    checked={selected.has(row.upc)}
                    onChange={(event) =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (event.target.checked) next.add(row.upc);
                        else next.delete(row.upc);
                        return next;
                      })
                    }
                  />
                </td>
                <td className={tdClass}>
                  {row.artist} — {row.title}
                  {row.transfer ? <p className="text-[11px] text-emerald-300">Заявка на перенос — {row.transfer.userName}</p> : null}
                </td>
                <td className={cn(tdClass, "font-mono")}>{row.upc}</td>
                <td className={tdClass}>{row.tracks}</td>
                <td className={tdClass}>{row.releaseDate ?? "—"}</td>
                <td className={tdClass}>
                  {row.similar.length === 0
                    ? "—"
                    : row.similar.map((item) => (
                        <p key={item.releaseId}>
                          <ReleaseLink id={item.releaseId}>{item.title}</ReleaseLink>{" "}
                          <span className="text-white/40">{item.upc ?? "без UPC"}</span>
                        </p>
                      ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReleaseLink({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <Link href={`/admin/releases/${id}`} className="text-[#b79bff] hover:text-white" target="_blank">
      {children}
    </Link>
  );
}

export function AdminZvonkoCatalogClient() {
  const [file, setFile] = React.useState<File | null>(null);
  const [report, setReport] = React.useState<ZvonkoCatalogReport | null>(null);
  const [guesses, setGuesses] = React.useState<TransferGuess[]>([]);
  const [fileName, setFileName] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [applying, setApplying] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<TabKey>("fill");
  const [excluded, setExcluded] = React.useState<Set<string>>(new Set());
  const [replace, setReplace] = React.useState<Set<string>>(new Set());

  const check = React.useCallback(async (source: File) => {
    setLoading(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", source);
      const response = await fetch("/api/admin/zvonko-catalog/preview", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as
        | { error?: string; report?: ZvonkoCatalogReport; guesses?: TransferGuess[]; fileName?: string }
        | null;
      if (!response.ok || !payload?.report) throw new Error(payload?.error ?? "Не удалось прочитать файл.");
      setReport(payload.report);
      setGuesses(payload.guesses ?? []);
      setFileName(payload.fileName ?? source.name);
      setExcluded(new Set());
      setReplace(new Set());
    } catch (checkError) {
      setError(checkError instanceof Error ? checkError.message : "Не удалось прочитать файл.");
    } finally {
      setLoading(false);
    }
  }, []);

  const fillRows = React.useMemo(() => report?.tracks.filter((row) => row.outcome === "fill") ?? [], [report]);
  const conflictRows = React.useMemo(
    () => report?.tracks.filter((row) => row.outcome === "conflict" || row.outcome === "taken") ?? [],
    [report]
  );
  const selectedFills = fillRows.filter((row) => !excluded.has(row.trackId));
  const selectedReplacements = conflictRows.filter((row) => row.outcome === "conflict" && replace.has(row.trackId));
  const toWrite = selectedFills.length + selectedReplacements.length;

  const apply = async () => {
    if (!file || toWrite === 0) return;
    setApplying(true);
    setError(null);
    setNotice(null);
    try {
      const fills = [
        ...selectedFills.map((row) => ({ trackId: row.trackId, isrc: row.isrc })),
        ...selectedReplacements.map((row) => ({ trackId: row.trackId, isrc: row.isrc, replace: true }))
      ];
      const response = await fetch("/api/admin/zvonko-catalog/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fills, sourceFileName: fileName })
      });
      const payload = (await response.json().catch(() => null)) as
        | { error?: string; updated?: number; skipped?: Array<{ reason: string }> }
        | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось дописать ISRC.");
      const skipped = payload?.skipped?.length ?? 0;
      setNotice(
        `Дописано ISRC: ${payload?.updated ?? 0}.` + (skipped > 0 ? ` Пропущено: ${skipped} (код уже стоит или занят).` : "")
      );
      await check(file);
    } catch (applyError) {
      setError(applyError instanceof Error ? applyError.message : "Не удалось дописать ISRC.");
    } finally {
      setApplying(false);
    }
  };

  const totals = report?.totals;

  return (
    <div className="space-y-5">
      <section className={cardClass}>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.12] bg-black/25 px-4 text-[14px] text-white/85 hover:border-white/25">
            <FileSpreadsheet className="h-4 w-4 text-white/60" />
            <span className="max-w-[320px] truncate">{file ? file.name : "Выбрать файл (.xlsx, .csv)"}</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(event) => {
                const next = event.target.files?.[0] ?? null;
                setFile(next);
                setNotice(null);
                if (next) void check(next);
              }}
            />
          </label>
          {file ? (
            <button
              type="button"
              onClick={() => void check(file)}
              disabled={loading}
              className="flex h-11 items-center gap-2 rounded-xl border border-white/[0.12] px-4 text-[14px] text-white/80 hover:text-white disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Проверить ещё раз
            </button>
          ) : null}
        </div>
        <p className="mt-3 text-[12px] text-white/45">
          Звонко → Ваша музыка → Все релизы → выгрузка каталога. Нужны колонки upc, isrc и track_name.
        </p>
        {error ? <p className="mt-3 text-[13px] text-rose-300">{error}</p> : null}
        {notice ? <p className="mt-3 text-[13px] text-emerald-300">{notice}</p> : null}
      </section>

      {loading && !report ? (
        <div className="flex items-center gap-2 text-[14px] text-white/60">
          <Loader2 className="h-4 w-4 animate-spin" /> Сверяем с релизами…
        </div>
      ) : null}

      {report && totals ? (
        <>
          {file ? <AdminTransferGuesses guesses={guesses} onChanged={() => check(file)} /> : null}
          <section className={cardClass}>
            <p className="text-[14px] text-white/70">
              В файле {report.fileRows.toLocaleString("ru-RU")} треков в {report.fileReleases.toLocaleString("ru-RU")} релизах.
              ISRC у одобренных треков после дописывания:{" "}
              <span className="font-semibold text-white">
                {totals.approvedTracksWithIsrcAfter} из {totals.approvedTracks}
              </span>
              .
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <Stat label="Допишем ISRC" value={totals.fill} tone="good" active={tab === "fill"} onClick={() => setTab("fill")} />
              <Stat
                label="ISRC расходится"
                value={totals.conflict + totals.taken}
                tone={totals.conflict + totals.taken > 0 ? "warn" : undefined}
                active={tab === "conflict"}
                onClick={() => setTab("conflict")}
              />
              <Stat
                label="Трек не нашли в релизе"
                value={totals.unmatchedTracks}
                tone={totals.unmatchedTracks > 0 ? "warn" : undefined}
                active={tab === "unmatched"}
                onClick={() => setTab("unmatched")}
              />
              <Stat
                label="Не дошли до Звонко"
                value={totals.notInZvonko + totals.withoutUpc}
                tone={totals.notInZvonko + totals.withoutUpc > 0 ? "bad" : undefined}
                active={tab === "notInZvonko"}
                onClick={() => setTab("notInZvonko")}
              />
              <Stat label="Есть в Звонко, нет у нас" value={totals.notInOurs} active={tab === "notInOurs"} onClick={() => setTab("notInOurs")} />
            </div>
            <p className="mt-3 text-[12px] text-white/45">Уже совпадает: {totals.same}.</p>
          </section>

          {tab === "fill" ? (
            <section className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[17px] font-semibold text-white">Допишем ISRC</h2>
                  <p className="mt-1 text-[13px] text-white/55">
                    У этих треков кода нет. Пишем только в пустые поля; снимите галочку, если трек сопоставлен неверно.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void apply()}
                  disabled={applying || toWrite === 0}
                  className="flex h-11 items-center gap-2 rounded-xl bg-[#7b61ff] px-5 text-[14px] font-semibold text-white hover:bg-[#8a52ff] disabled:opacity-50"
                >
                  {applying ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Дописать {toWrite} ISRC
                </button>
              </div>
              {fillRows.length === 0 ? (
                <p className="mt-4 text-[14px] text-white/55">Все сопоставленные треки уже с ISRC.</p>
              ) : (
                <div className="mt-4 max-h-[560px] overflow-auto rounded-xl border border-white/[0.06]">
                  <table className="w-full min-w-[760px]">
                    <thead className="sticky top-0 bg-[#15161d]">
                      <tr>
                        <th className={thClass}>
                          <input
                            type="checkbox"
                            checked={excluded.size === 0}
                            onChange={(event) =>
                              setExcluded(event.target.checked ? new Set() : new Set(fillRows.map((row) => row.trackId)))
                            }
                          />
                        </th>
                        <th className={thClass}>Релиз</th>
                        <th className={thClass}>Трек у нас</th>
                        <th className={thClass}>Трек в Звонко</th>
                        <th className={thClass}>ISRC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fillRows.map((row) => (
                        <tr key={row.trackId} className="border-t border-white/[0.05]">
                          <td className={tdClass}>
                            <input
                              type="checkbox"
                              checked={!excluded.has(row.trackId)}
                              onChange={(event) =>
                                setExcluded((prev) => {
                                  const next = new Set(prev);
                                  if (event.target.checked) next.delete(row.trackId);
                                  else next.add(row.trackId);
                                  return next;
                                })
                              }
                            />
                          </td>
                          <td className={tdClass}>
                            <ReleaseLink id={row.releaseId}>
                              {row.artist} — {row.releaseTitle}
                            </ReleaseLink>
                            <p className="text-[11px] text-white/40">UPC {row.upc}</p>
                          </td>
                          <td className={tdClass}>{row.trackTitle}</td>
                          <td className={cn(tdClass, "text-white/55")}>{row.zvonkoTitle}</td>
                          <td className={cn(tdClass, "font-mono")}>{row.isrc}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          {tab === "conflict" ? (
            <section className={cardClass}>
              <h2 className="text-[17px] font-semibold text-white">ISRC расходится</h2>
              <p className="mt-1 text-[13px] text-white/55">
                У трека уже стоит другой код. По умолчанию оставляем наш; отметьте «Заменить», если прав Звонко.
              </p>
              {conflictRows.length === 0 ? (
                <p className="mt-4 text-[14px] text-white/55">Расхождений нет.</p>
              ) : (
                <div className="mt-4 overflow-auto rounded-xl border border-white/[0.06]">
                  <table className="w-full min-w-[760px]">
                    <thead>
                      <tr>
                        <th className={thClass}>Релиз</th>
                        <th className={thClass}>Трек</th>
                        <th className={thClass}>У нас</th>
                        <th className={thClass}>В Звонко</th>
                        <th className={thClass}>Заменить</th>
                      </tr>
                    </thead>
                    <tbody>
                      {conflictRows.map((row) => (
                        <tr key={`${row.trackId}-${row.isrc}`} className="border-t border-white/[0.05]">
                          <td className={tdClass}>
                            <ReleaseLink id={row.releaseId}>
                              {row.artist} — {row.releaseTitle}
                            </ReleaseLink>
                          </td>
                          <td className={tdClass}>{row.trackTitle}</td>
                          <td className={cn(tdClass, "font-mono")}>{row.currentIsrc ?? "—"}</td>
                          <td className={cn(tdClass, "font-mono")}>
                            {row.isrc}
                            {row.takenBy ? <p className="font-sans text-[11px] text-amber-300">уже у {row.takenBy}</p> : null}
                          </td>
                          <td className={tdClass}>
                            {row.outcome === "conflict" ? (
                              <input
                                type="checkbox"
                                checked={replace.has(row.trackId)}
                                onChange={(event) =>
                                  setReplace((prev) => {
                                    const next = new Set(prev);
                                    if (event.target.checked) next.add(row.trackId);
                                    else next.delete(row.trackId);
                                    return next;
                                  })
                                }
                              />
                            ) : (
                              <span className="text-white/40">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {selectedReplacements.length > 0 ? (
                <p className="mt-3 text-[13px] text-amber-200">
                  Замена попадёт в общую кнопку «Дописать» на вкладке «Допишем ISRC».
                </p>
              ) : null}
            </section>
          ) : null}

          {tab === "unmatched" ? (
            <section className={cardClass}>
              <h2 className="text-[17px] font-semibold text-white">Трек не нашли в релизе</h2>
              <p className="mt-1 text-[13px] text-white/55">
                UPC совпал, а такого трека в нашем релизе нет: состав или названия разошлись. Код проставьте вручную в
                карточке релиза или исправьте релиз.
              </p>
              <div className="mt-4 overflow-auto rounded-xl border border-white/[0.06]">
                <table className="w-full min-w-[760px]">
                  <thead>
                    <tr>
                      <th className={thClass}>Релиз</th>
                      <th className={thClass}>Трек в Звонко</th>
                      <th className={thClass}>ISRC</th>
                      <th className={thClass}>Треки у нас</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.unmatchedTracks.map((row) => (
                      <tr key={`${row.upc}-${row.isrc}-${row.rowNumber}`} className="border-t border-white/[0.05]">
                        <td className={tdClass}>
                          <ReleaseLink id={row.releaseId}>
                            {row.artist} — {row.releaseTitle}
                          </ReleaseLink>
                          <p className="text-[11px] text-white/40">UPC {row.upc}</p>
                        </td>
                        <td className={tdClass}>{row.zvonkoTitle}</td>
                        <td className={cn(tdClass, "font-mono")}>{row.isrc}</td>
                        <td className={cn(tdClass, "text-white/55")}>
                          {row.ourTracks.length > 0 ? row.ourTracks.join(" · ") : "треков нет"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {tab === "notInZvonko" ? (
            <section className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[17px] font-semibold text-white">Не дошли до Звонко</h2>
                  <p className="mt-1 text-[13px] text-white/55">
                    Релиз принят у нас, а в каталоге Звонко такого UPC нет. Проверьте отгрузку: возможно, релиз нужно
                    загрузить заново или UPC в карточке неверный.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      "ne-doshli-do-zvonko.csv",
                      ["Артист", "Релиз", "UPC", "Дата релиза", "Ссылка"],
                      [...report.notInZvonko, ...report.withoutUpc].map((row) => [
                        row.artist,
                        row.title,
                        row.upc ?? "",
                        row.date ?? "",
                        `${window.location.origin}/admin/releases/${row.releaseId}`
                      ])
                    )
                  }
                  className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] px-4 text-[13px] text-white/80 hover:text-white"
                >
                  <Download className="h-4 w-4" /> CSV
                </button>
              </div>
              <div className="mt-4 max-h-[560px] overflow-auto rounded-xl border border-white/[0.06]">
                <table className="w-full min-w-[640px]">
                  <thead className="sticky top-0 bg-[#15161d]">
                    <tr>
                      <th className={thClass}>Релиз</th>
                      <th className={thClass}>UPC</th>
                      <th className={thClass}>Дата релиза</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...report.notInZvonko, ...report.withoutUpc].map((row) => (
                      <tr key={row.releaseId} className="border-t border-white/[0.05]">
                        <td className={tdClass}>
                          <ReleaseLink id={row.releaseId}>
                            {row.artist} — {row.title}
                          </ReleaseLink>
                        </td>
                        <td className={cn(tdClass, "font-mono")}>
                          {row.upc ?? <span className="font-sans text-rose-300">нет UPC</span>}
                        </td>
                        <td className={tdClass}>{row.date ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {tab === "notInOurs" ? (
            <section className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[17px] font-semibold text-white">Есть в Звонко, нет у нас</h2>
                  <p className="mt-1 text-[13px] text-white/55">
                    Чаще всего это релизы, выпущенные до кабинета или загруженные через личку. Отметьте релизы артиста и
                    привяжите их к его кабинету. Если рядом указан похожий релиз, у нас он стоит с другим UPC.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      "est-v-zvonko-net-u-nas.csv",
                      ["UPC", "Артист", "Релиз", "Треков", "Дата релиза", "Похожий у нас"],
                      report.notInOurs.map((row) => [
                        row.upc,
                        row.artist,
                        row.title,
                        row.tracks,
                        row.releaseDate ?? "",
                        row.similar.map((item) => `${item.title} (${item.upc ?? "без UPC"})`).join(", ")
                      ])
                    )
                  }
                  className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] px-4 text-[13px] text-white/80 hover:text-white"
                >
                  <Download className="h-4 w-4" /> CSV
                </button>
              </div>
              {file ? <BindPanel file={file} report={report} onBound={() => check(file)} /> : null}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
