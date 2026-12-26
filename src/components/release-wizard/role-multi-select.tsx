"use client";

import * as React from "react";
import { Check, ChevronDown, X } from "lucide-react";

import type { PersonRoleOption } from "@/lib/person-roles";
import { cn } from "@/lib/utils";

const norm = (value: string) => value.trim().toLowerCase();

/** Several roles for one person: chosen ones stand as chips, the list stays open while they are ticked. */
export function RoleMultiSelect({ roles, onChange, options, personName }: {
  roles: string[];
  onChange: (roles: string[]) => void;
  options: PersonRoleOption[];
  personName: string;
}) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const toggleRef = React.useRef<HTMLButtonElement | null>(null);
  const listId = React.useId();

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const has = (role: string) => roles.some((item) => norm(item) === norm(role));
  const remove = (role: string) => onChange(roles.filter((item) => norm(item) !== norm(role)));
  // Older releases may carry a role that is no longer offered: it can be removed, not picked again.
  const labelOf = (role: string) => options.find((option) => norm(option.value) === norm(role))?.label ?? role;
  const person = personName.trim() || "персоны";

  return (
    <div ref={rootRef} className="relative min-w-0">
      <div
        className={cn(
          "relative flex min-h-12 w-full flex-wrap items-center gap-1.5 rounded-xl border bg-white/[0.03] py-2 pl-3 pr-10 transition-colors",
          open ? "border-[var(--ux-accent)]/60" : "border-white/[0.1] hover:border-white/[0.18]"
        )}
      >
        <button
          ref={toggleRef}
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`Роли: ${person}${roles.length ? `, выбрано: ${roles.map(labelOf).join(", ")}` : ", не выбраны"}`}
          className="absolute inset-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b8a8ff]"
        />
        {roles.length === 0 ? <span className="pointer-events-none text-[14px] text-white/50">Роли</span> : null}
        {roles.map((role) => (
          <span key={role} className="pointer-events-none relative inline-flex items-center rounded-lg bg-white/[0.1] pl-2.5 text-[12.5px] text-white">
            {labelOf(role)}
            <button
              type="button"
              onClick={() => remove(role)}
              aria-label={`Убрать роль «${labelOf(role)}»`}
              className="pointer-events-auto grid h-7 w-7 place-items-center rounded-lg text-white/60 transition-colors hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <ChevronDown className={cn("pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50 transition-transform", open && "rotate-180")} />
      </div>
      {open ? (
        <div id={listId} role="group" aria-label={`Роли: ${person}`} className="absolute inset-x-0 top-full z-30 mt-1.5 rounded-xl border border-white/[0.12] bg-[#1c1c1d] p-1 shadow-[0_18px_40px_rgba(0,0,0,0.5)] sm:min-w-[220px]">
          {options.map((option) => {
            const checked = has(option.value);
            return (
              <label key={option.value} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-[14px] text-white/85 transition-colors hover:bg-white/[0.06] has-[:focus-visible]:bg-white/[0.08]">
                {option.label}
                <input type="checkbox" className="sr-only" checked={checked} onChange={() => (checked ? remove(option.value) : onChange([...roles, option.value]))} />
                <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-md border", checked ? "border-[var(--ux-accent)] bg-[var(--ux-accent)]" : "border-white/[0.18]")}>
                  {checked ? <Check className="h-3.5 w-3.5 text-white" /> : null}
                </span>
              </label>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
