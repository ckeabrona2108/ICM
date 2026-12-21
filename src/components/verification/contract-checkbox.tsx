"use client";

import * as React from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function ContractCheckbox({
  checked,
  disabled,
  onChange,
  className
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}) {
  return (
    <div className={cn("rounded-[16px] border border-white/10 bg-white/[0.03] px-4 py-3.5 sm:px-5", className)}>
      <Label className="flex items-start gap-3 text-[14px] leading-relaxed text-white/80 [overflow-wrap:anywhere]">
        <Checkbox
          checked={checked}
          disabled={disabled}
          onChange={(event) => {
            const nextChecked = event.currentTarget.checked;
            onChange(nextChecked);
          }}
        />
        <span>Я ознакомлен и согласен с условиями договора</span>
      </Label>
      {disabled ? (
        <p className="mt-2 text-[13px] leading-relaxed text-white/55 [overflow-wrap:anywhere]">Сначала пролистайте документ до конца.</p>
      ) : null}
    </div>
  );
}
