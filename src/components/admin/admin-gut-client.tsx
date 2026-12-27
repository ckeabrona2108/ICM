"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { ArrowLeftRight, ChevronDown, Download, ExternalLink, Loader2, RefreshCw, Search, Upload } from "lucide-react";

import { CoverThumb } from "@/components/ui/cover-thumb";
import { GUT_REMOVED_DAYS, GUT_STATUS_LABEL, type GutStatus } from "@/lib/gut/codes";
import { daysLeft, groupGuts, plural, type GutGroup } from "@/lib/gut/groups";
import type { GutListRow, GutReleaseOption, LegacyImportReport } from "@/lib/gut/registry";
import type { SheetDifference } from "@/lib/gut/sheet";
import { cn } from "@/lib/utils";

const PAGE = 60;
const card = "rounded-2xl border border-white/[0.08] bg-[#15161d]/90 p-5";
const primary = "inline-flex h-10 items-center gap-2 rounded-xl bg-[#7b61ff] px-4 text-[13.5px] font-semibold text-white hover:bg-[#8a52ff] active:scale-[0.98] disabled:opacity-50";
const plain = "inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] px-4 text-[13.5px] text-white/80 hover:text-white active:scale-[0.98] disabled:opacity-50";
const field = "h-10 w-full rounded-lg border border-white/[0.12] bg-black/25 px-3 text-[14px] text-white outline-none placeholder:text-white/35 focus:border-[#7b61ff]/60";

const TONE: Record<GutStatus, string> = {
  moderation: "bg-sky-400/[0.14] text-sky-200",
  returned: "bg-amber-400/[0.14] text-amber-200",
  shipped: "bg-emerald-400/[0.14] text-emerald-200",
  transfer: "bg-[#7b61ff]/[0.2] text-[#cfc4ff]",
  transferred: "bg-emerald-400/[0.14] text-emerald-200",
  reserved: "bg-[#7b61ff]/[0.2] text-[#cfc4ff]",
  legacy: "bg-white/[0.07] text-white/65",
  removed: "bg-rose-400/[0.12] text-rose-200",
  free: "bg-white/[0.14] text-white",
  void: "bg-white/[0.05] text-white/50"
};

type Tab = "all" | "moderation" | "returned" | "transfer" | "free" | "removed" | "check";
const isFor = (group: GutGroup, ...statuses: GutStatus[]) => statuses.includes(group.status);
const TABS: Array<{ key: Tab; label: string; test: (group: GutGroup) => boolean }> = [
  { key: "all", label: "Все", test: () => true },
  { key: "moderation", label: "На модерации", test: (group) => isFor(group, "moderation") },
  { key: "returned", label: "На доработке", test: (group) => isFor(group, "returned") },
  { key: "transfer", label: "Переносы", test: (group) => isFor(group, "transfer", "transferred", "reserved") },
  { key: "free", label: "Свободные", test: (group) => isFor(group, "free") },
  { key: "removed", label: "Удалённые", test: (group) => isFor(group, "removed", "void") },
  { key: "check", label: "Проверить", test: (group) => group.issues.length > 0 }
];

const when = (iso: string) => new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" }).format(new Date(iso));

