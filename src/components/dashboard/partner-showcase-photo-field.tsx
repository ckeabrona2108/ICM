"use client";

import Image from "next/image";
import { ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PARTNER_PHOTO_ACCEPT, uploadPartnerPhoto } from "@/lib/partner-photo-client";

function isExternalPhoto(value: string) {
  if (value.length > 500 || !value.startsWith("https://") || /[\s\\]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

export function PartnerShowcasePhotoField({ name, label, hint, shape = "wide", value, values, limit = 1, onImages, onEdit }: {
  name: string;
  label: string;
  /** A short tip under the title, e.g. the size that looks best. */
  hint?: string;
  /** How the picture is shown on the showcase: a square avatar or a wide picture. */
  shape?: "square" | "wide";
  value?: string;
  values?: string[];
  limit?: number;
  onImages?: (images: string[]) => void;
  onEdit?: () => void;
}) {
  const [images, setImages] = useState(() => (values ?? (value ? [value] : [])).slice(0, limit));
  const previous = useRef(images);
  useEffect(() => {
    if (previous.current === images) return;
    previous.current = images;
    onImages?.(images);
  }, [images, onImages]);
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<AbortController | null>(null);
  const multiple = limit > 1;
  const remaining = limit - images.length;

  useEffect(() => () => uploadRef.current?.abort(), []);

  async function pickFiles(files: FileList | null) {
    if (!files?.length || uploadRef.current) return;
    const input = inputRef.current;
    if (!input) return;
    const capacity = multiple ? remaining : 1;
    const excess = files.length > capacity;
    const selected = Array.from(files).slice(0, Math.max(0, capacity));
    input.value = "";
    if (!selected.length) return;
    const controller = new AbortController();
    uploadRef.current = controller;
    input.setCustomValidity("Дождитесь загрузки фотографии.");
    setError(excess ? `Можно добавить ещё фото: ${capacity}.` : null);
    setBusy(true);
    onEdit?.();
    try {
      for (const file of selected) {
        const uploaded = await uploadPartnerPhoto(file, controller.signal);
        setImages((current) => multiple ? [...new Set([...current, uploaded])] : [uploaded]);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Не удалось загрузить фото.");
    } finally {
      input.setCustomValidity("");
      uploadRef.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function addLink() {
    const url = link.trim();
    if (!isExternalPhoto(url)) {
      setError("Вставьте HTTPS-ссылку на изображение.");
      return;
    }
    setImages((current) => multiple ? [...new Set([...current, url])].slice(0, limit) : [url]);
    setLink("");
    setError(null);
    onEdit?.();
  }

  const tile = shape === "square" ? "aspect-square w-32" : "aspect-[16/9] w-full";
  const canAdd = !multiple || remaining > 0;
  const picker = (
    <input ref={inputRef} className="sr-only" type="file" accept={PARTNER_PHOTO_ACCEPT} multiple={multiple} onClick={(event) => {
      if (uploadRef.current) event.preventDefault();
    }} onChange={(event) => void pickFiles(event.currentTarget.files)} />
  );
  const pickerFocus = "focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--ux-accent)]";

  return (
    <fieldset data-uploading={busy || undefined} className="m-0 min-w-0 border-0 p-0">
      <legend className="p-0 text-sm font-semibold text-white">{label}</legend>
      {hint ? <p className="mt-0.5 text-xs text-white/50">{hint}</p> : null}
      <input type="hidden" name={name} value={images.join("\n")} />
      <div className={multiple ? "mt-3 grid grid-cols-2 gap-2 min-[420px]:grid-cols-3 lg:grid-cols-4" : "mt-3"}>
        {images.map((url, index) => (
          <div className={`group relative overflow-hidden rounded-2xl border border-white/10 bg-black/20 ${multiple ? "aspect-square" : tile}`} key={url}>
            <Image src={url} alt={multiple ? `${label} ${index + 1}` : label} fill unoptimized className="object-cover" referrerPolicy="no-referrer" />
            <button
              type="button"
              aria-label={multiple ? `Убрать фото ${index + 1}` : `Убрать: ${label}`}
              disabled={busy}
              onClick={() => {
                setImages((current) => current.filter((entry) => entry !== url));
                onEdit?.();
              }}
              className="absolute right-2 top-2 inline-flex size-8 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur hover:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <Trash2 aria-hidden className="size-4" />
            </button>
            {!multiple ? (
              <label className={`absolute bottom-2 left-2 inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full bg-black/70 px-3 text-xs font-semibold text-white backdrop-blur hover:bg-black ${pickerFocus}`}>
                {busy ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <ImagePlus aria-hidden className="size-3.5" />}
                {busy ? "Загружаем…" : "Заменить фото"}
                {picker}
              </label>
            ) : null}
          </div>
        ))}
        {canAdd && (multiple || images.length === 0) ? (
          <label className={`relative grid cursor-pointer place-items-center rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-3 text-center transition hover:border-[var(--ux-accent)] hover:bg-white/[0.04] ${multiple ? "aspect-square" : tile} ${pickerFocus}`}>
            <span className="flex flex-col items-center gap-1.5">
              <span className="grid size-9 place-items-center rounded-full bg-white/[0.07] text-white/80">
                {busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <ImagePlus aria-hidden className="size-4" />}
              </span>
              <span className="text-xs font-semibold text-white/85">{busy ? "Загружаем фото…" : multiple && images.length ? "Добавить фото" : "Выбрать фото"}</span>
            </span>
            {picker}
          </label>
        ) : null}
      </div>
      {canAdd ? (
        <details className="mt-2">
          <summary className="cursor-pointer list-none text-xs text-white/45 hover:text-white/80">или вставить ссылку на фото</summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input value={link} aria-label={`Ссылка на изображение: ${label}`} className="ux-control min-w-0 flex-1" placeholder="https://" inputMode="url" onChange={(event) => setLink(event.target.value)} />
            <Button type="button" size="sm" variant="outline" disabled={busy || !link.trim()} onClick={addLink}>Добавить</Button>
          </div>
        </details>
      ) : null}
      {multiple ? <p className="mt-2 text-xs text-white/45">{images.length} из {limit}</p> : null}
      {busy ? <p role="status" className="sr-only">Дождитесь загрузки файла перед сохранением.</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-rose-300">{error}</p> : null}
    </fieldset>
  );
}
