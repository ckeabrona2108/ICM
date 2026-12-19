"use client";

import { Check, Disc3, ExternalLink, Loader2, Pause, Play, Plus, Settings2, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { PartnerBeatFiles } from "@/components/dashboard/partner-beat-files";
import { ShowcaseLicensesEditor } from "@/components/dashboard/partner-showcase-fields";
import { PartnerShowcasePhotoField } from "@/components/dashboard/partner-showcase-photo-field";
import { PageSection } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  BEAT_FILE_KINDS,
  MAX_BEATS,
  beatPreviewPath,
  licenseFiles,
  type BeatFileKind,
  type BeatRow,
  type BeatStoreSettings
} from "@/lib/beat-store-shared";
import type { BeatInput, License } from "@/lib/partner-showcase-schema";

type BeatsData = { beats: BeatRow[]; settings: BeatStoreSettings; showcase: { exists: boolean; published: boolean } };

const endpoint = "/api/partner/beats";
const fieldClass = "ux-control min-w-0 font-normal";
const rub = (amount: number) => `${amount.toLocaleString("ru-RU")} ₽`;

async function send(body: unknown) {
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !result) throw new Error(typeof result?.error === "string" ? result.error : "Не удалось сохранить.");
  return result;
}

function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`block min-w-0 space-y-1.5 text-sm font-medium text-white ${wide ? "sm:col-span-2" : ""}`}>
      <span className="block">{label}</span>
      {children}
      {hint ? <span className="block text-xs font-normal leading-relaxed text-white/55">{hint}</span> : null}
    </label>
  );
}

