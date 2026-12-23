"use client";

import * as React from "react";

import { getCachedRequest } from "@/lib/client-request-cache";

type SubscriptionPayload = {
  release_quota?: { plan?: string; isActive?: boolean };
  partner_account?: { brand_name?: string; tier?: string; code?: string } | null;
  platform_label?: { brand_name?: string; prices?: { single?: number; ep?: number; album?: number } } | null;
} | null;

function loadSubscription(): Promise<SubscriptionPayload> {
  return getCachedRequest("subscription:overview", 60_000, async () => {
    const response = await fetch("/api/subscription", { method: "GET" });
    return response.ok ? await response.json().catch(() => null) : null;
  }) as Promise<SubscriptionPayload>;
}

/**
 * Lyrics, karaoke and video cost nothing extra on an active PRO / ENTERPRISE subscription and in a
 * partner account. `null` until the subscription is known (or when it could not be read).
 */
export function useExtrasIncludedInPlan(): boolean | null {
  const [included, setIncluded] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    void loadSubscription()
      .then((payload) => {
        if (cancelled) return;
        if (payload?.partner_account || payload?.platform_label) {
          setIncluded(true);
          return;
        }
        const quota = payload?.release_quota;
        if (!quota?.plan) return;
        setIncluded(Boolean(quota.isActive) && quota.plan !== "STANDARD");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return included;
}

export interface PartnerUpload {
  brandName: string;
  code: string;
  /** An artist of a partner platform: the release goes to the label, priced by the label. */
  label?: { prices: { single: number; ep: number; album: number } };
}

/** The partner account the artist uploads from (free uploads), the artist's label, or null. */
export function usePartnerUpload(): PartnerUpload | null {
  const [partner, setPartner] = React.useState<PartnerUpload | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    void loadSubscription()
      .then((payload) => {
        const account = payload?.partner_account;
        if (!cancelled && account) {
          setPartner({ brandName: account.brand_name ?? "Партнёр", code: account.code?.trim() ?? "" });
        }
        const label = payload?.platform_label;
        if (!cancelled && !account && label) {
          const prices = label.prices ?? {};
          setPartner({
            brandName: label.brand_name ?? "Лейбл",
            code: "",
            label: { prices: { single: Number(prices.single ?? 0), ep: Number(prices.ep ?? 0), album: Number(prices.album ?? 0) } }
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return partner;
}
