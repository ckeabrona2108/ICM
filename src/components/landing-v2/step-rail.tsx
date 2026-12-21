"use client";

import * as React from "react";
import { useInView, useReducedMotion } from "framer-motion";

const STEP_MS = 3600;

/**
 * Steps in a row that light up one after another: a line fills over the active step,
 * then the next one takes over. Hover or tap picks a step and the cycle goes on from it.
 */
export function StepRail({ steps, columns }: { steps: { title: string; text: string }[]; columns?: string }) {
  const ref = React.useRef<HTMLOListElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const reduce = useReducedMotion();
  const [active, setActive] = React.useState(0);
  const [cycle, setCycle] = React.useState(0);

  React.useEffect(() => {
    if (!inView || reduce) return;
    const id = window.setTimeout(() => setActive((a) => (a + 1) % steps.length), STEP_MS);
    return () => window.clearTimeout(id);
  }, [inView, reduce, active, cycle, steps.length]);

  const pick = (i: number) => {
    setActive(i);
    setCycle((c) => c + 1);
  };

  return (
    <ol ref={ref} className={`mt-12 grid gap-x-8 gap-y-8 ${columns ?? "sm:grid-cols-2 lg:grid-cols-4"}`}>
      {steps.map((step, i) => {
        const on = i === active;
        const past = i < active;
        return (
          <li key={step.title}>
            <button
              type="button"
              onClick={() => pick(i)}
              onMouseEnter={() => pick(i)}
              aria-current={on ? "step" : undefined}
              className="group block w-full text-left focus-visible:outline-none"
            >
              <span className="relative block h-[2px] overflow-hidden rounded-full bg-white/[0.1]">
                <span
                  key={on ? `${active}-${cycle}` : "idle"}
                  className="absolute inset-0 origin-left rounded-full bg-[#a78bfa]"
                  style={
                    on && !reduce && inView
                      ? { animation: `stepRailFill ${STEP_MS}ms linear forwards` }
                      : { transform: `scaleX(${on || past ? 1 : 0})`, opacity: past ? 0.35 : 1 }
                  }
                />
              </span>
              <span className="mt-6 flex items-center gap-2.5">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full transition-[background-color,transform] duration-300 ${
                    on ? "scale-100 bg-[#a78bfa]" : "scale-75 bg-white/20"
                  }`}
                />
                <span
                  className={`text-[19px] font-semibold tracking-[-0.02em] transition-colors duration-300 ${on ? "text-white" : "text-white/45"}`}
                >
                  {step.title}
                </span>
              </span>
              <span
                className={`mt-2 block text-[15px] leading-relaxed transition-colors duration-300 ${on ? "text-white/65" : "text-white/35"}`}
              >
                {step.text}
              </span>
            </button>
          </li>
        );
      })}
      <style>{`@keyframes stepRailFill { from { transform: scaleX(0) } to { transform: scaleX(1) } }`}</style>
    </ol>
  );
}
