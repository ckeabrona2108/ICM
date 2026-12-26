"use client";

import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

/** The steps by name. A finished step is a button: one press takes the artist back to it. */
export function WizardStepsBar({
  items,
  activeIndex,
  onOpen
}: {
  items: ReadonlyArray<{ key: string; label: string }>;
  activeIndex: number;
  onOpen?: (index: number) => void;
}) {
  return (
    <nav aria-label="Шаги релиза">
      <p className="mb-2.5 text-[13px] text-white/60 md:hidden">
        <span className="tabular-nums">{activeIndex + 1} из {items.length}</span> · <span className="font-medium text-white">{items[activeIndex]?.label}</span>
      </p>
      <ol className="flex gap-1.5">
        {items.map((item, index) => {
          const done = index < activeIndex;
          const active = index === activeIndex;
          return (
            <li key={item.key} className="min-w-0 flex-1" aria-current={active ? "step" : undefined}>
              <button
                type="button"
                disabled={!done || !onOpen}
                onClick={() => onOpen?.(index)}
                aria-label={item.label}
                className="group block w-full rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b8a8ff] disabled:cursor-default"
              >
                <span
                  className={cn(
                    "block h-[3px] rounded-full transition-colors duration-200",
                    done || active ? "bg-[#7b61ff]" : "bg-white/[0.1]",
                    done && "opacity-50 group-enabled:group-hover:opacity-100"
                  )}
                />
                <span
                  className={cn(
                    "mt-2.5 flex items-center gap-1 text-[12.5px] transition-colors duration-150 max-md:hidden",
                    active ? "font-semibold text-white" : done ? "text-white/70 group-enabled:group-hover:text-white" : "text-white/45"
                  )}
                >
                  <span className="truncate">{item.label}</span>
                  {done ? <Check className="h-3 w-3 shrink-0 text-white/50" aria-hidden /> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
