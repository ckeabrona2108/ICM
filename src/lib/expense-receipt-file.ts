/** Reading and checking payment receipt files (the admin's proof that an expense was paid). */
import { streamStoredObject } from "@/lib/s3";

export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
export const RECEIPT_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

export function receiptBytesMatchType(bytes: Uint8Array, contentType: string): boolean {
  if (contentType === "application/pdf") return bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
  if (contentType === "image/png") return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  if (contentType === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return false;
}

/** The stored receipt as bytes (for the email copy), or null. */
export async function readReceiptFile(key: string): Promise<Buffer | null> {
  const stored = await streamStoredObject({ key }).catch(() => null);
  if (!stored) return null;
  const chunks: Uint8Array[] = [];
  const reader = stored.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}
