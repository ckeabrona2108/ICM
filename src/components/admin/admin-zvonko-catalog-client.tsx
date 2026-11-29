"use client";

import * as React from "react";
import Link from "next/link";
import { Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";

import { cn } from "@/lib/utils";
import type { ZvonkoCatalogReport } from "@/lib/zvonko-catalog";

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
        active ? "border-[#7b3df5]/70 bg-[#7b3df5]/15" : "border-white/[0.08] bg-black/20",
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
        | { error?: string; report?: ZvonkoCatalogReport; fileName?: string }
        | null;
      if (!response.ok || !payload?.report) throw new Error(payload?.error ?? "Не удалось прочитать файл.");
      setReport(payload.report);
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
                  className="flex h-11 items-center gap-2 rounded-xl bg-[#7b3df5] px-5 text-[14px] font-semibold text-white hover:bg-[#8a52ff] disabled:opacity-50"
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
                    Чаще всего это релизы, выпущенные до кабинета. Если рядом указан похожий релиз, у нас он стоит с
                    другим UPC.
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
              <div className="mt-4 max-h-[560px] overflow-auto rounded-xl border border-white/[0.06]">
                <table className="w-full min-w-[720px]">
                  <thead className="sticky top-0 bg-[#15161d]">
                    <tr>
                      <th className={thClass}>Релиз в Звонко</th>
                      <th className={thClass}>UPC</th>
                      <th className={thClass}>Треков</th>
                      <th className={thClass}>Дата</th>
                      <th className={thClass}>Похожий у нас</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.notInOurs.map((row) => (
                      <tr key={row.upc} className="border-t border-white/[0.05]">
                        <td className={tdClass}>
                          {row.artist} — {row.title}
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
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
