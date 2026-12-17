import { parseShowcasePhotoPath, SHOWCASE_PHOTO_UPLOAD_PATH, MAX_SHOWCASE_PHOTO_BYTES, SHOWCASE_PHOTO_MAX_SIDE } from "@/lib/partner-showcase-photo";

const sourceFileLimit = 32 * 1024 * 1024;
export const PARTNER_PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif";

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function preparePartnerPhoto(file: File) {
  if (!file.size || file.size > sourceFileLimit) throw new Error("Выберите непустое фото размером до 32 МиБ.");
  if (!/\.(?:jpe?g|png|webp|heic|heif)$/iu.test(file.name) && !/^image\/(?:jpe?g|png|webp|hei[cf])$/iu.test(file.type)) {
    throw new Error("Выберите фотографию JPEG, PNG, WebP или HEIC.");
  }
  const source = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = source;
    try {
      await image.decode();
    } catch {
      if (/\.(?:heic|heif)$/iu.test(file.name) || /^image\/hei[cf]/iu.test(file.type)) {
        throw new Error("Этот браузер не открывает HEIC. Откройте страницу в Safari на iPhone или выберите JPEG.");
      }
      throw new Error("Не удалось открыть фото. Попробуйте выбрать другой файл.");
    }

    const ratio = Math.min(1, SHOWCASE_PHOTO_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Браузер не смог подготовить фото.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const optimized = await canvasBlob(canvas, "image/webp", 0.88);
    if (optimized && optimized.size <= MAX_SHOWCASE_PHOTO_BYTES) return optimized;

    // Older browsers may return PNG for WebP. Use a white background if a smaller JPEG is needed.
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const compact = await canvasBlob(canvas, "image/jpeg", 0.78);
    if (!compact || compact.size > MAX_SHOWCASE_PHOTO_BYTES) throw new Error("Не удалось уменьшить фото. Выберите файл меньшего размера.");
    return compact;
  } finally {
    URL.revokeObjectURL(source);
  }
}

export async function uploadPartnerPhoto(file: File, signal?: AbortSignal) {
  const body = await preparePartnerPhoto(file);
  const response = await fetch(SHOWCASE_PHOTO_UPLOAD_PATH, {
    method: "POST",
    body,
    headers: { "Content-Type": body.type },
    signal
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || typeof result?.url !== "string" || !parseShowcasePhotoPath(result.url)) {
    throw new Error(result?.error ?? "Не удалось загрузить фото. Попробуйте ещё раз.");
  }
  return result.url as string;
}
