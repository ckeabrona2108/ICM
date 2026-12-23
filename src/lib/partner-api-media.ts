/**
 * What a partner's server uploaded, read from the first bytes of the stored file: the size of a
 * cover (JPG, PNG, WebP) and the length of a track (WAV, FLAC). The release checks need both and
 * a server, unlike the wizard's browser, cannot measure them for us.
 */

export interface ImageSize {
  width: number;
  height: number;
  mimeType: string;
}

export function readImageSize(bytes: Uint8Array): ImageSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // PNG: IHDR right after the signature.
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { width: view.getUint32(16), height: view.getUint32(20), mimeType: "image/png" };
  }
  // JPEG: walk the markers up to a start-of-frame.
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const length = view.getUint16(offset + 2);
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7), mimeType: "image/jpeg" };
      offset += 2 + length;
    }
    return null;
  }
  // WebP: RIFF....WEBP then VP8 / VP8L / VP8X.
  if (bytes.length >= 30 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    const chunk = ascii(bytes, 12, 4);
    if (chunk === "VP8X") return { width: 1 + uint24(bytes, 24), height: 1 + uint24(bytes, 27), mimeType: "image/webp" };
    if (chunk === "VP8 ") return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff, mimeType: "image/webp" };
    if (chunk === "VP8L") {
      const b = view.getUint32(21, true);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1, mimeType: "image/webp" };
    }
  }
  return null;
}

export interface AudioInfo {
  durationSec: number;
  contentType: "audio/wav" | "audio/flac";
}

/** `totalBytes`: the whole file size, for WAV files whose data chunk length is not filled in. */
export function readAudioInfo(bytes: Uint8Array, totalBytes: number | null): AudioInfo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") {
    let offset = 12;
    let byteRate = 0;
    while (offset + 8 <= bytes.length) {
      const id = ascii(bytes, offset, 4);
      const size = view.getUint32(offset + 4, true);
      if (id === "fmt " && offset + 16 <= bytes.length) byteRate = view.getUint32(offset + 16, true);
      if (id === "data") {
        if (!byteRate) return null;
        const dataBytes = size > 0 && size !== 0xffffffff ? size : totalBytes ? totalBytes - offset - 8 : 0;
        return dataBytes > 0 ? { durationSec: Math.round((dataBytes / byteRate) * 100) / 100, contentType: "audio/wav" } : null;
      }
      offset += 8 + size + (size % 2);
    }
    return null;
  }
  // FLAC: STREAMINFO is always the first metadata block.
  if (bytes.length >= 42 && ascii(bytes, 0, 4) === "fLaC") {
    const base = 8; // "fLaC" + block header
    const sampleRate = (bytes[base + 10] << 12) | (bytes[base + 11] << 4) | (bytes[base + 12] >> 4);
    const totalSamples = (bytes[base + 13] & 0x0f) * 2 ** 32 + view.getUint32(base + 14);
    if (!sampleRate || !totalSamples) return null;
    return { durationSec: Math.round((totalSamples / sampleRate) * 100) / 100, contentType: "audio/flac" };
  }
  return null;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function uint24(bytes: Uint8Array, start: number): number {
  return bytes[start] | (bytes[start + 1] << 8) | (bytes[start + 2] << 16);
}
