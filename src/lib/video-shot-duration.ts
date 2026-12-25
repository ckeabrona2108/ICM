/** Length rule for a video shot (Yandex Music asks for 5–20 seconds), checked before the upload. */

export const VIDEO_SHOT_MIN_SECONDS = 5;
export const VIDEO_SHOT_MAX_SECONDS = 20;
export const VIDEO_SHOT_LENGTH_HINT = `Длина: ${VIDEO_SHOT_MIN_SECONDS}–${VIDEO_SHOT_MAX_SECONDS} секунд, без звука`;

// An export "of 20 seconds" is often a frame or two longer or shorter.
const TOLERANCE_SECONDS = 0.1;
const MAX_MOOV_BYTES = 64 * 1024 * 1024;

type Box = { type: string; start: number; end: number };

function readBox(view: DataView, at: number, base: number, limit: number): (Box & { next: number }) | null {
  if (at + 8 > view.byteLength) return null;
  let size = view.getUint32(at);
  const type = String.fromCharCode(view.getUint8(at + 4), view.getUint8(at + 5), view.getUint8(at + 6), view.getUint8(at + 7));
  let header = 8;
  if (size === 1) {
    if (at + 16 > view.byteLength) return null;
    size = Number(view.getBigUint64(at + 8));
    header = 16;
  } else if (size === 0) {
    size = limit - (base + at);
  }
  if (size < header) return null;
  return { type, start: base + at + header, end: base + at + size, next: base + at + size };
}

/**
 * Length of an MP4 / MOV from its own header (moov → mvhd). Not a <video> element: Chrome cannot open
 * ProRes and some HEVC files, which are fine for the platform. null when the header has no length.
 */
export async function readVideoDurationSeconds(file: Blob): Promise<number | null> {
  try {
    let offset = 0;
    while (offset < file.size) {
      const head = new DataView(await file.slice(offset, offset + 16).arrayBuffer());
      const box = readBox(head, 0, offset, file.size);
      if (!box) return null;
      if (box.type === "moov") {
        if (box.end - box.start > MAX_MOOV_BYTES) return null;
        return readMovieHeader(new DataView(await file.slice(box.start, box.end).arrayBuffer()));
      }
      offset = box.next;
    }
  } catch {
    // An unreadable file is not a reason to refuse it: the admin still looks at every video shot.
  }
  return null;
}

function readMovieHeader(moov: DataView): number | null {
  let at = 0;
  while (at < moov.byteLength) {
    const box = readBox(moov, at, 0, moov.byteLength);
    if (!box) return null;
    if (box.type === "mvhd") {
      const long = moov.getUint8(box.start) === 1;
      const timescale = moov.getUint32(box.start + (long ? 20 : 12));
      const duration = long ? Number(moov.getBigUint64(box.start + 24)) : moov.getUint32(box.start + 16);
      const unknown = !long && duration === 0xffffffff;
      return timescale > 0 && duration > 0 && !unknown ? duration / timescale : null;
    }
    at = box.next;
  }
  return null;
}

export function checkVideoShotDuration(seconds: number | null): string | null {
  if (seconds === null) return null;
  const tooShort = seconds < VIDEO_SHOT_MIN_SECONDS - TOLERANCE_SECONDS;
  const tooLong = seconds > VIDEO_SHOT_MAX_SECONDS + TOLERANCE_SECONDS;
  if (!tooShort && !tooLong) return null;
  const length = seconds.toFixed(1).replace(".", ",");
  return `Видео ${tooShort ? "слишком короткое" : "слишком длинное"}: ${length} сек. Нужно от ${VIDEO_SHOT_MIN_SECONDS} до ${VIDEO_SHOT_MAX_SECONDS} секунд.`;
}

export async function checkVideoShotFileLength(file: Blob): Promise<string | null> {
  return checkVideoShotDuration(await readVideoDurationSeconds(file));
}