function Modal({ label, title, onClose, children, footer }: { label: string; title: ReactNode; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  return createPortal(
    <div className="dashboard-ui fixed inset-0 z-[140] flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={label} onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-[760px] flex-col overflow-hidden rounded-t-[28px] border border-white/[0.09] bg-[#141624] shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:rounded-[28px]">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1">{title}</div>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="grid size-9 shrink-0 place-items-center rounded-xl text-white/55 hover:bg-white/[0.06] hover:text-white">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] px-5 py-4 sm:px-6">{footer}</div>
      </div>
    </div>,
    document.body
  );
}

function Steps({ step }: { step: "info" | "files" }) {
  const item = (index: number, label: string, active: boolean, done: boolean) => (
    <span className={`flex items-center gap-2 text-sm ${active ? "text-white" : "text-white/45"}`}>
      <span className={`grid size-6 place-items-center rounded-full text-xs font-semibold ${done ? "bg-emerald-400/20 text-emerald-300" : active ? "bg-[var(--ux-accent)] text-white" : "bg-white/[0.08]"}`}>
        {done ? <Check className="size-3.5" aria-hidden /> : index}
      </span>
      {label}
    </span>
  );
  return (
    <div className="mt-2 flex items-center gap-3">
      {item(1, "Данные", step === "info", step === "files")}
      <span className="h-px w-8 bg-white/15" aria-hidden />
      {item(2, "Файлы", step === "files", false)}
    </div>
  );
}

/**
 * One beat in its own window. A new one goes step by step: the data, then the files; an existing one opens
 * with two tabs. The grid behind stays tidy.
 */
function BeatDialog({ initial, kinds, defaultAuthor, onSaved, onDeleted, onClose }: {
  initial: BeatRow | null;
  kinds: BeatFileKind[];
  defaultAuthor: string;
  onSaved: (beat: BeatRow) => void;
  onDeleted: (id: string) => void;
  onClose: () => void;
}) {
  const creating = !initial;
  const [beat, setBeat] = useState<BeatRow | null>(initial);
  const [step, setStep] = useState<"info" | "files">("info");
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const formId = "beat-info-form";

  const close = useCallback(() => {
    if (uploading && !window.confirm("Файл ещё загружается. Закрыть и прервать загрузку?")) return;
    onClose();
  }, [uploading, onClose]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const get = (name: string) => String(form.get(name) ?? "").trim();
    const bpm = Number(get("bpm"));
    const input: BeatInput = {
      title: get("title"), coverUrl: get("coverUrl"), author: get("author"), genre: get("genre"),
      bpm: Number.isInteger(bpm) && bpm > 0 ? bpm : null, musicalKey: get("musicalKey"), url: get("url")
    };
    setPending(true);
    setError("");
    try {
      const result = await send({ action: "save", id: beat?.id, beat: input });
      const saved = result.beat as BeatRow;
      setBeat(saved);
      onSaved(saved);
      if (creating) setStep("files");
      else onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось сохранить.");
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!beat || !window.confirm(`Удалить бит «${beat.title}» и его файлы? Покупатели, которым файлы уже выданы, больше не смогут их скачать.`)) return;
    setPending(true);
    setError("");
    try {
      await send({ action: "delete", id: beat.id });
      onDeleted(beat.id);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось удалить.");
      setPending(false);
    }
  }

  const title = (
    <>
      <h2 className="truncate text-lg font-semibold text-white">{creating ? "Новый бит" : beat?.title}</h2>
      {creating ? <Steps step={step} /> : (
        <div className="mt-3 inline-flex rounded-xl bg-white/[0.05] p-1" role="tablist">
          {(["info", "files"] as const).map((tab) => (
            <button key={tab} type="button" role="tab" aria-selected={step === tab} onClick={() => setStep(tab)}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${step === tab ? "bg-white/[0.12] text-white" : "text-white/55 hover:text-white"}`}>
              {tab === "info" ? "Данные" : "Файлы"}
            </button>
          ))}
        </div>
      )}
    </>
  );

  const hasPreview = Boolean(beat?.files.preview || beat?.url);
  const footer = step === "info" ? (
    <>
      {!creating ? (
        <Button type="button" variant="outline" disabled={pending} onClick={() => void remove()} className="mr-auto">
          <Trash2 aria-hidden /> Удалить бит
        </Button>
      ) : <span className="mr-auto" />}
      <Button type="button" variant="outline" onClick={close}>Отмена</Button>
      <Button type="submit" form={formId} className="ux-button-primary" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {creating ? "Дальше: файлы" : "Сохранить"}
      </Button>
    </>
  ) : (
    <>
      <p className={`mr-auto text-xs ${hasPreview ? "text-white/50" : "text-amber-200"}`}>
        {hasPreview ? "Бит на витрине. Файлы для покупателей можно добавить позже." : "Загрузите превью с тегом — без него бит не виден на витрине."}
      </p>
      <Button type="button" className="ux-button-primary" disabled={uploading} onClick={close}>Готово</Button>
    </>
  );

  return (
    <Modal label={creating ? "Новый бит" : `Бит «${beat?.title}»`} title={title} onClose={close} footer={footer}>
      {step === "info" ? (
        <form id={formId} onSubmit={submit} aria-label="Данные бита">
          <fieldset disabled={pending} className="grid gap-5 sm:grid-cols-[170px_minmax(0,1fr)]">
            <PartnerShowcasePhotoField name="coverUrl" label="Обложка" shape="square" value={beat?.coverUrl}
              hint="Квадрат. Без обложки покажем ваш логотип." />
            <div className="grid min-w-0 content-start gap-4 sm:grid-cols-2">
              <Field label="Название бита" wide>
                <Input name="title" required maxLength={120} defaultValue={beat?.title} className={fieldClass} placeholder="Например, Night Drive" />
              </Field>
              <Field label="ФИО автора — для договора" wide
                hint="Так автор и лицензиар будут указаны в PDF-договоре покупателя. Для самозанятого или ИП — как в документах.">
                <Input name="author" required maxLength={160} defaultValue={beat?.author || defaultAuthor} className={fieldClass} placeholder="Например, Северов Олег Игоревич" />
              </Field>
              <Field label="Жанр"><Input name="genre" maxLength={60} defaultValue={beat?.genre} className={fieldClass} placeholder="trap" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="BPM"><Input name="bpm" type="number" min={1} max={999} defaultValue={beat?.bpm ?? ""} className={fieldClass} placeholder="140" /></Field>
                <Field label="Тональность"><Input name="musicalKey" maxLength={24} defaultValue={beat?.musicalKey} className={fieldClass} placeholder="Am" /></Field>
              </div>
              <Field label="Ссылка · необязательно" wide hint="Если бит уже есть на SoundCloud или YouTube. Иначе загрузите превью на следующем шаге.">
                <Input name="url" type="url" maxLength={500} defaultValue={beat?.url} className={fieldClass} placeholder="https://" />
              </Field>
            </div>
          </fieldset>
        </form>
      ) : beat ? (
        <div className="space-y-3">
          <p className="text-sm leading-6 text-white/60">
            Превью с тегом играет на витрине. Остальные файлы хранятся закрыто: покупатель скачает только файлы своей лицензии
            по личной ссылке, после того как вы нажмёте «Оплачено — выдать файлы» в заявке.
          </p>
          <PartnerBeatFiles bare beatId={beat.id} kinds={kinds} state={{ files: beat.files, soldOut: beat.soldOut }} onBusy={setUploading}
            onChange={(state) => {
              const next = { ...beat, files: state.files };
              setBeat(next);
              onSaved(next);
            }} />
        </div>
      ) : null}
      {error ? <p role="alert" className="mt-4 text-sm text-red-300">{error}</p> : null}
    </Modal>
  );
}

function BeatCard({ beat, fromPrice, playing, onPlay, onOpen }: {
  beat: BeatRow;
  fromPrice: number | null;
  playing: boolean;
  onPlay: () => void;
  onOpen: () => void;
}) {
  const preview = Boolean(beat.files.preview);
  const visible = preview || Boolean(beat.url);
  const tags = [beat.genre, beat.bpm ? `${beat.bpm} BPM` : "", beat.musicalKey].filter(Boolean).join(" · ");
  const status = beat.soldOut ? { text: "Продан", tone: "bg-black/60 text-white" }
    : visible ? { text: "На витрине", tone: "bg-emerald-950/70 text-emerald-200" }
    : { text: "Нет превью", tone: "bg-amber-950/70 text-amber-100" };
  return (
    <li className="group min-w-0">
      <div className="relative aspect-square overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.04]">
        <button type="button" onClick={onOpen} aria-label={`Открыть бит «${beat.title}»`} className="absolute inset-0 grid place-items-center">
          {beat.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={beat.coverUrl} alt="" className="size-full object-cover transition duration-300 group-hover:scale-[1.03]" />
          ) : <Disc3 aria-hidden className="size-12 text-white/25" />}
        </button>
        <span className={`pointer-events-none absolute left-2.5 top-2.5 rounded-full px-2 py-0.5 text-[11px] font-semibold backdrop-blur ${status.tone}`}>{status.text}</span>
        {preview ? (
          <button type="button" onClick={onPlay} aria-label={playing ? "Пауза" : `Слушать «${beat.title}»`}
            className={`absolute bottom-2.5 left-2.5 grid size-11 place-items-center rounded-full bg-[var(--ux-accent)] text-white shadow-lg transition ${playing ? "opacity-100" : "opacity-90 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"}`}>
            {playing ? <Pause className="size-5" aria-hidden /> : <Play className="ml-0.5 size-5" aria-hidden />}
          </button>
        ) : null}
      </div>
      <button type="button" onClick={onOpen} className="mt-2.5 block w-full min-w-0 text-left">
        <span className="block truncate font-semibold text-white">{beat.title}</span>
        <span className="block truncate text-xs text-white/50">{tags || beat.author}</span>
      </button>
      <button type="button" onClick={onOpen}
        className="mt-2 flex h-10 w-full items-center justify-center rounded-xl border border-[var(--ux-accent)]/60 text-sm font-semibold text-white transition hover:bg-[var(--ux-accent)]/15">
        {fromPrice !== null ? `от ${rub(fromPrice)}` : "Изменить"}
      </button>
    </li>
  );
}

/** «Мои биты»: a tidy grid of beats like a beat store; each opens in its own window to edit. */
export function PartnerBeats({ siteUrl }: { siteUrl: string }) {
  const [data, setData] = useState<BeatsData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState<BeatRow | "new" | null>(null);
  const [licencesOpen, setLicencesOpen] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(endpoint, { cache: "no-store" });
    const result = await response.json().catch(() => null) as BeatsData & { error?: string } | null;
    if (!response.ok || !result) throw new Error(result?.error || "Раздел временно недоступен.");
    setData(result);
  }, []);

  useEffect(() => {
    load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Раздел временно недоступен."));
  }, [load]);

  useEffect(() => () => audio.current?.pause(), []);

  const licenses = data?.settings.licenses;
  const kinds = useMemo(() => {
    const given = new Set<string>((licenses ?? []).flatMap((license) => licenseFiles(license)));
    return BEAT_FILE_KINDS.filter((kind) => kind === "preview" || given.has(kind));
  }, [licenses]);

  function play(beat: BeatRow) {
    if (!audio.current) audio.current = new Audio();
    const player = audio.current;
    if (playing === beat.id) {
      player.pause();
      setPlaying(null);
      return;
    }
    player.src = beatPreviewPath(beat.id);
    player.onended = () => setPlaying(null);
    void player.play().then(() => setPlaying(beat.id), () => setPlaying(null));
  }

  if (!data) {
    return (
      <PageSection>
        {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : <p className="flex items-center gap-2 text-sm text-white/60"><Loader2 className="size-4 animate-spin" aria-hidden /> Загружаем биты…</p>}
      </PageSection>
    );
  }

  const ready = Boolean(data.settings.rulesAcceptedAt) && data.settings.licenses.length > 0;
  const full = data.beats.length >= MAX_BEATS;
  const canAdd = ready && data.showcase.exists && !full;
  const defaultAuthor = data.beats[0]?.author || data.settings.licensor;
  const prices = data.settings.licenses.map((license) => license.amount).filter((amount) => amount > 0);
  const fromPrice = prices.length ? Math.min(...prices) : null;

  const licencesEditor = (
    <ShowcaseLicensesEditor
      key={`${data.settings.rulesAcceptedAt ?? "new"}-${data.settings.licenses.length}`}
      initial={{ licenses: data.settings.licenses, licensor: data.settings.licensor, rulesAccepted: Boolean(data.settings.rulesAcceptedAt) }}
      pending={pending}
      onSave={(settings: { licenses: License[]; licensor: string; rulesAccepted: boolean }) => {
        setPending(true);
        setError("");
        setNotice("");
        void send({ action: "settings", settings }).then(
          (result) => {
            setData((current) => current && { ...current, settings: result.settings as BeatStoreSettings });
            setLicencesOpen(false);
            setNotice("Лицензии сохранены. На витрине они уже обновились.");
          },
          (reason: unknown) => setError(reason instanceof Error ? reason.message : "Не удалось сохранить.")
        ).finally(() => setPending(false));
      }}
    />
  );

  return (
    <div className="space-y-5">
      <PageSection className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-white">Мои биты <span className="text-white/40">{data.beats.length} / {MAX_BEATS}</span></h1>
            <p className="mt-1 text-sm text-white/60">Добавили бит — он сразу на витрине. Нажмите на бит, чтобы изменить данные или файлы.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.showcase.published && siteUrl ? (
              <Button asChild variant="outline"><a href={siteUrl} target="_blank" rel="noreferrer"><ExternalLink aria-hidden /> Витрина</a></Button>
            ) : null}
            <Button type="button" className="ux-button-primary" disabled={!canAdd} onClick={() => setOpen("new")}>
              <Plus aria-hidden /> Добавить бит
            </Button>
          </div>
        </div>
        {!data.showcase.exists ? (
          <p className="rounded-xl border border-amber-300/25 bg-amber-300/[0.06] p-3 text-sm text-amber-100">
            Биты показываются на вашей витрине. <Link href="/dashboard/partner/showcase" className="font-semibold underline underline-offset-4">Создайте витрину</Link>, чтобы загружать биты.
          </p>
        ) : !data.showcase.published ? (
          <p className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm text-white/70">
            Витрина ещё не опубликована: биты можно загружать уже сейчас, на странице они появятся после публикации.
          </p>
        ) : null}
        {full ? <p className="text-sm text-white/55">Загружено {MAX_BEATS} битов — удалите старый, чтобы добавить новый.</p> : null}
        {notice ? <p role="status" className="text-sm text-emerald-300">{notice}</p> : null}
        {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}

        {!ready ? (
          <p className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm leading-6 text-white/70">
            <span className="font-semibold text-white">Сначала лицензии.</span> Нажмите ниже «Взять стандартный набор», поправьте цены,
            примите правила продажи и сохраните — после этого можно добавлять биты.
          </p>
        ) : data.beats.length ? (
          <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
            {data.beats.map((beat) => (
              <BeatCard key={beat.id} beat={beat} fromPrice={beat.soldOut ? null : fromPrice} playing={playing === beat.id}
                onPlay={() => play(beat)} onOpen={() => setOpen(beat)} />
            ))}
            {canAdd ? (
              <li>
                <button type="button" onClick={() => setOpen("new")}
                  className="grid aspect-square w-full place-items-center rounded-2xl border border-dashed border-white/15 text-white/50 transition hover:border-[var(--ux-accent)]/60 hover:text-white">
                  <span className="grid justify-items-center gap-2 text-sm font-medium"><Plus className="size-7" aria-hidden /> Добавить бит</span>
                </button>
              </li>
            ) : null}
          </ul>
        ) : (
          <button type="button" disabled={!canAdd} onClick={() => setOpen("new")}
            className="grid w-full place-items-center gap-2 rounded-2xl border border-dashed border-white/15 px-6 py-14 text-center text-white/55 transition hover:border-[var(--ux-accent)]/60 hover:text-white disabled:pointer-events-none">
            <Disc3 className="size-9" aria-hidden />
            <span className="font-semibold text-white">Загрузите первый бит</span>
            <span className="text-sm">Обложка, название и превью с тегом — пара минут.</span>
          </button>
        )}
      </PageSection>

      {ready ? (
        <PageSection className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-white">Лицензии</h2>
              <p className="mt-1 text-sm text-white/55">Общие для всех битов.</p>
            </div>
            <Button type="button" variant="outline" onClick={() => setLicencesOpen((value) => !value)}>
              <Settings2 aria-hidden /> {licencesOpen ? "Свернуть" : "Настроить"}
            </Button>
          </div>
          <ul className="flex flex-wrap gap-2">
            {data.settings.licenses.map((license, index) => (
              <li key={index} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm">
                <span className="font-medium text-white">{license.title}</span>
                <span className="ml-2 text-white/55">{rub(license.amount)}</span>
              </li>
            ))}
          </ul>
        </PageSection>
      ) : null}
      {!ready || licencesOpen ? licencesEditor : null}

      {open ? (
        <BeatDialog
          initial={open === "new" ? null : open}
          kinds={kinds}
          defaultAuthor={defaultAuthor}
          onClose={() => setOpen(null)}
          onSaved={(beat) => setData((current) => current && {
            ...current,
            beats: current.beats.some((item) => item.id === beat.id)
              ? current.beats.map((item) => item.id === beat.id ? beat : item)
              : [beat, ...current.beats]
          })}
          onDeleted={(id) => {
            if (playing === id) {
              audio.current?.pause();
              setPlaying(null);
            }
            setData((current) => current && { ...current, beats: current.beats.filter((item) => item.id !== id) });
          }}
        />
      ) : null}
    </div>
  );
}
