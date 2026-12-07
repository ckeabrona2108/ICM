"use client";

import * as React from "react";

import { LUCKY_WHEEL_OPEN_EVENT } from "@/components/lucky-wheel/lucky-wheel-popup";

// Opens the wheel window in place, without leaving the overview.
export function LuckyWheelOpenButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(LUCKY_WHEEL_OPEN_EVENT))}>
      {children}
    </button>
  );
}
