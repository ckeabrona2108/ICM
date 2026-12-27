import type { Prisma, PrismaClient } from "@prisma/client";

// Ending sign-ins. A sign-in lives in the browser's cookie for 30 days and is not listed anywhere, so a
// new password alone would not close it. Instead a mark "everything before this moment is over" is kept
// for the account, and every request compares its sign-in with the marks. The marks live in
// `security_codes` with an action of their own.

const ACTION = "signout";

type RevocationDb = Pick<PrismaClient, "security_codes">;

/** The mark itself, for a transaction. `keep` is the sign-in that stays: the one changing the password. */
export function signOutMark(userId: string, keep?: string | null, now: Date = new Date()): Prisma.security_codesUncheckedCreateInput {
  return { user_id: userId, action: ACTION, channel: "session", code_hash: keep || "all", created_at: now, expires_at: now, used_at: now };
}

export async function endSignIns(db: RevocationDb, userId: string, keep?: string | null): Promise<void> {
  await db.security_codes.create({ data: signOutMark(userId, keep), select: { id: true } });
}

/** A sign-in made before marks existed has no time of its own: any mark ends it. */
export async function isSignInEnded(
  db: RevocationDb,
  signIn: { userId: string; signedInAt?: number; signInId?: string }
): Promise<boolean> {
  const mark = await db.security_codes.findFirst({
    where: {
      user_id: signIn.userId,
      action: ACTION,
      created_at: { gte: new Date(signIn.signedInAt ?? 0) },
      ...(signIn.signInId ? { code_hash: { not: signIn.signInId } } : {})
    },
    select: { id: true }
  });
  return Boolean(mark);
}
