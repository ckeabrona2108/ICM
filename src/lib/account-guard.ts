import { NextResponse } from "next/server";

import { ACCOUNT_HEADER } from "@/lib/account-guard-shared";

export const OTHER_ACCOUNT_MESSAGE =
  "В этом браузере уже открыт другой аккаунт, поэтому релиз не сохранён. Войдите в прежний аккаунт и обновите страницу.";

/**
 * A page left open from another account must not write into the one signed in now: the form says whose
 * it is, and a mismatch is refused. No header (the partner API, an older page) means nothing to compare.
 */
export function refuseOtherAccount(request: Request, sessionUserId: string): NextResponse | null {
  const pageAccount = request.headers.get(ACCOUNT_HEADER)?.trim();
  if (!pageAccount || pageAccount === sessionUserId) return null;
  return NextResponse.json({ error: OTHER_ACCOUNT_MESSAGE }, { status: 409, headers: { "Cache-Control": "no-store" } });
}
