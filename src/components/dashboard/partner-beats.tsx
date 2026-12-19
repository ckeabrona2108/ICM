"use client";

import { Disc3, ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { PartnerBeatFiles } from "@/components/dashboard/partner-beat-files";
import { ShowcaseLicensesEditor } from "@/components/dashboard/partner-showcase-fields";
import { PartnerShowcasePhotoField } from "@/components/dashboard/partner-showcase-photo-field";
import { PageSection } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_BEATS, type BeatRow, type BeatStoreSettings } from "@/lib/beat-store-shared";
import type { BeatInput, License } from "@/lib/partner-showcase-schema";

type BeatsData = { beats: BeatRow[]; settings: BeatStoreSettings; showcase: { exists: boolean; published: boolean } };

const endpoint = "/api/partner/beats";
const fieldClass = "ux-control min-w-0 font-normal";

async function send(body: unknown) {
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !result) throw new Error(typeof result?.error === "string" ? result.error : "Не удалось сохранить.");
  return result;
}

function Field({ label, hint, children, wide }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`block min-w-0 space-y-1.5 text-sm font-medium text-white ${wide ? "sm:col-span-2" : ""}`}>
      <span className="block">{label}</span>
      {children}
      {hint ? <span className="block text-xs font-normal leading-relaxed text-white/60">{hint}</span> : null}
    </label>
  );
}

/** One beat: cover first, the author's full name for the agreement, and the tags buyers filter by. */
function BeatForm({ beat, defaultAuthor, pending, onSave, onCancel }: {
  beat?: BeatRow;
  defaultAuthor: string;
  pending: boolean;
  onSave: (input: BeatInput) => void;
  onCancel: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const get = (name: string) => String(form.get(name) ?? "").trim();
    const bpm = Number(get("bpm"));
    onSave({
      title: get("title"), coverUrl: get("coverUrl"), author: get("author"), genre: get("genre"),
      bpm: Number.isInteger(bpm) && bpm > 0 ? bpm : null, musicalKey: get("musicalKey"), url: get("url")
    });
  }

  return (
    <form onSubmit={submit} aria-label={beat ? `Бит «${beat.title}»` : "Новый бит"} className="ux-surface-soft rounded-2xl p-4 sm:p-5">
      <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
        <PartnerShowcasePhotoField name="coverUrl" label="Обложка" shape="square" value={beat?.coverUrl}
          hint="Квадрат. Без обложки покажем ваш логотип." />
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <Field label="Название бита" wide>
            <Input name="title" required maxLength={120} defaultValue={beat?.title} className={fieldClass} placeholder="Например, Night Drive" />
          </Field>
          <Field label="ФИО автора — для договора" wide
            hint="Так автор и лицензиар будут указаны в PDF-договоре покупателя. Для самозанятого или ИП — как в документах.">
            <Input name="author" required maxLength={160} defaultValue={beat?.author || defaultAuthor} className={fieldClass} placeholder="Например, Северов Олег Игоревич" />
          </Field>
          <Field label="Жанр"><Input name="genre" maxLength={60} defaultValue={beat?.genre} className={fieldClass} placeholder="trap" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="BPM"><Input name="bpm" type="number" min={1} max={999} defaultValue={beat?.bpm ?? ""} className={fieldClass} /></Field>
            <Field label="Тональность"><Input name="musicalKey" maxLength={24} defaultValue={beat?.musicalKey} className={fieldClass} placeholder="Am" /></Field>
          </div>
          <Field label="Ссылка · необязательно" wide
            hint="Если бит уже есть на SoundCloud или YouTube. Иначе просто загрузите превью с тегом после сохранения.">
            <Input name="url" type="url" maxLength={500} defaultValue={beat?.url} className={fieldClass} placeholder="https://" />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" className="ux-button-primary">{pending ? <Loader2 className="animate-spin" aria-hidden /> : null}{beat ? "Сохранить" : "Добавить и перейти к файлам"}</Button>
          <Button type="button" variant="outline" onClick={onCancel}>Отмена</Button>
        </div>
      </fieldset>
    </form>
  );
}

function BeatCard({ beat, editing, pending, onEdit, onDelete, onFiles }: {
  beat: BeatRow;
  editing: boolean;
  pending: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onFiles: (files: BeatRow["files"]) => void;
}) {
  const visible = Boolean(beat.files.preview || beat.url);
  const tags = [beat.genre, beat.bpm ? `${beat.bpm} BPM` : "", beat.musicalKey].filter(Boolean).join(" · ");
  return (
    <li className="rounded-2xl border border-white/10 bg-white/[0.025] p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/[0.06]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {beat.coverUrl ? <img src={beat.coverUrl} alt="" className="size-full object-cover" /> : <Disc3 aria-hidden className="size-6 text-white/35" />}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-semibold text-white">{beat.title}</h3>
          <p className="truncate text-sm text-white/60">{[tags, beat.author].filter(Boolean).join(" · ")}</p>
          <p className={`mt-0.5 text-xs ${beat.soldOut ? "text-white/50" : visible ? "text-emerald-300" : "text-amber-200"}`}>
            {beat.soldOut ? "Полные права проданы — на витрине «Продан»" : visible ? "На витрине" : "Загрузите превью с тегом — без него бит не виден на витрине"}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button type="button" size="sm" variant="outline" disabled={pending || editing} onClick={onEdit}><Pencil aria-hidden /> Изменить</Button>
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onDelete} aria-label={`Удалить бит «${beat.title}»`}><Trash2 aria-hidden /></Button>
        </div>
      </div>
      <PartnerBeatFiles beatId={beat.id} state={{ files: beat.files, soldOut: beat.soldOut }} onChange={(state) => onFiles(state.files)} />
    </li>
  );
}

