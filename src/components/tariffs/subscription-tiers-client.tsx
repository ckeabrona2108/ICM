"use client";

import * as React from "react";

import { IcmTariffCard } from "@/components/tariffs/icm-tariff-card";
import { TariffDetailsDialog } from "@/components/tariffs/tariff-details-dialog";
import { SubscriptionPeriodToggle } from "@/components/tariffs/subscription-period-toggle";
import type {
  SubscriptionCheckoutRequest,
  SubscriptionCheckoutResponse
} from "@/lib/api/contracts";
import { getIcmTariffs } from "@/lib/icm-tariffs";
import { RELEASE_BASE_PRICE_RUB } from "@/lib/release-pricing";
import type { SubscriptionBillingPeriod } from "@/lib/subscription-billing";
import { openPaymentPage } from "@/lib/telegram-mini-app-client";

type TariffId = "standard" | "pro" | "enterprise";

function resolveCtaLabel(params: {
  hasActiveSubscription: boolean;
  currentTariffId: TariffId | null;
  targetTariffId: TariffId;
}): string {
  const { hasActiveSubscription, currentTariffId, targetTariffId } = params;

  if (!hasActiveSubscription || !currentTariffId) {
    return "Подключить";
  }

  if (targetTariffId === currentTariffId) {
    return "Продлить";
  }

  if (targetTariffId === "standard") return "Перейти на STANDARD";
  if (targetTariffId === "pro") return "Перейти на PRO";
  return "Перейти на ENTERPRISE";
}

export function SubscriptionTiersClient({
  hasActiveSubscription,
  currentTariffId
}: {
  hasActiveSubscription: boolean;
  currentTariffId: TariffId | null;
}) {
  const [pendingTariffId, setPendingTariffId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [billingPeriod, setBillingPeriod] =
    React.useState<SubscriptionBillingPeriod>("monthly");
  const [detailsId, setDetailsId] = React.useState<string | null>(null);
  const closeDetails = React.useCallback(() => setDetailsId(null), []);
  const tiers = React.useMemo(() => getIcmTariffs(billingPeriod), [billingPeriod]);

  const startCheckout = React.useCallback(async (tariffId: string) => {
    setError(null);
    setPendingTariffId(tariffId);

    try {
      const payload: SubscriptionCheckoutRequest = {
        tariffId: tariffId as "standard" | "pro" | "enterprise",
        billingPeriod
      };

      const response = await fetch("/api/subscription/upgrade", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const parsed = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        setError(parsed?.error ?? "Не удалось создать платеж.");
        return;
      }

      const parsed = (await response.json()) as SubscriptionCheckoutResponse;
      openPaymentPage(parsed.confirmationUrl);
    } catch {
      setError("Сервис оплаты временно недоступен. Повторите позже.");
    } finally {
      setPendingTariffId(null);
    }
  }, [billingPeriod]);

  return (
    <>
      <div className="mb-5 flex justify-center lg:justify-start">
        <SubscriptionPeriodToggle value={billingPeriod} onChange={setBillingPeriod} />
      </div>

      <div className="icm-step-list grid gap-5 lg:grid-cols-3">
        {tiers.map((tier) => {
          const tariffId = tier.id as TariffId;
          const isCurrent = hasActiveSubscription && tariffId === currentTariffId;
          const ctaLabel = resolveCtaLabel({
            hasActiveSubscription,
            currentTariffId,
            targetTariffId: tariffId
          });
          return (
            <IcmTariffCard
              key={tier.id}
              tier={tier}
              ctaMode="dashboard"
              ctaLabel={ctaLabel}
              showTierBadge={false}
              showCurrentPlanBadge={isCurrent}
              ctaLoading={pendingTariffId === tier.id}
              onShowDetails={() => setDetailsId(tier.id)}
              onCtaClick={() => {
                void startCheckout(tier.id);
              }}
            />
          );
        })}
      </div>

      <p className="mt-6 text-center text-[14px] text-white/55">
        Без подписки — <span className="font-semibold text-white">{RELEASE_BASE_PRICE_RUB} ₽ за релиз</span>: сингл, EP или альбом.
      </p>
      <TariffDetailsDialog
        tiers={tiers}
        activeId={detailsId}
        onChangeActive={setDetailsId}
        onClose={closeDetails}
        onChoose={(tier) => void startCheckout(tier.id)}
      />

      {error ? <p className="mt-4 text-center text-[12.5px] text-rose-300">{error}</p> : null}
    </>
  );
}
