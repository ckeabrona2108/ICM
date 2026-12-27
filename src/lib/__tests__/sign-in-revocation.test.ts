import assert from "node:assert/strict";
import { test } from "node:test";

import { encode, type JWT } from "next-auth/jwt";

import { decodeLiveSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isSignInEnded, signOutMark } from "@/lib/sign-in-revocation";

type Mark = { user_id: string; action: string; code_hash: string; created_at: Date };

function memory(marks: Mark[]) {
  return {
    security_codes: {
      findFirst: async ({ where }: { where: { user_id: string; action: string; created_at: { gte: Date }; code_hash?: { not: string } } }) =>
        marks.find(
          (mark) =>
            mark.user_id === where.user_id && mark.action === where.action && mark.created_at >= where.created_at.gte &&
            (!where.code_hash || mark.code_hash !== where.code_hash.not)
        ) ?? null
    }
  } as never;
}

const at = (minute: number) => new Date(Date.UTC(2026, 11, 27, 12, minute));

test("a new password ends every other sign-in and keeps the one that changed it", async () => {
  const db = memory([signOutMark("u", "mine", at(10)) as Mark]);
  const signIn = (signInId: string | undefined, minute?: number) =>
    isSignInEnded(db, { userId: "u", signInId, signedInAt: minute === undefined ? undefined : at(minute).getTime() });
  assert.equal(await signIn("mine", 5), false);
  assert.equal(await signIn("thief", 5), true);
  assert.equal(await signIn("later", 11), false);
  // A cookie from before sign-ins had a time.
  assert.equal(await signIn(undefined), true);
  assert.equal(await isSignInEnded(db, { userId: "other", signInId: "x", signedInAt: 0 }), false);
});

test("a kept sign-in ends with the next change made elsewhere, and with \"all devices\"", async () => {
  const db = memory([signOutMark("u", "mine", at(10)) as Mark, signOutMark("u", null, at(20)) as Mark]);
  assert.equal(await isSignInEnded(db, { userId: "u", signInId: "mine", signedInAt: at(5).getTime() }), true);
});

test("the cookie is refused for ended sign-ins, removed accounts and old staff cookies", async () => {
  const secret = "test-secret";
  const client = prisma as unknown as { user: { findUnique: unknown }; security_codes: { findFirst: unknown } };
  const original = { user: client.user.findUnique, mark: client.security_codes.findFirst, error: console.error };
  let user: { email: string; isAdmin: boolean } | null = { email: "a@example.test", isAdmin: false };
  let mark: { id: string } | null = null;
  client.user.findUnique = async () => user;
  client.security_codes.findFirst = async () => mark;
  const read = async (token: JWT) => decodeLiveSession({ token: await encode({ token, secret }), secret });
  try {
    assert.equal((await read({ sub: "u", role: "USER" }))?.sub, "u");
    assert.equal(await read({ sub: "u", role: "ADMIN" }), null);
    assert.equal(await read({ sub: "u", role: "MODERATOR" }), null);
    // Admin rights taken away stop working at once.
    assert.equal((await read({ sub: "u", role: "ADMIN", signedInAt: 1 }))?.role, "USER");
    user = { email: "a@example.test", isAdmin: true };
    assert.equal((await read({ sub: "u", role: "ADMIN", signedInAt: 1 }))?.role, "ADMIN");
    mark = { id: "m" };
    assert.equal(await read({ sub: "u", role: "ADMIN", signedInAt: 1 }), null);
    mark = null;
    user = null;
    assert.equal(await read({ sub: "u", role: "USER", signedInAt: 1 }), null);
    // A short database break must not sign everybody out.
    client.user.findUnique = async () => { throw new Error("down"); };
    console.error = () => {};
    assert.equal((await read({ sub: "u", role: "USER", signedInAt: 1 }))?.sub, "u");
  } finally {
    client.user.findUnique = original.user;
    client.security_codes.findFirst = original.mark;
    console.error = original.error;
  }
});