/** «Мои биты»: upload beats with their files, set licences once for all of them; changes show on the showcase at once. */
export function PartnerBeats({ siteUrl }: { siteUrl: string }) {
  const [data, setData] = useState<BeatsData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(endpoint, { cache: "no-store" });
    const result = await response.json().catch(() => null) as BeatsData & { error?: string } | null;
    if (!response.ok || !result) throw new Error(result?.error || "Раздел временно недоступен.");
    setData(result);
  }, []);

  useEffect(() => {
    load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Раздел временно недоступен."));
  }, [load]);

  async function run(action: () => Promise<void>, success: string) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось сохранить.");
    } finally {
      setPending(false);
    }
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
  const defaultAuthor = data.beats[0]?.author || data.settings.licensor;
  const licenses = (
    <ShowcaseLicensesEditor
      key={data.settings.rulesAcceptedAt ?? "new"}
      initial={{ licenses: data.settings.licenses, licensor: data.settings.licensor, rulesAccepted: Boolean(data.settings.rulesAcceptedAt) }}
      pending={pending}
      onSave={(settings: { licenses: License[]; licensor: string; rulesAccepted: boolean }) => void run(async () => {
        const result = await send({ action: "settings", settings });
        setData((current) => current && { ...current, settings: result.settings as BeatStoreSettings });
      }, "Лицензии сохранены. На витрине они уже обновились.")}
    />
  );

  return (
    <div className="space-y-5">
      <PageSection className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-white">Мои биты</h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-white/65">
              Загрузите бит, обложку и файлы — он сразу появится на вашей витрине с кнопками «Купить» и «Арендовать».
              До {MAX_BEATS} битов, лицензии общие для всех.
            </p>
          </div>
          {data.showcase.published && siteUrl ? (
            <Button asChild variant="outline"><a href={siteUrl} target="_blank" rel="noreferrer"><ExternalLink aria-hidden /> Открыть витрину</a></Button>
          ) : null}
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
        {notice ? <p role="status" className="text-sm text-emerald-300">{notice}</p> : null}
        {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
      </PageSection>

      {!ready ? (
        <>
          <PageSection>
            <p className="text-sm leading-6 text-white/70">
              <span className="font-semibold text-white">Шаг 1.</span> Настройте лицензии и примите правила продажи — без этого бит не выставить.
              Нажмите «Взять стандартный набор», поправьте цены и сохраните.
            </p>
          </PageSection>
          {licenses}
        </>
      ) : null}

      {data.showcase.exists ? (
        <PageSection className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold text-white">Биты <span className="text-white/45">{data.beats.length} из {MAX_BEATS}</span></h2>
            <Button type="button" className="ux-button-primary" disabled={!ready || full || pending || editing !== null} onClick={() => setEditing("new")}>
              <Plus aria-hidden /> Добавить бит
            </Button>
          </div>
          {full ? <p className="text-sm text-white/60">Загружено {MAX_BEATS} битов — удалите старый, чтобы добавить новый.</p> : null}
          {editing === "new" ? (
            <BeatForm defaultAuthor={defaultAuthor} pending={pending} onCancel={() => setEditing(null)}
              onSave={(input) => void run(async () => {
                const result = await send({ action: "save", beat: input });
                setData((current) => current && { ...current, beats: [result.beat as BeatRow, ...current.beats] });
                setEditing(null);
              }, "Бит добавлен. Загрузите превью с тегом и файлы для покупателей.")} />
          ) : null}
          {!data.beats.length && editing !== "new" ? (
            <p className="rounded-2xl border border-dashed border-white/15 p-6 text-center text-sm text-white/60">
              {ready ? "Пока ни одного бита. Нажмите «Добавить бит»." : "Сначала настройте лицензии выше."}
            </p>
          ) : null}
          <ul className="space-y-3">
            {data.beats.map((beat) => editing === beat.id ? (
              <li key={beat.id}>
                <BeatForm beat={beat} defaultAuthor={defaultAuthor} pending={pending} onCancel={() => setEditing(null)}
                  onSave={(input) => void run(async () => {
                    const result = await send({ action: "save", id: beat.id, beat: input });
                    setData((current) => current && { ...current, beats: current.beats.map((item) => item.id === beat.id ? result.beat as BeatRow : item) });
                    setEditing(null);
                  }, "Бит сохранён.")} />
              </li>
            ) : (
              <BeatCard key={beat.id} beat={beat} editing={editing !== null} pending={pending}
                onEdit={() => setEditing(beat.id)}
                onFiles={(files) => setData((current) => current && {
                  ...current, beats: current.beats.map((item) => item.id === beat.id ? { ...item, files } : item)
                })}
                onDelete={() => {
                  if (!window.confirm(`Удалить бит «${beat.title}» и его файлы? Покупатели, которым файлы уже выданы, больше не смогут их скачать.`)) return;
                  void run(async () => {
                    await send({ action: "delete", id: beat.id });
                    setData((current) => current && { ...current, beats: current.beats.filter((item) => item.id !== beat.id) });
                  }, "Бит удалён.");
                }} />
            ))}
          </ul>
        </PageSection>
      ) : null}

      {ready ? licenses : null}
    </div>
  );
}
