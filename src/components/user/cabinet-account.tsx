"use client";

import * as React from "react";

import { resolveAccountSwitch } from "@/lib/account-guard-shared";

const CabinetAccountContext = React.createContext<string | null>(null);

/** The account this page was opened for; null outside the cabinet. */
export function useCabinetAccountId(): string | null {
  return React.useContext(CabinetAccountContext);
}

/**
 * Sessions are shared by all tabs, pages are not: after signing in to another account an old tab would
 * go on showing the previous one and mixing the two. It checks who is signed in whenever it is looked
 * at again, or when another tab signs in or out, and opens afresh if that is somebody else.
 */
export function CabinetAccountProvider({ accountId, children }: { accountId: string; children: React.ReactNode }) {
  // The account of the first render: the layout may be re-rendered by the server for another one.
  const [pageAccountId] = React.useState(accountId);

  React.useEffect(() => {
    if (accountId !== pageAccountId) window.location.replace("/dashboard");
  }, [accountId, pageAccountId]);

  React.useEffect(() => {
    let checking = false;
    let stopped = false;
    const check = async () => {
      if (checking || stopped) return;
      checking = true;
      try {
        const response = await fetch("/api/auth/session", { cache: "no-store" });
        // A failed answer says nothing about who is signed in.
        if (!response.ok) return;
        const session = (await response.json()) as { user?: { id?: string } } | null;
        const target = resolveAccountSwitch(pageAccountId, session?.user?.id || null);
        if (target && !stopped) window.location.replace(target);
      } catch {
        // Offline: the next look at the page checks again.
      } finally {
        checking = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void check();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === "nextauth.message") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", onStorage);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", onStorage);
    };
  }, [pageAccountId]);

  return <CabinetAccountContext.Provider value={pageAccountId}>{children}</CabinetAccountContext.Provider>;
}
