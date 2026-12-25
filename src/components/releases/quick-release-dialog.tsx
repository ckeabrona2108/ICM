"use client";

import { Check, FileAudio, ImagePlus, Loader2, Rocket, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { uploadBrowserBlobToStorage } from "@/lib/browser-storage-upload";
import { GENRES, subgenresOf, withSaved } from "@/lib/genres";
import { RELEASE_LANGUAGE_OPTIONS } from "@/lib/languages";
import type { ReleaseSubmissionData } from "@/lib/release-policy";

const fieldClass = "ux-control min-w-0 font-normal";
const COVER_MIN = 1400;
const COVER_MAX = 6000;
const COVER_TYPES = ["image/jpeg", "image/png"];

type Cover = { file: File; preview: string; width: number; height: number };

function dateInput(daysAhead: number) {
  const date = new Date(Date.now() + daysAhead * 86_400_000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function readCover(file: File): Promise<Cover> {
  return new Promise((resolve, reject) => {
    if (!COVER_TYPES.includes(file.type)) return reject(new Error("Обложка — JPG или PNG."));
    if (file.size > 20 * 1024 * 1024) return reject(new Error("Обложка — до 20 МБ."));
    const preview = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const { naturalWidth: width, naturalHeight: height } = image;
      if (width !== height) return reject(new Error("Обложка должна быть квадратной."));
      if (width < COVER_MIN) return reject(new Error(`Обложка — не меньше ${COVER_MIN}×${COVER_MIN} px.`));
      if (width > COVER_MAX) return reject(new Error(`Обложка — не больше ${COVER_MAX}×${COVER_MAX} px.`));
      resolve({ file, preview, width, height });
    };
    image.onerror = () => reject(new Error("Не удалось прочитать картинку."));
    image.src = preview;
  });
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

function Select({ name, options, defaultValue, onChange }: { onChange?: (value: string) => void; name: string; options: ReadonlyArray<string | { value: string; label: string }>; defaultValue: string }) {
  return (
    <select name={name} defaultValue={defaultValue} onChange={(event) => onChange?.(event.target.value)} required className={`${fieldClass} h-11 w-full rounded-xl bg-[#1b1d2c] px-3 text-sm text-white`}>
      <option value="" disabled>Выберите</option>
      {options.map((option) => {
        const { value, label } = typeof option === "string" ? { value: option, label: option } : option;
        return <option key={value} value={value}>{label}</option>;
      })}
    </select>
  );
}

/**
 * «Быстрый выпуск»: right after the master is approved, the few fields a single needs. The approved file is
 * already in the draft; the wizard then opens on its last step to check, pay and send to moderation.
 */
export function QuickReleaseDialog({ releaseId, onClose, intro }: { releaseId: string; onClose: () => void; intro?: string }) {
  const router = useRouter();
  const [data, setData] = useState<ReleaseSubmissionData | null>(null);
  const [cover, setCover] = useState<Cover | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [instrumental, setInstrumental] = useState<boolean | null>(null);
  const [genre, setGenre] = useState<string | null>(null);
  const coverInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let current = true;
    void fetch(`/api/releases/quick/${releaseId}`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json().catch(() => null) as { data?: ReleaseSubmissionData; error?: string; sent?: boolean } | null;
        if (!current) return;
        if (result?.sent) return router.push(`/dashboard/releases/${releaseId}`);
        if (!response.ok || !result?.data) throw new Error(result?.error || "Черновик недоступен.");
        setData(result.data);
      })
      .catch((reason: unknown) => current && setError(reason instanceof Error ? reason.message : "Черновик недоступен."));
    return () => { current = false; };
  }, [releaseId, router]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !pending) onClose(); };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose, pending]);

  useEffect(() => () => { if (cover) URL.revokeObjectURL(cover.preview); }, [cover]);

  const track = data?.tracks[0];
  const chosenGenre = genre ?? data?.genre ?? "";
  const subgenres = subgenresOf(chosenGenre) ?? [];
  const hasMaster = Boolean(track?.audioFile?.storageKey);
  const existingCover = data?.coverUpload?.url || (data?.cover && !data.cover.startsWith("data:") ? data.cover : "");
  const artist = data?.persons.find((person) => person.role === "Исполнитель")?.name ?? "";
  const authorOf = (role: string) => track?.trackPersons.find((person) => person.role === role)?.name ?? "";
  const noLyrics = instrumental ?? Boolean(track?.versionInstrumental);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const form = new FormData(event.currentTarget);
    const get = (name: string) => String(form.get(name) ?? "").trim();
    if (!cover && !existingCover) return setError("Добавьте обложку.");
    setPending(true);
    setError("");
    try {
      let coverFields: Pick<ReleaseSubmissionData, "cover" | "coverUpload" | "coverMeta"> = {
        cover: data.cover, coverUpload: data.coverUpload, coverMeta: data.coverMeta
      };
      if (cover) {
        const extension = cover.file.type === "image/png" ? "png" : "jpg";
        const uploaded = await uploadBrowserBlobToStorage({ fileName: `release-cover.${extension}`, contentType: cover.file.type, kind: "cover", blob: cover.file });
        const url = new URL(`/api/uploads/object/${uploaded.key.split("/").map(encodeURIComponent).join("/")}`, window.location.origin).toString();
        coverFields = {
          cover: url,
          coverUpload: { storageKey: uploaded.key, url, fileName: `release-cover.${extension}`, contentType: cover.file.type, sizeBytes: cover.file.size, width: cover.width, height: cover.height },
          coverMeta: { mimeType: cover.file.type, sizeBytes: cover.file.size, width: cover.width, height: cover.height }
        };
      }
      const name = get("artist");
      const language = get("language");
      const title = get("title");
      const releaseDate = get("releaseDate");
      const lyrics = form.has("instrumental") ? get("music") : get("lyrics");
      const next: ReleaseSubmissionData = {
        ...data,
        ...coverFields,
        title, language, genre: get("genre"), subgenre: get("subgenre"), type: data.type ?? "single",
        persons: [{ name, role: "Исполнитель" }],
        rightsYear: data.rightsYear || String(new Date().getFullYear()),
        releaseDate, startDate: releaseDate, preorderDate: releaseDate,
        territoryMode: data.territoryMode || "all",
        platformMode: data.platformMode ?? "all",
        coverAi: form.has("coverAi"),
        tracks: data.tracks.map((item, index) => index ? item : {
          ...item,
          title, metadataLanguage: language,
          trackPersons: [
            { name, role: "Исполнитель" },
            { name: get("music"), role: "Автор музыки" },
            { name: lyrics, role: "Автор слов" }
          ],
          copyrightPct: "100", relatedRightsPct: "100",
          versionExplicit: form.has("explicit"),
          versionInstrumental: form.has("instrumental")
        })
      };
      const response = await fetch("/api/releases/draft", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ releaseId, data: next })
      });
      const result = await response.json().catch(() => null) as { error?: string; message?: string } | null;
      if (!response.ok) throw new Error(result?.error || result?.message || "Не удалось сохранить черновик.");
      // The wizard shows anything still missing on its review step, next to the payment.
      // A full load: the wizard reads the saved draft afresh and starts on its review step.
      window.location.assign(`/dashboard/releases/${releaseId}/edit?step=review`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось сохранить.");
      setPending(false);
    }
  }

  return createPortal(
    <div className="dashboard-ui fixed inset-0 z-[150] flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-6" onClick={() => !pending && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Быстрый выпуск" onClick={(event) => event.stopPropagation()}
        className="flex max-h-[94vh] w-full max-w-[760px] flex-col overflow-hidden rounded-t-[28px] border border-white/[0.09] bg-[#141624] shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:rounded-[24px]">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Rocket className="size-5 text-[var(--ux-accent)]" aria-hidden /> Быстрый выпуск</h2>
            <p className="mt-0.5 text-sm text-white/55">{intro ?? "Пара полей — и трек уходит на проверку. Остальное заполним за вас."}</p>
          </div>
          <button type="button" onClick={onClose} disabled={pending} aria-label="Закрыть" className="grid size-9 shrink-0 place-items-center rounded-xl text-white/55 hover:bg-white/[0.06] hover:text-white">
            <X className="size-4" />
          </button>
        </div>

        {!data ? (
          <div className="px-6 py-10 text-sm">
            {error ? <p role="alert" className="text-red-300">{error}</p> : <p className="flex items-center gap-2 text-white/60"><Loader2 className="size-4 animate-spin" aria-hidden /> Открываем черновик…</p>}
          </div>
        ) : (
          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" aria-label="Данные релиза">
            <fieldset disabled={pending} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
              <div className={`flex items-center gap-3 rounded-xl border p-3 text-sm ${hasMaster ? "border-white/10 bg-white/[0.05] text-emerald-200" : "border-white/10 bg-white/[0.05] text-amber-200"}`}>
                {hasMaster ? <Check className="size-5 shrink-0" aria-hidden /> : <FileAudio className="size-5 shrink-0" aria-hidden />}
                <span className="min-w-0">
                  {hasMaster
                    ? <>Трек уже в релизе: <span className="font-semibold">{track?.audioFile?.fileName || track?.fileName}</span></>
                    : "Утверждённый файл пришёл ссылкой или был слишком большим — загрузите его на следующем шаге."}
                </span>
              </div>

              <div className="grid gap-5 sm:grid-cols-[180px_minmax(0,1fr)]">
                <div className="space-y-1.5">
                  <span className="block text-sm font-medium text-white">Обложка</span>
                  <button type="button" onClick={() => coverInput.current?.click()}
                    className="relative grid aspect-square w-full place-items-center overflow-hidden rounded-2xl border border-dashed border-white/20 bg-white/[0.03] text-white/55 hover:border-[var(--ux-accent)]/60 hover:text-white">
                    {cover || existingCover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={cover?.preview || existingCover} alt="Обложка релиза" className="size-full object-cover" />
                    ) : <span className="grid justify-items-center gap-2 px-3 text-center text-xs"><ImagePlus className="size-6" aria-hidden /> Выбрать обложку</span>}
                  </button>
                  <input ref={coverInput} type="file" hidden accept="image/jpeg,image/png" aria-label="Файл обложки"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void readCover(file).then((next) => { setError(""); setCover(next); }, (reason: Error) => setError(reason.message));
                    }} />
                  <span className="block text-xs text-white/50">Квадрат JPG или PNG, от 1400×1400 px.</span>
                  <label className="flex cursor-pointer items-start gap-2 pt-1 text-[13px] leading-5 text-white/75">
                    <input type="checkbox" name="coverAi" defaultChecked={Boolean(data.coverAi)} className="mt-0.5 size-4 shrink-0 accent-[#7b61ff]" />
                    Обложка сделана с помощью ИИ
                  </label>
                </div>
                <div className="grid min-w-0 content-start gap-4 sm:grid-cols-2">
                  <Field label="Исполнитель" wide hint="Имя артиста так, как оно будет на площадках.">
                    <Input name="artist" required maxLength={120} defaultValue={artist} className={fieldClass} placeholder="Например, NIKA" />
                  </Field>
                  <Field label="Название трека" wide>
                    <Input name="title" required maxLength={200} defaultValue={data.title || track?.title} className={fieldClass} />
                  </Field>
                  <Field label="Жанр"><Select name="genre" options={withSaved(GENRES, data.genre)} defaultValue={data.genre} onChange={setGenre} /></Field>
                  {subgenres.length > 0 ? (
                    <Field label="Поджанр"><Select key={chosenGenre} name="subgenre" options={subgenres} defaultValue={subgenres.includes(data.subgenre ?? "") ? data.subgenre ?? "" : ""} /></Field>
                  ) : null}
                  <Field label="Язык"><Select name="language" options={RELEASE_LANGUAGE_OPTIONS} defaultValue={data.language || "Русский"} /></Field>
                  <Field label="Дата релиза" wide hint="Модерации нужно минимум 2 рабочих дня — дату можно поменять на следующем шаге.">
                    <Input name="releaseDate" type="date" required min={dateInput(2)} defaultValue={data.releaseDate || dateInput(7)} className={fieldClass} />
                  </Field>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Автор музыки — ФИО" hint="Настоящие имя и фамилия, как в документах.">
                  <Input name="music" required maxLength={160} defaultValue={authorOf("Автор музыки")} className={fieldClass} placeholder="Иванов Иван" />
                </Field>
                {noLyrics ? <div className="hidden sm:block" /> : (
                  <Field label="Автор слов — ФИО">
                    <Input name="lyrics" required maxLength={160} defaultValue={authorOf("Автор слов")} className={fieldClass} placeholder="Иванов Иван" />
                  </Field>
                )}
                <label className="flex items-center gap-2.5 text-sm text-white">
                  <input type="checkbox" name="instrumental" checked={noLyrics} onChange={(event) => setInstrumental(event.target.checked)} className="size-4 accent-[var(--ux-accent)]" />
                  Без слов (инструментал)
                </label>
                <label className="flex items-center gap-2.5 text-sm text-white">
                  <input type="checkbox" name="explicit" defaultChecked={track?.versionExplicit} className="size-4 accent-[var(--ux-accent)]" />
                  Есть ненормативная лексика
                </label>
              </div>
              {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
            </fieldset>
            <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] px-5 py-4 sm:px-6">
              <a href={`/dashboard/releases/${releaseId}/edit`} className="mr-auto text-sm text-white/55 underline-offset-4 hover:text-white hover:underline">Полный мастер релиза</a>
              <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Позже</Button>
              <Button type="submit" className="ux-button-primary" disabled={pending}>
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Rocket aria-hidden />} Дальше: проверка и оплата
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