async function post(url: string, body: FormData | Record<string, unknown>) {
  const response = await fetch(url, body instanceof FormData ? { method: "POST", body } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "Не получилось. Попробуйте ещё раз.");
  return payload ?? {};
}

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      router.refresh();
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "Не получилось. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function ImportPanel({ first, onDone }: { first: boolean; onDone: () => void }) {
  const { busy, error, run } = useAction();
  const [file, setFile] = React.useState<File | null>(null);
  const [report, setReport] = React.useState<LegacyImportReport | null>(null);
  const send = (chosen: File, apply: boolean) =>
    run(async () => {
      const form = new FormData();
      form.set("file", chosen);
      if (apply) form.set("apply", "1");
      const payload = await post("/api/admin/gut/import", form);
      setReport(payload.report as LegacyImportReport);
      if (apply) onDone();
    });
  return (
    <section className={card}>
      <h2 className="text-[16px] font-semibold text-white">{first ? "Загрузите старую таблицу, чтобы начать выдачу" : "Загрузка старой таблицы"}</h2>
      <p className="mt-1 max-w-2xl text-[13.5px] text-white/60">
        В Google-таблице: Файл → Скачать → Microsoft Excel. Сначала покажем, что получится, и ничего не запишем.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className={cn(plain, "cursor-pointer focus-within:ring-2 focus-within:ring-[#7b61ff]/60")}>
          {busy && !report ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {file ? "Выбрать другой файл" : "Выбрать файл"}
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";
              if (!chosen) return;
              setFile(chosen);
              setReport(null);
              void send(chosen, false);
            }}
          />
        </label>
        {file ? <span className="text-[13px] text-white/55">{file.name}</span> : null}
      </div>
      {error ? <p role="alert" className="mt-3 text-[13.5px] text-rose-300">{error}</p> : null}
      {report ? (
        <div className="mt-4 space-y-3 text-[13.5px] text-white/80">
          <p>
            В файле кодов: {report.codes}, последний {report.last}. Новых для реестра: {report.added}.{report.relinked > 0 ? ` Уже записанных, которым нашли релиз: ${report.relinked}.` : ""}
          </p>
          <p>
            Привяжем к релизам на сайте: {report.linkedCodes} (релизов {report.linkedReleases}). Нет на сайте, останутся строками: {report.notOnSite}. Проверить вручную: {report.issues.length}.
          </p>
          {report.repeated.length > 0 ? <p className="text-amber-200">Стоят в таблице дважды, взяли первую строку: {report.repeated.join(", ")}</p> : null}
          {report.unreadable.length > 0 ? <p className="text-amber-200">Не прочитали код в строках: {report.unreadable.map((item) => `${item.line} («${item.text}»)`).join(", ")}</p> : null}
          {report.issues.length > 0 ? (
            <ul className="max-h-[260px] space-y-1.5 overflow-y-auto rounded-xl bg-black/20 p-3">
              {report.issues.map((item) => (
                <li key={item.codes}>
                  <span className="font-mono text-white">{item.codes}</span> {[item.artist, item.title].filter(Boolean).join(" — ")}
                  <span className="block text-[13px] text-amber-200/90">{item.issue}</span>
                  {item.releases.map((release) => (
                    <a key={release.id} href={`/admin/releases/${release.id}`} target="_blank" rel="noreferrer" className="block text-[13px] text-indigo-200 underline decoration-white/25 underline-offset-4 hover:text-white">
                      Открыть на сайте: {release.details}
                    </a>
                  ))}
                </li>
              ))}
            </ul>
          ) : null}
          {report.byOwner.length > 0 ? (
            <details>
              <summary className="cursor-pointer text-white/70">Вместо псевдонима ФИО или пусто, узнали по названию и кабинету: {report.byOwner.length}. Просмотрите список</summary>
              <ul className="mt-2 max-h-[260px] space-y-1.5 overflow-y-auto rounded-xl bg-black/20 p-3">
                {report.byOwner.map((item) => (
                  <li key={item.codes}>
                    <span className="font-mono text-white">{item.codes}</span> {item.artist} — {item.title}
                    <span className="block text-[13px] text-white/55">В релизе записано: {item.recorded || "пусто"}. Кабинет: {item.owner || "без имени"}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {report.uncoded.length > 0 ? (
            <details>
              <summary className="cursor-pointer text-white/70">Приняты на сайте, но в таблице не нашлись: {report.uncoded.length}</summary>
              <ul className="mt-2 max-h-[260px] space-y-1 overflow-y-auto rounded-xl bg-black/20 p-3">
                {report.uncoded.map((item, index) => (
                  <li key={index}>{[item.artist || "без артиста", item.title].join(" — ")}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {file && report.added + report.relinked > 0 ? (
            <button type="button" disabled={busy} onClick={() => void send(file, true)} className={primary}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Записать в реестр
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ReservePanel({ onDone }: { onDone: (codes: string[]) => void }) {
  const { busy, error, run } = useAction();
  const [count, setCount] = React.useState("");
  const [artist, setArtist] = React.useState("");
  const [title, setTitle] = React.useState("");
  return (
    <form
      className={card}
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const payload = await post("/api/admin/gut", { action: "reserve", count: Number(count), artist, title });
          onDone(payload.codes as string[]);
        });
      }}
    >
      <h2 className="text-[16px] font-semibold text-white">Занять номера</h2>
      <p className="mt-1 text-[13.5px] text-white/60">Для переноса, который пришёл не через сайт. Названия треков можно вписать потом.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[120px_1fr_1fr_auto] sm:items-end">
        <label className="text-[13px] text-white/60">
          Треков
          <input required type="number" min={1} max={500} inputMode="numeric" value={count} onChange={(event) => setCount(event.target.value)} className={cn(field, "mt-1")} />
        </label>
        <label className="text-[13px] text-white/60">
          Артист
          <input required value={artist} onChange={(event) => setArtist(event.target.value)} className={cn(field, "mt-1")} />
        </label>
        <label className="text-[13px] text-white/60">
          Релиз, если известен
          <input value={title} onChange={(event) => setTitle(event.target.value)} className={cn(field, "mt-1")} />
        </label>
        <button type="submit" disabled={busy} className={primary}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Занять
        </button>
      </div>
      {error ? <p role="alert" className="mt-3 text-[13.5px] text-rose-300">{error}</p> : null}
    </form>
  );
}

const DIFF_TEXT: Record<SheetDifference["kind"], string> = {
  changed: "Записано по-разному",
  missing: "Строку удалили из таблицы",
  unknown: "Есть в таблице, нет в реестре"
};

function Differences({ items }: { items: SheetDifference[] }) {
  const { busy, error, run } = useAction();
  const resolve = (item: SheetDifference, side: "site" | "sheet") => void run(async () => void (await post("/api/admin/gut", { action: "resolve", number: item.number, side })));
  const line = (cells: string[] | null) => (cells ?? []).filter(Boolean).join(" · ") || "пусто";
  return (
    <section className={card}>
      <h2 className="text-[16px] font-semibold text-white">Расхождения с таблицей: {items.length}</h2>
      {error ? <p role="alert" className="mt-2 text-[13.5px] text-rose-300">{error}</p> : null}
      <ul className="mt-3 max-h-[420px] divide-y divide-white/[0.07] overflow-y-auto">
        {items.map((item) => (
          <li key={item.number} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="min-w-0 flex-1 basis-[320px] text-[13.5px] text-white/80">
              <p>
                <span className="font-mono text-white">{item.code}</span> <span className="text-amber-200">{DIFF_TEXT[item.kind]}</span>
              </p>
              {item.site ? <p className="mt-1 break-words"><span className="text-white/45">Сайт: </span>{line(item.site)}</p> : null}
              {item.sheet ? <p className="mt-0.5 break-words"><span className="text-white/45">Таблица: </span>{line(item.sheet)}</p> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {item.kind !== "unknown" ? (
                <button type="button" disabled={busy} onClick={() => resolve(item, "site")} className={plain}>
                  {item.kind === "missing" ? "Вернуть строку" : "Записать как на сайте"}
                </button>
              ) : null}
              <button type="button" disabled={busy} onClick={() => resolve(item, "sheet")} className={plain}>
                {item.kind === "unknown" ? "Добавить в реестр" : item.kind === "missing" ? "Не возвращать" : "Оставить как в таблице"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RowDetails({ row, isAdmin, onDone }: { row: GutListRow; isAdmin: boolean; onDone: () => void }) {
  const { busy, error, run } = useAction();
  const [values, setValues] = React.useState({ artist: row.artist ?? "", release_title: row.releaseTitle ?? "", track_title: row.trackTitle ?? "", isrc: row.isrc ?? "", upc: row.upc ?? "", note: row.note ?? "" });
  const editable = !row.linked && !row.transferId && row.source !== "release";
  const save = (extra: Record<string, unknown> = {}) =>
    void run(async () => {
      await post("/api/admin/gut", { action: "edit", number: row.number, values: { ...values, ...extra } });
      onDone();
    });
  const input = (key: keyof typeof values, label: string) => (
    <label className="text-[13px] text-white/60">
      {label}
      <input value={values[key]} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} className={cn(field, "mt-1")} />
    </label>
  );
  return (
    <div className="space-y-4 rounded-xl bg-black/20 p-4">
      {row.linked ? (
        <p className="text-[13.5px] text-white/60">Код привязан к релизу, данные берутся оттуда. Заменить код можно в карточке релиза.</p>
      ) : row.transferId ? (
        <p className="text-[13.5px] text-white/60">
          Данные берутся из заявки в разделе {isAdmin ? <Link href="/admin/catalog-transfers" className="text-[#a99bff] hover:text-white">«Переносы каталога»</Link> : "«Переносы каталога»"}.
        </p>
      ) : !editable ? null : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {input("artist", "Артист")}
            {input("release_title", "Релиз")}
            {input("track_title", "Трек")}
            {input("isrc", "ISRC")}
            {input("upc", "UPC")}
            {input("note", "Заметка для себя")}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => save()} className={primary}>Сохранить</button>
            {row.issue ? <button type="button" disabled={busy} onClick={() => save({ checked: true })} className={plain}>Проверено</button> : null}
          </div>
        </>
      )}
      {error ? <p role="alert" className="text-[13.5px] text-rose-300">{error}</p> : null}
      <ul className="space-y-1 text-[13px] text-white/55">
        {[...row.history].reverse().map((item, index) => (
          <li key={index}>
            {when(item.at)}: {item.text}
            {item.by ? ` (${item.by})` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A code of the old sheet without a release: which release on the site is it? */
function ReleasePicker({ row, onDone }: { row: GutListRow; onDone: () => void }) {
  const { busy, error, run } = useAction();
  const [query, setQuery] = React.useState("");
  const [asked, setAsked] = React.useState("");
  const [found, setFound] = React.useState<GutReleaseOption[] | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);
  React.useEffect(() => {
    let stale = false;
    setFound(null);
    setFailed(null);
    void fetch(`/api/admin/gut/releases?${new URLSearchParams({ number: String(row.number), q: asked }).toString()}`)
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as { releases?: GutReleaseOption[]; error?: string } | null;
        if (stale) return;
        if (payload?.releases) setFound(payload.releases);
        else setFailed(payload?.error ?? "Не удалось найти релизы.");
      })
      .catch(() => void (stale || setFailed("Не удалось найти релизы. Проверьте интернет.")));
    return () => void (stale = true);
  }, [row.number, asked]);
  const attach = (trackId: string) =>
    void run(async () => {
      await post("/api/admin/gut", { action: "attach", number: row.number, trackId });
      onDone();
    });
  const nothing = () =>
    void run(async () => {
      await post("/api/admin/gut", { action: "edit", number: row.number, values: { checked: true } });
      onDone();
    });
  return (
    <div className="rounded-xl bg-black/20 p-4">
      <p className="text-[14.5px] font-medium text-white">Чей это код: {row.code}?</p>
      <p className="mt-1 text-[13.5px] text-white/60">Найдите релиз, с которым этот код ушёл в Звонко, и нажмите «Привязать». Не уверены, сверьте UPC в Звонко.</p>
      {found === null && !failed ? <p className="mt-3 flex items-center gap-2 text-[13.5px] text-white/60"><Loader2 className="h-4 w-4 animate-spin" /> Ищем релизы</p> : null}
      {found?.length === 0 ? <p className="mt-3 text-[13.5px] text-white/60">{asked ? "Ничего не нашли." : "Релиза с таким названием на сайте нет."}</p> : null}
      <ul className="mt-3 divide-y divide-white/[0.07]">
        {found?.map((option) => (
          <li key={option.id} className="grid grid-cols-[52px_minmax(0,1fr)] gap-x-3 gap-y-2 py-3">
            <CoverThumb src={option.cover} className="h-[52px] w-[52px] rounded-lg" />
            <div className="min-w-0 text-[13.5px] text-white/60">
              <Link href={`/admin/releases/${option.id}`} target="_blank" className="break-words text-[14.5px] font-medium text-white underline-offset-4 hover:underline">{option.title}</Link>
              <p className="break-words">{option.artist || "Артист не записан"}</p>
              <p className="tabular-nums">UPC {option.upc ?? "нет"}{option.date ? `, выход ${option.date.split("-").reverse().join(".")}` : ""}, {option.accepted ? "принят" : "на модерации"}</p>
              {option.likely ? <p className="text-emerald-200">Скорее всего, этот: его UPC идёт по порядку между соседними кодами</p> : null}
            </div>
            <ul className="col-span-2 space-y-1.5 sm:col-span-1 sm:col-start-2">
              {option.tracks.length === 0 ? <li className="text-[13.5px] text-amber-200">В релизе нет треков, код поставить некуда.</li> : null}
              {option.tracks.map((track) => (
                <li key={track.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-3 py-1.5">
                  <span className="min-w-0 flex-1 break-words text-[13.5px] text-white/85">{track.title}</span>
                  {track.code ? <span className="font-mono text-[13px] text-white/50">{track.code}</span> : <button type="button" disabled={busy} onClick={() => attach(track.id)} className={cn(primary, "h-9 px-3")}>Привязать</button>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); setAsked(query.trim()); }}>
        <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Найти другой релиз" placeholder="Другой релиз: название, артист или UPC" className={cn(field, "min-w-0 flex-1 basis-[220px]")} />
        <button type="submit" className={plain}>Найти</button>
      </form>
      {row.issue ? <button type="button" disabled={busy} onClick={nothing} className={cn(plain, "mt-3 h-auto min-h-10 py-2 text-left")}>Релиза на сайте нет, оставить строкой</button> : null}
      {error ?? failed ? <p role="alert" className="mt-3 text-[13.5px] text-rose-300">{error ?? failed}</p> : null}
    </div>
  );
}

/** What happens to the number next, in one short line. */
function termText(group: GutGroup, now: number): string | null {
  if (group.status === "free") return "Уйдёт следующему релизу";
  if (group.freeAt) return `Освободится через ${plural(daysLeft(group.freeAt, now), "день", "дня", "дней")}`;
  if (group.status === "returned") return "Уже в Звонко, код за релизом";
  if (group.status === "moderation" && group.rows.every((row) => row.inZvonko)) return "Уже в Звонко";
  if (group.status === "void") return "Больше не выдаём";
  return null;
}

/** Forgotten when the release was sent back: Zvonko has this code, so nobody else may get it. */
function KeepButton({ releaseId }: { releaseId: string }) {
  const { busy, error, run } = useAction();
  const keep = () =>
    void run(async () => {
      const response = await fetch(`/api/admin/releases/${releaseId}/gut`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ inZvonko: true }) });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить.");
    });
  return (
    <>
      <button type="button" disabled={busy} onClick={keep} className={plain}>Код уже в Звонко, оставить за релизом</button>
      {error ? <p role="alert" className="w-full text-[13.5px] text-rose-300">{error}</p> : null}
    </>
  );
}

/** Numbers that no release on the site stands behind are given up by hand. */
function DropButtons({ group }: { group: GutGroup }) {
  const { busy, error, run } = useAction();
  const drop = (mode: "now" | "later" | "back") => void run(async () => void (await post("/api/admin/gut", { action: "drop", mode, numbers: group.rows.map((row) => row.number) })));
  if (group.rows.some((row) => row.linked || row.transferId || row.source === "release")) return null;
  const gone = ["free", "removed", "void"].includes(group.status);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {gone ? (
        <button type="button" disabled={busy} onClick={() => drop("back")} className={plain}>Снова используется</button>
      ) : (
        <>
          {group.status === "reserved" ? <button type="button" disabled={busy} onClick={() => drop("now")} className={plain}>Отменить бронь</button> : null}
          <button type="button" disabled={busy} onClick={() => drop("later")} className={plain}>Удалён, освободить через {GUT_REMOVED_DAYS} дней</button>
        </>
      )}
      {error ? <p role="alert" className="w-full text-[13.5px] text-rose-300">{error}</p> : null}
    </div>
  );
}

const canPick = (row: GutListRow) => row.status === "legacy" && !row.linked && !row.transferId;

function GroupRow({ group, cover, now, isAdmin, open, onToggle }: { group: GutGroup; isAdmin: boolean; cover: string | null; now: number; open: boolean; onToggle: () => void }) {
  const [track, setTrack] = React.useState<number | null>(null);
  const term = termText(group, now);
  const moving = group.kind === "transfer" || group.kind === "reserved";
  const title = group.title || (group.kind === "transfer" ? "Перенос каталога" : group.kind === "reserved" ? "Занятые номера" : "Без названия");
  const free = group.status === "free";
  return (
    <li className="border-t border-white/[0.06]">
      <button type="button" aria-expanded={open} onClick={onToggle} className="grid w-full grid-cols-[44px_minmax(0,1fr)_20px] items-center gap-x-3 gap-y-2 px-4 py-3 text-left hover:bg-white/[0.025] md:grid-cols-[44px_minmax(0,1fr)_170px_210px_20px]">
        {moving ? (
          <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#7b61ff]/[0.16] text-[#cfc4ff]"><ArrowLeftRight className="h-4 w-4" /></span>
        ) : (
          <CoverThumb src={free ? null : cover} className="h-11 w-11 rounded-lg" />
        )}
        <span className="min-w-0">
          <span className="block truncate text-[14.5px] font-medium text-white">{free ? "Свободный номер" : title}</span>
          <span className="block truncate text-[13px] text-white/55">
            {free ? (group.title || group.artist ? `Раньше: ${[group.artist, group.title].filter(Boolean).join(" — ")}` : "Никому не выдан") : `${group.artist || "Артист не указан"} · ${plural(group.rows.length, "трек", "трека", "треков")}`}
          </span>
        </span>
        <ChevronDown className={cn("h-4 w-4 text-white/40 transition-transform md:order-last", open && "rotate-180")} />
        <span className="col-start-2 break-words font-mono text-[13.5px] text-white/90 md:col-start-auto">{group.codes}</span>
        <span className="col-start-2 md:col-start-auto">
          <span className={cn("inline-block rounded-md px-2 py-1 text-[12.5px]", TONE[group.status])}>{GUT_STATUS_LABEL[group.status]}</span>
          {term ? <span className="mt-1 block text-[12.5px] text-white/50">{term}</span> : null}
        </span>
        {group.issues.length > 0 ? <span className="col-start-2 text-[13px] text-amber-200 md:order-last md:col-span-3">{group.issues.join("; ")}</span> : null}
      </button>
      {open ? (
        <div className="space-y-3 px-4 pb-4 md:pl-[72px]">
          {group.rows.length === 1 && canPick(group.rows[0]!) ? <ReleasePicker row={group.rows[0]!} onDone={onToggle} /> : null}
          <ul className="rounded-xl bg-black/20">
            {group.rows.map((row, index) => (
              <li key={row.number} className="border-t border-white/[0.05] first:border-t-0">
                <button type="button" aria-expanded={track === row.number} onClick={() => setTrack(track === row.number ? null : row.number)} className="grid w-full grid-cols-[96px_minmax(0,1fr)] items-baseline gap-x-3 px-3 py-2.5 text-left text-[13.5px] hover:bg-white/[0.03] md:grid-cols-[96px_minmax(0,1fr)_auto]">
                  <span className="font-mono text-white">{row.code}</span>
                  <span className="min-w-0 break-words text-white/80">{row.trackTitle ?? (group.rows.length > 1 ? `Трек ${index + 1}` : (row.releaseTitle ?? "Без названия"))}{row.note ? <span className="block text-[12.5px] text-white/50">{row.note}</span> : null}</span>
                  <span className="col-start-2 font-mono text-[12.5px] text-white/50 md:col-start-auto">{[row.isrc, row.upc].filter(Boolean).join(" · ")}</span>
                </button>
                {track === row.number ? <div className="space-y-3 px-3 pb-3">{group.rows.length > 1 && canPick(row) ? <ReleasePicker row={row} onDone={() => setTrack(null)} /> : null}<RowDetails row={row} isAdmin={isAdmin} onDone={() => setTrack(null)} /></div> : null}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            {group.releaseId && group.rows.every((row) => row.linked) ? <Link href={`/admin/releases/${group.releaseId}`} className={plain}>Открыть релиз</Link> : null}
            {group.releaseId && group.status === "returned" && group.freeAt ? <KeepButton releaseId={group.releaseId} /> : null}
            <DropButtons group={group} />
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function AdminGutClient({
  rows,
  ready,
  next,
  now,
  isAdmin,
  covers,
  sheet
}: {
  rows: GutListRow[];
  ready: boolean;
  next: string | null;
  /** The server's clock: the same on both sides of rendering. */
  now: number;
  isAdmin: boolean;
  covers: Record<string, string>;
  sheet: { configured: boolean; url: string | null; syncedAt: string | null; error: string | null; differences: SheetDifference[] };
}) {
  const { busy, error, run } = useAction();
  const [tab, setTab] = React.useState<Tab>("all");
  const [query, setQuery] = React.useState("");
  const [shown, setShown] = React.useState(PAGE);
  const [panel, setPanel] = React.useState<"import" | "reserve" | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const [taken, setTaken] = React.useState<string[] | null>(null);

  const search = React.useDeferredValue(query).trim().toLowerCase();
  const inTab = TABS.find((item) => item.key === tab)!.test;
  const groups = React.useMemo(() => groupGuts(rows), [rows]);
  const found = React.useMemo(
    () => groups.filter((group) => inTab(group) && (!search || group.codes.toLowerCase().includes(search) || group.rows.some((row) => [row.code, row.artist, row.releaseTitle, row.trackTitle, row.isrc, row.upc, row.note].some((value) => value?.toLowerCase().includes(search))))),
    [groups, inTab, search]
  );
  const count = (...statuses: GutStatus[]) => rows.filter((row) => statuses.includes(row.status)).length;
  const toCheck = groups.filter((group) => group.issues.length > 0).length;

  return (
    <div className="space-y-4">
      {!ready ? <ImportPanel first onDone={() => setPanel(null)} /> : null}

      {ready ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setPanel(panel === "reserve" ? null : "reserve")} className={primary}>Занять номера</button>
          <a href="/api/admin/gut/download" className={plain}><Download className="h-4 w-4" /> Скачать Excel</a>
          <button type="button" onClick={() => setPanel(panel === "import" ? null : "import")} className={plain}><Upload className="h-4 w-4" /> Загрузить таблицу</button>
          {sheet.configured ? (
            <>
              {sheet.url ? <a href={sheet.url} target="_blank" rel="noreferrer" className={plain}><ExternalLink className="h-4 w-4" /> Google-таблица</a> : null}
              <button type="button" disabled={busy} onClick={() => void run(async () => void (await post("/api/admin/gut", { action: "sync" })))} className={plain}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Сверить сейчас
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {ready ? (
        <p className={cn("text-[13px]", sheet.error || error ? "text-rose-300" : "text-white/50")} role={sheet.error || error ? "alert" : undefined}>
          {error ?? sheet.error ?? (sheet.configured ? (sheet.syncedAt ? `Google-таблица сверена ${when(sheet.syncedAt)}, расхождений: ${sheet.differences.length}` : "Google-таблица ещё не сверялась.") : "Google-таблица не подключена: коды пока только здесь.")}
        </p>
      ) : null}

      {panel === "import" && ready ? <ImportPanel first={false} onDone={() => setPanel(null)} /> : null}
      {panel === "reserve" ? <ReservePanel onDone={(codes) => { setTaken(codes); setPanel(null); }} /> : null}
      {taken ? (
        <p role="status" className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.08] px-4 py-3 text-[14px] text-emerald-100">
          Заняты номера: <span className="font-mono">{taken.length > 1 ? `${taken[0]} – ${taken[taken.length - 1]}` : taken[0]}</span>
        </p>
      ) : null}
      {sheet.differences.length > 0 ? <Differences items={sheet.differences} /> : null}

      {ready ? (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Следующий номер", next ?? "—"],
            ["Свободные", count("free")],
            ["На доработке", count("returned")],
            ["Под переносы", count("transfer", "reserved")]
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-white/[0.08] bg-[#15161d]/90 px-4 py-3">
              <dt className="text-[13px] text-white/55">{label}</dt>
              <dd className="mt-0.5 text-[19px] font-semibold tabular-nums text-white">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {rows.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#15161d]/90">
          <div className="space-y-3 p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
              <input value={query} onChange={(event) => { setQuery(event.target.value); setShown(PAGE); }} aria-label="Поиск по реестру" placeholder="Код, артист, название, ISRC или UPC" className={cn(field, "pl-9")} />
            </div>
            <div className="flex flex-wrap gap-1">
              {TABS.map((item) => (
                <button key={item.key} type="button" aria-pressed={tab === item.key} onClick={() => { setTab(item.key); setShown(PAGE); }} className={cn("h-9 rounded-lg px-3 text-[13px]", tab === item.key ? "bg-white/[0.12] text-white" : "text-white/60 hover:text-white")}>
                  {item.label}
                  {item.key === "check" && toCheck > 0 ? <span className="ml-1 text-amber-200">{toCheck}</span> : null}
                </button>
              ))}
            </div>
          </div>
          <ul>
            {found.slice(0, shown).map((group) => (
              <GroupRow key={group.key} group={group} now={now} isAdmin={isAdmin} cover={group.releaseId ? (covers[group.releaseId] ?? null) : null} open={open === group.key} onToggle={() => setOpen(open === group.key ? null : group.key)} />
            ))}
          </ul>
          {found.length === 0 ? <p className="border-t border-white/[0.06] px-4 py-8 text-center text-[14px] text-white/50">{search ? "Ничего не нашли." : "Здесь пока пусто."}</p> : null}
          {found.length > shown ? (
            <div className="border-t border-white/[0.06] p-4 text-center">
              <button type="button" onClick={() => setShown((value) => value + PAGE)} className={plain}>Показать ещё {Math.min(PAGE, found.length - shown)}</button>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
