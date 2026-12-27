import { isGutTableMissing, reconcileGutCodes } from "@/lib/gut/registry";
import { syncGutSheet } from "@/lib/gut/sheet";
import { prisma } from "@/lib/prisma";

const EVERY_MS = 60_000;
/** Accepted releases and transfers change rarely: they are re-read on every tenth pass. */
const FULL_EVERY = 10;

const shared = globalThis as unknown as { gutTimer?: NodeJS.Timeout };

/** Every minute: codes for releases that came to moderation, then the copy in the Google sheet. */
export function startGutTimer() {
  if (shared.gutTimer) return;
  let running = false;
  let pass = 0;
  shared.gutTimer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const { issued } = await reconcileGutCodes(prisma, { full: pass % FULL_EVERY === 0 });
      pass += 1;
      if (issued > 0) console.info("[gut] codes given out", { issued });
      await syncGutSheet(prisma);
    } catch (error) {
      // Before the table is created on the server there is nothing to do.
      if (!isGutTableMissing(error)) console.error("[gut] pass failed", error);
    } finally {
      running = false;
    }
  }, EVERY_MS);
  shared.gutTimer.unref();
}
