import assert from "node:assert/strict";
import { test } from "node:test";

import { checkAdminLoginCode, isAdminLoginCodeRequired, sendAdminLoginCode } from "@/lib/admin-login-code";
import { authorizeUserCredentials } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";

type Row = { id: string; user_id: string; action: string; code_hash: string; attempts: number; created_at: Date; expires_at: Date; used_at: Date | null };

/** `security_codes` in memory, with only what the helper asks for. */
function memoryCodes() {
  const rows: Row[] = [];
  const newest = (userId: string, action: string) =>
    rows.filter((row) => row.user_id === userId && row.action === action).sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
  const table = {
    findMany: async ({ where }: { where: { user_id: string; action: string; created_at: { gt: Date } } }) =>
      newest(where.user_id, where.action).filter((row) => row.created_at > where.created_at.gt),
    findFirst: async ({ where }: { where: { user_id: string; action: string } }) => ({ ...newest(where.user_id, where.action)[0] }.id ? { ...newest(where.user_id, where.action)[0] } : null),
    create: async ({ data }: { data: Omit<Row, "id" | "attempts" | "used_at"> }) => {
      const row = { ...data, id: `c${rows.length + 1}`, attempts: 0, used_at: null };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => Object.assign(rows.find((row) => row.id === where.id)!, data),
    updateMany: async ({ where, data }: { where: { id: string; attempts?: { lt: number } }; data: { attempts?: { increment: number }; used_at?: Date } }) => {
      const row = rows.find((item) => item.id === where.id && !item.used_at && (!where.attempts || item.attempts < where.attempts.lt));
      if (!row) return { count: 0 };
      if (data.attempts) row.attempts += data.attempts.increment;
      if (data.used_at) row.used_at = data.used_at;
      return { count: 1 };
    },
    deleteMany: async ({ where }: { where: { id: string } }) => {
      rows.splice(rows.findIndex((row) => row.id === where.id), 1);
      return { count: 1 };
    }
  };
  return { rows, db: { security_codes: table } as never };
}

const admin = { id: "admin", email: "boss@example.test" };
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 27, 12, minutes));

function mailbox() {
  const letters: Array<{ to: string; code: string }> = [];
  return { letters, send: async (email: { to: string; text: string }) => void letters.push({ to: email.to, code: /\d{6}/u.exec(email.text)![0] }) };
}

test("the code goes to the admin's own email, works once and only for 10 minutes", async () => {
  const { db } = memoryCodes();
  const { letters, send } = mailbox();
  assert.equal(await sendAdminLoginCode(db, admin, { send, now: at(0), secret: "s" }), "AdminCodeSent");
  assert.equal(letters[0]!.to, "boss@example.test");
  const code = letters[0]!.code;
  assert.equal(await checkAdminLoginCode(db, { adminId: "other", code, now: at(1), secret: "s" }), "AdminCodeExpired");
  assert.equal(await checkAdminLoginCode(db, { adminId: "admin", code, now: at(1), secret: "s" }), null);
  assert.equal(await checkAdminLoginCode(db, { adminId: "admin", code, now: at(2), secret: "s" }), "AdminCodeExpired");

  assert.equal(await sendAdminLoginCode(db, admin, { send, now: at(3), secret: "s" }), "AdminCodeSent");
  assert.equal(await checkAdminLoginCode(db, { adminId: "admin", code: letters[1]!.code, now: at(13), secret: "s" }), "AdminCodeExpired");
});

test("guessing stops after five tries, even with the right code", async () => {
  const { db } = memoryCodes();
  const { letters, send } = mailbox();
  await sendAdminLoginCode(db, admin, { send, now: at(0), secret: "s" });
  const wrong = letters[0]!.code === "000000" ? "111111" : "000000";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal(await checkAdminLoginCode(db, { adminId: "admin", code: wrong, now: at(1), secret: "s" }), "AdminCodeWrong");
  }
  assert.equal(await checkAdminLoginCode(db, { adminId: "admin", code: letters[0]!.code, now: at(1), secret: "s" }), "AdminCodeExpired");
});

test("letters are limited, and an unsent letter never lets anyone in", async () => {
  const { db, rows } = memoryCodes();
  const { send } = mailbox();
  assert.equal(await sendAdminLoginCode(db, admin, { send, now: at(0), secret: "s" }), "AdminCodeSent");
  assert.equal(await sendAdminLoginCode(db, admin, { send, now: at(0), secret: "s" }), "AdminCodeWait");
  for (let minute = 2; minute <= 10; minute += 2) assert.equal(await sendAdminLoginCode(db, admin, { send, now: at(minute), secret: "s" }), "AdminCodeSent");
  assert.equal(await sendAdminLoginCode(db, admin, { send, now: at(12), secret: "s" }), "AdminCodeLimit");

  const original = console.error;
  console.error = () => {};
  try {
    rows.length = 0;
    assert.equal(await sendAdminLoginCode(db, admin, { send: async () => { throw new Error("smtp"); }, now: at(0), secret: "s" }), "AdminCodeMail");
    assert.equal(rows.length, 0);
  } finally {
    console.error = original;
  }
});

test("the right password alone never signs an admin in, and an artist needs no code", async () => {
  const users = prisma.user as unknown as { findMany: unknown };
  const access = prisma.moderator_access as unknown as { findUnique: unknown };
  const codes = prisma as unknown as { security_codes: unknown };
  const original = { find: users.findMany, access: access.findUnique, codes: codes.security_codes, error: console.error };
  const password = await hashPassword("DevPass123!");
  let isAdmin = true;
  users.findMany = async () => [{ id: "u1", email: "two-step@example.test", name: "A", password, avatar: null, isAdmin }];
  access.findUnique = async () => null;
  console.error = () => {};
  const signIn = (extra = {}) => authorizeUserCredentials({ email: "two-step@example.test", password: "DevPass123!", ...extra });
  try {
    // Whatever breaks (here the table), the answer is a refusal.
    codes.security_codes = { findMany: async () => { throw new Error("down"); }, findFirst: async () => { throw new Error("down"); } };
    await assert.rejects(signIn(), /^Error: AdminCodeMail$/u);
    await assert.rejects(signIn({ code: "123456" }), /^Error: AdminCodeMail$/u);
    codes.security_codes = { findFirst: async () => null };
    await assert.rejects(signIn({ code: "123456" }), /^Error: AdminCodeExpired$/u);
    isAdmin = false;
    assert.equal((await signIn())?.role, "USER");
  } finally {
    users.findMany = original.find;
    access.findUnique = original.access;
    codes.security_codes = original.codes;
    console.error = original.error;
  }
});

test("only the server setting turns the code off", () => {
  assert.equal(isAdminLoginCodeRequired({}), true);
  assert.equal(isAdminLoginCodeRequired({ ADMIN_LOGIN_EMAIL_CODE: "" }), true);
  assert.equal(isAdminLoginCodeRequired({ ADMIN_LOGIN_EMAIL_CODE: "off" }), false);
});
