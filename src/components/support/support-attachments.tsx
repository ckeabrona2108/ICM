"use client";

import * as React from "react";
import { ImagePlus, Loader2, X } from "lucide-react";

import { SUPPORT_IMAGE_LIMITS, splitSupportBody, supportImageUrl } from "@/lib/support-attachments";
import { cn } from "@/lib/utils";

// Screenshots in the support chat: the browser shrinks a picture (long side 1600 px, WEBP or JPEG),
// uploads it to /api/support/images, and the message body carries its marker.

/** A message: its text, then the screenshots it carries (tap opens the full picture). */
export function SupportMessageBody({ body, className }: { body: string; className?: string }) {
  const { text, images } = splitSupportBody(body);
  const [open, setOpen] = React.useState<string | null>(null);
  return (
    <>
      {text ? <p className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]", className)}>{text}</p> : null}
      {images.length ? (
        <div className={cn("grid gap-1.5", images.length > 1 && "grid-cols-2", text && "mt-2")}>
          {images.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setOpen(supportImageUrl(key))}
              className="block overflow-hidden rounded-[14px] bg-black/20"
              aria-label="Открыть скриншот"
            >
              {/* A private route checked by session: next/image would fetch it without the cookie. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={supportImageUrl(key)}
                alt="Скриншот"
                loading="lazy"
                className="max-h-[320px] w-full object-cover"
              />
            </button>
          ))}
        </div>
      ) : null}
      {open ? <SupportImageViewer src={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function SupportImageViewer({ src, onClose }: { src: string; onClose: () => void }) {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Скриншот" className="max-h-full max-w-full rounded-[12px] object-contain" />
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-[max(16px,env(safe-area-inset-top))] grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white"
        aria-label="Закрыть"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  );
}

/** Shrinks a picture for upload: long side ≤ 1600 px, WEBP (JPEG where the browser cannot make WEBP). */
export async function shrinkScreenshot(file: Blob): Promise<Blob> {
  const max = SUPPORT_IMAGE_LIMITS.maxSidePx;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file; // the server reads the header and refuses what is not a picture
  }
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) return file;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const encode = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const webp = await encode("image/webp", 0.82);
  if (webp && webp.type === "image/webp") return webp;
  return (await encode("image/jpeg", 0.85)) ?? file;
}

type Picked = { id: string; previewUrl: string; blob: Blob };

/** Picked screenshots before sending: add (file input or paste), remove, upload all. */
export function useSupportImages() {
  const [items, setItems] = React.useState<Picked[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const itemsRef = React.useRef(items);
  itemsRef.current = items;

  React.useEffect(() => () => itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl)), []);

  const add = React.useCallback(async (files: Iterable<File>) => {
    const pictures = [...files].filter((file) => file.type.startsWith("image/"));
    if (!pictures.length) return;
    setError(null);
    const room = SUPPORT_IMAGE_LIMITS.perMessage - itemsRef.current.length;
    if (room <= 0 || pictures.length > room) setError(`Не больше ${SUPPORT_IMAGE_LIMITS.perMessage} скриншотов в одном сообщении.`);
    setBusy(true);
    try {
      const added: Picked[] = [];
      for (const file of pictures.slice(0, Math.max(0, room))) {
        const blob = await shrinkScreenshot(file);
        if (blob.size > SUPPORT_IMAGE_LIMITS.maxBytes) {
          setError("Картинка слишком большая даже после сжатия.");
          continue;
        }
        added.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, previewUrl: URL.createObjectURL(blob), blob });
      }
      setItems((prev) => [...prev, ...added]);
    } finally {
      setBusy(false);
    }
  }, []);

  const remove = React.useCallback((id: string) => {
    setItems((prev) => {
      const item = prev.find((entry) => entry.id === id);
      if (item) URL.revokeObjectURL(item.previewUrl);
      return prev.filter((entry) => entry.id !== id);
    });
  }, []);

  const clear = React.useCallback(() => {
    itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setItems([]);
    setError(null);
  }, []);

  /** Uploads every picked screenshot; returns their storage keys (throws with a readable message). */
  const upload = React.useCallback(async (): Promise<string[]> => {
    const keys: string[] = [];
    for (const item of itemsRef.current) {
      const form = new FormData();
      form.append("file", item.blob, `screenshot.${item.blob.type === "image/webp" ? "webp" : "jpg"}`);
      const response = await fetch("/api/support/images", { method: "POST", body: form });
      const payload = (await response.json().catch(() => null)) as { key?: string; error?: string } | null;
      if (!response.ok || !payload?.key) throw new Error(payload?.error ?? "Не получилось загрузить скриншот.");
      keys.push(payload.key);
    }
    return keys;
  }, []);

  /** Ctrl+V / ⌘V of a screenshot into the text field. */
  const onPaste = React.useCallback(
    (event: React.ClipboardEvent) => {
      const files = [...event.clipboardData.files].filter((file) => file.type.startsWith("image/"));
      if (!files.length) return;
      event.preventDefault();
      void add(files);
    },
    [add]
  );

  return { items, busy, error, add, remove, clear, upload, onPaste };
}

export type SupportImages = ReturnType<typeof useSupportImages>;

/** The paperclip: opens the gallery / file picker. */
export function SupportImageButton({ images, disabled, className }: { images: SupportImages; disabled?: boolean; className?: string }) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || images.busy || images.items.length >= SUPPORT_IMAGE_LIMITS.perMessage}
        className={cn(
          "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[16px] text-white/60 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40",
          className
        )}
        aria-label="Прикрепить скриншот"
        title="Прикрепить скриншот"
      >
        {images.busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <ImagePlus className="h-[18px] w-[18px]" />}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files) void images.add(event.target.files);
          event.target.value = "";
        }}
      />
    </>
  );
}

/** Thumbnails of picked screenshots with a remove cross; the error under them. */
export function SupportImagePreviews({ images, className }: { images: SupportImages; className?: string }) {
  if (!images.items.length && !images.error) return null;
  return (
    <div className={className}>
      {images.items.length ? (
        <div className="flex flex-wrap gap-2">
          {images.items.map((item) => (
            <div key={item.id} className="relative h-16 w-16 overflow-hidden rounded-[12px] border border-white/10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.previewUrl} alt="" className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => images.remove(item.id)}
                className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white"
                aria-label="Убрать скриншот"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {images.error ? <p className="mt-1.5 text-[12.5px] text-rose-300">{images.error}</p> : null}
    </div>
  );
}
