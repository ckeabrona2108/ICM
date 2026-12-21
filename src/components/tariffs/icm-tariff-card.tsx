"use client";

import * as React from "react";
import { ArrowUpRight, Check } from "lucide-react";

import { ctaClass } from "@/components/ui/cta";
import { cn } from "@/lib/utils";
import type { IcmTariffTier } from "@/lib/icm-tariffs";

function cleanLeadingDecor(value: string): string {
  return value.replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

function IcmTariffCardBase({
  tier,
  className,
  ctaMode = "landing",
  ctaLabel,
  showTierBadge = false,
  showCurrentPlanBadge,
  ctaDisabled,
  ctaLoading,
  onCtaClick,
  onShowDetails
}: {
  tier: IcmTariffTier;
  className?: string;
  /** landing — текст с лендинга; dashboard — действие в ЛК */
  ctaMode?: "landing" | "dashboard";
  ctaLabel?: string;
  showTierBadge?: boolean;
  showCurrentPlanBadge?: boolean;
  ctaDisabled?: boolean;
  ctaLoading?: boolean;
  onCtaClick?: () => void;
  /** Opens the «Все возможности» window; no link when not given. */
  onShowDetails?: () => void;
}) {
  const btnLabel =
    ctaLabel ?? (ctaMode === "dashboard" ? "Подключить" : `Выбрать ${tier.title}`);
  const description = cleanLeadingDecor(tier.description);
  const features = tier.features.map(cleanLeadingDecor);
  const handleCtaClick = React.useCallback(() => {
    if (onCtaClick) {
      onCtaClick();
      return;
    }
    if (ctaMode === "landing" && typeof window !== "undefined") {
      // Subscriptions are bought in the cabinet: sign up (or in) and land on the subscription page.
      window.location.href = "/register?callbackUrl=%2Fdashboard%2Fsubscription";
    }
  }, [ctaMode, onCtaClick]);

  return (
    <div
      className={cn(
        "group relative flex h-full flex-col overflow-hidden rounded-[28px] border p-6 transition-[border-color] duration-200 sm:p-7",
        tier.popular
          ? "border-[#7b61ff]/60 bg-[radial-gradient(120%_60%_at_50%_0%,rgba(123,97,255,0.20),transparent_60%),linear-gradient(180deg,rgba(22,20,38,0.98),rgba(12,12,20,0.98))]"
          : "border-white/[0.07] bg-[linear-gradient(180deg,rgba(18,19,29,0.98),rgba(11,12,18,0.98))] [@media(hover:hover)]:hover:border-white/[0.14]",
        className
      )}
    >
      {tier.popular ? (
        <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(168,140,255,0.8),transparent)]" />
      ) : null}

      {/* On a narrow card the badges move under the title instead of squeezing next to it. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="shrink-0 text-[24px] font-bold tracking-[-0.03em] text-white sm:text-[26px]">{tier.title}</h3>
        <div className="flex flex-wrap items-center gap-2">
          {tier.popular ? (
            <span className="whitespace-nowrap text-[13px] font-medium text-[#c4b5fd]">Популярный</span>
          ) : null}
          {showCurrentPlanBadge ? (
            <span className="whitespace-nowrap rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] font-semibold text-emerald-200">
              Текущий план
            </span>
          ) : null}
          {showTierBadge ? (
            <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-white/70">
              <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
              {tier.badge}
            </span>
          ) : null}
        </div>
      </div>
      <p className="mt-2 text-[14px] leading-[1.55] text-white/58 sm:min-h-[4.65em] sm:text-[15px]">{description}</p>

      <div className="mt-6">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span
            className={cn(
              "text-[40px] font-bold tracking-[-0.04em] text-white sm:text-[44px]"
            )}
          >
            {tier.price}
          </span>
          <span className="text-[15px] font-medium text-white/48">{tier.period}</span>
        </div>
        <div className="mt-1 flex min-h-[24px] flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium sm:text-[14px]">
          {tier.secondaryPrice ? (
            <span className="text-white/60">
              {tier.secondaryPrice.replace(/^или\s+/u, "≈ ").replace("/мес", " в месяц")}
            </span>
          ) : null}
          {tier.savingsNote ? (
            <span className="text-[13px] font-semibold text-emerald-300">
              {tier.savingsNote}
            </span>
          ) : null}
        </div>
      </div>

      <p className="mt-4 min-h-[20px] text-[13.5px] font-medium text-[#c4b5fd]">
        {tier.promoBadge ? cleanLeadingDecor(tier.promoBadge.label) : null}
      </p>

      <div className="mt-5 h-px w-full bg-white/[0.08]" />

      <ul className="mt-5 space-y-3">
        {features.map((f) => (
          <li key={f} className="flex items-start gap-3 text-[14px] leading-relaxed text-white/80">
            <span
              className={cn(
                "mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                tier.popular ? "bg-[#7b61ff] text-white" : "border border-white/[0.1] bg-white/[0.04] text-violet-200"
              )}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
            </span>
            <span>{f}</span>
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-6">
        <button
          type="button"
          onClick={handleCtaClick}
          disabled={ctaDisabled || ctaLoading}
          className={ctaClass(tier.popular ? "primary" : "outline", "md", "w-full")}
        >
          {ctaLoading ? "Переход к оплате..." : btnLabel}
        </button>
        {onShowDetails ? (
          <button
            type="button"
            onClick={onShowDetails}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 py-1.5 text-[14px] font-medium text-white/55 transition-colors duration-150 hover:text-white"
          >
            Все возможности <ArrowUpRight className="size-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

export const IcmTariffCard = React.memo(IcmTariffCardBase);
IcmTariffCard.displayName = "IcmTariffCard";
