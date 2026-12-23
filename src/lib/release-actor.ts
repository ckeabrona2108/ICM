import { AsyncLocalStorage } from "node:async_hooks";

import { getServerSession, type Session } from "next-auth";

import { authOptions } from "@/lib/auth";

/**
 * Who saves or submits a release. The release wizard uses the browser session; the partner API runs
 * the very same draft and submit handlers on behalf of the partner's account. The actor is set only
 * by our own server code (never from a request), so a request cannot pretend to be someone else.
 */
const actorStore = new AsyncLocalStorage<Session>();

export function runAsReleaseActor<T>(user: { id: string; email: string | null; name: string | null }, run: () => Promise<T>): Promise<T> {
  const session = {
    user: { id: user.id, email: user.email ?? "", name: user.name ?? "", image: null, role: "USER" },
    expires: new Date(Date.now() + 5 * 60 * 1000).toISOString()
  } as unknown as Session;
  return actorStore.run(session, run);
}

/** The release actor: the partner API's account inside {@link runAsReleaseActor}, otherwise the browser session. */
export async function getReleaseSession(): Promise<Session | null> {
  return actorStore.getStore() ?? getServerSession(authOptions);
}
