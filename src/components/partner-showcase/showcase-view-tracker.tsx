"use client";

import { useEffect, useRef } from "react";

export function ShowcaseViewTracker({
  partnerSlug,
  serviceSlug,
  referral
}: {
  partnerSlug: string;
  serviceSlug?: string;
  referral: boolean;
}) {
  const lastSent = useRef<string | null>(null);

  useEffect(() => {
    const visit = JSON.stringify([partnerSlug, serviceSlug, referral]);

    function reportVisibleView() {
      if (document.visibilityState !== "visible" || lastSent.current === visit) return;
      lastSent.current = visit;
      document.removeEventListener("visibilitychange", reportVisibleView);

      void fetch("/api/public/partner-analytics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        keepalive: true,
        body: JSON.stringify({ partnerSlug, serviceSlug, referrer: document.referrer, referral })
      }).catch(() => undefined);
    }

    if (lastSent.current === visit) return;
    document.addEventListener("visibilitychange", reportVisibleView);
    reportVisibleView();
    return () => document.removeEventListener("visibilitychange", reportVisibleView);
  }, [partnerSlug, serviceSlug, referral]);

  return null;
}
