import type { PrismaClient } from "@prisma/client";

import { canReceiveAccountEmail, sendAccountEmail, type AccountEmail } from "@/lib/account-security";
import { CODE_TTL_MS, generateSecurityCode, hashSecurityCode, MAX_CODE_ATTEMPTS, MAX_SENDS_PER_HOUR, RESEND_INTERVAL_MS } from "@/lib/security-codes";

// The second step of an admin's sign-in: after the right password a 6-digit code goes to the admin's
// own email, and only with it the session is opened. Kept in `security_codes` with its own action, so
// a sign-in code cannot be used for a payout and the other way round.
//
// If the code cannot be sent, nobody gets in: a known password must never be enough.

const ACTION = "login";

type CodeDb = Pick<PrismaClient, "security_codes">;
export type AdminLoginCodeError = "AdminCodeSent" | "AdminCodeWait" | "AdminCodeLimit" | "AdminCodeMail" | "AdminCodeWrong" | "AdminCodeExpired";

/** The way back in when mail is down: ADMIN_LOGIN_EMAIL_CODE=off in the server environment. */
export function isAdminLoginCodeRequired(env: Record<string, string | undefined> = process.env): boolean {
  return env.ADMIN_LOGIN_EMAIL_CODE?.trim().toLowerCase() !== "off";
}

export function buildAdminLoginEmail(to: string, code: string): AccountEmail {
  const warning = "Если вы сейчас не входите, кто-то знает ваш пароль: смените его. Код никому не сообщайте.";
  return {
    to,
    subject: `Код для входа в админку: ${code}`,
    text: `Код для входа в админку ICECREAMMUSIC: ${code}\n\nДействует 10 минут.\n\n${warning}`,
    html: `<p>Код для входа в админку ICECREAMMUSIC:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>Действует 10 минут.</p><p>${warning}</p>`
  };
}

export async function sendAdminLoginCode(
  db: CodeDb,
  admin: { id: string; email: string },
  options: { send?: (email: AccountEmail) => Promise<void>; now?: Date; secret?: string } = {}
): Promise<"AdminCodeSent" | "AdminCodeWait" | "AdminCodeLimit" | "AdminCodeMail"> {
  const now = options.now ?? new Date();
  if (!canReceiveAccountEmail(admin.email)) return "AdminCodeMail";

  const recent = await db.security_codes.findMany({
    where: { user_id: admin.id, action: ACTION, created_at: { gt: new Date(now.getTime() - 60 * 60_000) } },
    orderBy: { created_at: "desc" },
    select: { created_at: true, used_at: true }
  });
  const last = recent[0];
  if (last && !last.used_at && now.getTime() - last.created_at.getTime() < RESEND_INTERVAL_MS) return "AdminCodeWait";
  if (recent.length >= MAX_SENDS_PER_HOUR) return "AdminCodeLimit";

  const code = generateSecurityCode();
  const row = await db.security_codes.create({
    data: { user_id: admin.id, action: ACTION, channel: "email", code_hash: "pending", expires_at: new Date(now.getTime() + CODE_TTL_MS), created_at: now },
    select: { id: true }
  });
  await db.security_codes.update({ where: { id: row.id }, data: { code_hash: hashSecurityCode(row.id, code, options.secret) }, select: { id: true } });
  try {
    await (options.send ?? sendAccountEmail)(buildAdminLoginEmail(admin.email, code));
    return "AdminCodeSent";
  } catch (error) {
    console.error("[admin-login] code letter failed", error);
    // The previous code, if any, stays good.
    await db.security_codes.deleteMany({ where: { id: row.id } });
    return "AdminCodeMail";
  }
}

/** Null when the code is right; it works once. Only the latest code counts. */
export async function checkAdminLoginCode(
  db: CodeDb,
  params: { adminId: string; code: string; now?: Date; secret?: string }
): Promise<"AdminCodeWrong" | "AdminCodeExpired" | null> {
  const now = params.now ?? new Date();
  const row = await db.security_codes.findFirst({
    where: { user_id: params.adminId, action: ACTION },
    orderBy: { created_at: "desc" },
    select: { id: true, code_hash: true, expires_at: true, used_at: true }
  });
  if (!row || row.used_at || row.expires_at.getTime() <= now.getTime()) return "AdminCodeExpired";
  // Counted before the comparison, so parallel guesses cannot get past the limit.
  const counted = await db.security_codes.updateMany({
    where: { id: row.id, attempts: { lt: MAX_CODE_ATTEMPTS }, used_at: null },
    data: { attempts: { increment: 1 } }
  });
  if (counted.count !== 1) return "AdminCodeExpired";
  const digits = params.code.replace(/\D/gu, "");
  if (digits.length !== 6 || row.code_hash !== hashSecurityCode(row.id, digits, params.secret)) return "AdminCodeWrong";
  const used = await db.security_codes.updateMany({ where: { id: row.id, used_at: null }, data: { used_at: now } });
  return used.count === 1 ? null : "AdminCodeExpired";
}
