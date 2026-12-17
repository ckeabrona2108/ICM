import { createHash } from "node:crypto";

export const releaseCookie = "icm_connect_release";

export function inviteDigest(secret: string) {
  return /^[\w-]{43}$/u.test(secret) ? createHash("sha256").update(secret).digest("hex") : null;
}

