import { randomUUID } from "node:crypto";

import { uploadObjectToStorage } from "@/lib/s3";
import {
  SUPPORT_IMAGE_CONTENT_TYPE,
  buildSupportImageKey,
  checkSupportImage,
  type SupportImageCheck
} from "@/lib/support-attachments";

/** Checks a screenshot and puts it into storage; returns its key for the message body. */
export async function storeSupportImage(
  userId: string,
  bytes: Uint8Array,
  contentType: string
): Promise<{ ok: true; key: string } | Extract<SupportImageCheck, { ok: false }>> {
  const check = checkSupportImage(bytes, contentType);
  if (!check.ok) return check;
  const key = buildSupportImageKey(userId, randomUUID(), check.extension);
  await uploadObjectToStorage({ key, body: bytes, contentType: SUPPORT_IMAGE_CONTENT_TYPE[check.extension]! });
  return { ok: true, key };
}
