/** Which account the page was opened for; sent with the release form's saves. */
export const ACCOUNT_HEADER = "x-icm-account";

/** Where an open cabinet page goes once the browser's session is known. Null: stay. */
export function resolveAccountSwitch(pageAccountId: string, sessionUserId: string | null): "/dashboard" | "/login" | null {
  if (!sessionUserId) return "/login";
  return sessionUserId === pageAccountId ? null : "/dashboard";
}
