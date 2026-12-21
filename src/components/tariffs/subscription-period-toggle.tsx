"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import type { SubscriptionBillingPeriod } from "@/lib/subscription-billing";

export function SubscriptionPeriodToggle({
  value,
  onChange,
  className
}: {
  value: SubscriptionBillingPeriod;
  onChange: (value: SubscriptionBillingPeriod) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex flex-wrap items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.04] p-1.5",
        className
      )}
    >
      <ToggleButton active={value === "monthly"} onClick={() => onChange("monthly")}>
        Ежемесячно
      </ToggleButton>
      <ToggleButton active={value === "yearly"} onClick={() => onChange("yearly")}>
        Ежегодно
        <span
          className={cn(
            "ml-1.5 text-[12px] font-bold transition-colors duration-150",
            value === "yearly" ? "text-[#6a4ff0]" : "text-[#c4b5fd]"
          )}
        >
          −40%
        </span>
      </ToggleButton>
    </div>
  );
}

function ToggleButton({
  active,
  onClick,
  children
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center rounded-full px-4 py-2 text-[13.5px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
        active
          ? "bg-white text-[#111318]"
          : "text-white/72 hover:bg-white/[0.06] hover:text-white"
      )}
    >
      {children}
    </button>
  );
}
