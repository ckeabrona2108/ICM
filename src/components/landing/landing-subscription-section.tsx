"use client";

import * as React from "react";

import { Reveal } from "@/components/landing/reveal";
import { SectionTitle } from "@/components/landing-v2/sections-v2";
import { IcmTariffCard } from "@/components/tariffs/icm-tariff-card";
import { TariffDetailsDialog } from "@/components/tariffs/tariff-details-dialog";
import { SubscriptionPeriodToggle } from "@/components/tariffs/subscription-period-toggle";
import { getIcmTariffs } from "@/lib/icm-tariffs";
import { RELEASE_BASE_PRICE_RUB } from "@/lib/release-pricing";
import type { SubscriptionBillingPeriod } from "@/lib/subscription-billing";

export function LandingSubscriptionSection() {
  const [billingPeriod, setBillingPeriod] =
    React.useState<SubscriptionBillingPeriod>("monthly");
  const tiers = React.useMemo(() => getIcmTariffs(billingPeriod), [billingPeriod]);
  const [detailsId, setDetailsId] = React.useState<string | null>(null);
  const closeDetails = React.useCallback(() => setDetailsId(null), []);
  const choose = React.useCallback(() => {
    // Subscriptions are bought in the cabinet: sign up (or in) and land on the subscription page.
    window.location.href = "/register?callbackUrl=%2Fdashboard%2Fsubscription";
  }, []);

  return (
    <section
      id="subscriptions"
      className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24"
    >
      <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <SectionTitle
          first="Тарифы"
          second="под твой ритм релизов"
          text="Платите помесячно или сразу за год — годовая оплата выгоднее на 40%. На ENTERPRISE артисту остаётся 100% дохода."
        />
        <Reveal delay={0.05} className="shrink-0">
          <SubscriptionPeriodToggle value={billingPeriod} onChange={setBillingPeriod} />
        </Reveal>
      </div>

      <Reveal delay={0.08} className="mt-12">
        <div className="grid gap-5 lg:grid-cols-3">
          {tiers.map((tier) => (
            <IcmTariffCard
              key={`${billingPeriod}-${tier.id}`}
              tier={tier}
              showTierBadge={false}
              onShowDetails={() => setDetailsId(tier.id)}
            />
          ))}
        </div>
      </Reveal>

      <Reveal delay={0.1} className="mt-6 text-center">
        <p className="text-[14px] text-white/55 sm:text-[15px]">
          Без подписки — <span className="font-semibold text-white">{RELEASE_BASE_PRICE_RUB} ₽ за релиз</span>: сингл,
          EP или альбом. Первый сингл — бесплатно.
        </p>
      </Reveal>
      <TariffDetailsDialog
        tiers={tiers}
        activeId={detailsId}
        onChangeActive={setDetailsId}
        onClose={closeDetails}
        onChoose={choose}
      />
    </section>
  );
}
