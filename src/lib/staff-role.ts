/** Where a moderator lands after signing in, and when a page is not theirs. */
export const MODERATOR_HOME_PATH = "/admin/releases";

/** The admin sections a moderator works in, with the same rights as an admin. */
export const MODERATOR_SECTIONS = [
  "/admin/releases",
  "/admin/gut",
  "/admin/video-shots",
  "/admin/ai-generations",
  "/admin/partner-codes",
  "/admin/support/tickets",
  "/admin/verification",
  "/admin/playlists",
  "/admin/moderation-report"
] as const;

/** Admins and moderators: for the pages and requests of MODERATOR_SECTIONS only. */
export function isModerationStaff(role: string | null | undefined): boolean {
  return role === "ADMIN" || role === "MODERATOR";
}
