"use client";

import * as React from "react";
import { Check, ChevronDown, Search } from "lucide-react";

import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  /** Neighbours with the same group stand under its heading. */
  group?: string;
}

/** A longer list gets a search line on top. */
const SEARCH_FROM = 12;
const norm = (value: string) => value.trim().toLocaleLowerCase("ru-RU").replace(/ё/gu, "е");

/** One choice from a list, drawn like the list of roles instead of the browser's own menu. */
export function WizardSelect({ value, onChange, options, placeholder, label }: {
  value: string;
  onChange: (value: string) => void;
  options: (SelectOption | string)[];
  placeholder?: string;
  /** The field's name for screen readers. */
  label?: string;
}) {
  const items = React.useMemo(() => options.map((item) => (typeof item === "string" ? { value: item, label: item } : item) as SelectOption), [options]);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(-1);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const toggleRef = React.useRef<HTMLButtonElement | null>(null);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const searchRef = React.useRef<HTMLInputElement | null>(null);
  const typed = React.useRef({ text: "", at: 0 });
  const id = React.useId();

  const searchable = items.length > SEARCH_FROM;
  const shown = React.useMemo(() => {
    const text = norm(query);
    return text ? items.filter((item) => norm(item.label).includes(text) || norm(item.group ?? "").includes(text)) : items;
  }, [items, query]);
  const chosen = items.find((item) => item.value === value);

  const show = () => {
    setQuery("");
    setActive(Math.max(0, items.findIndex((item) => item.value === value)));
    setOpen(true);
  };
  const close = (focus = true) => {
    setOpen(false);
    if (focus) toggleRef.current?.focus({ preventScroll: true });
  };
  const pick = (item: SelectOption | undefined) => {
    if (!item || item.disabled) return;
    if (item.value !== value) onChange(item.value);
    close();
  };

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  React.useLayoutEffect(() => {
    if (!open) return;
    panelRef.current?.scrollIntoView({ block: "nearest" });
    // On a phone the keyboard would cover the list: there the search line waits for a tap.
    const target = searchable && window.matchMedia("(hover: hover)").matches ? searchRef.current : listRef.current;
    target?.focus({ preventScroll: true });
  }, [open, searchable]);

  // Only the list scrolls to the option, never the page.
  React.useLayoutEffect(() => {
    const list = listRef.current;
    const option = open ? list?.querySelector<HTMLElement>('[data-active="true"]') : null;
    if (!list || !option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop - 4;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight + 4;
  }, [open, active, shown]);

  const move = (from: number, step: 1 | -1) => {
    for (let index = from; index >= 0 && index < shown.length; index += step) {
      if (!shown[index].disabled) return setActive(index);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        show();
      }
      return;
    }
    const inSearch = event.target === searchRef.current;
    if (event.key === "ArrowDown") move(active + 1, 1);
    else if (event.key === "ArrowUp") move(active - 1, -1);
    else if (event.key === "Home" && !inSearch) move(0, 1);
    else if (event.key === "End" && !inSearch) move(shown.length - 1, -1);
    else if (event.key === "Enter" || (event.key === " " && !inSearch)) pick(shown[active]);
    else if (event.key === "Escape") close();
    else if (event.key === "Tab") return setOpen(false);
    else if (!inSearch && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      typed.current = { text: event.timeStamp - typed.current.at < 800 ? typed.current.text + event.key : event.key, at: event.timeStamp };
      const found = shown.findIndex((item) => !item.disabled && norm(item.label).startsWith(norm(typed.current.text)));
      if (found >= 0) setActive(found);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div ref={rootRef} className="relative min-w-0" onKeyDown={onKeyDown}>
      <button
        ref={toggleRef}
        type="button"
        onClick={() => (open ? close() : show())}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${label ?? placeholder ?? "Выберите"}${chosen ? `: ${chosen.label}` : ""}`}
        className={cn(
          "flex h-12 w-full items-center justify-between gap-3 rounded-xl border bg-white/[0.03] pl-4 pr-3.5 text-left text-[15px] font-medium transition-colors",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b8a8ff]",
          open ? "border-[var(--ux-accent)]/60" : "border-white/10 hover:border-white/20",
          chosen ? "text-[var(--ux-text)]" : "text-white/50"
        )}
      >
        <span className="truncate">{chosen?.label ?? placeholder ?? "Выберите"}</span>
        <ChevronDown aria-hidden className={cn("h-4 w-4 shrink-0 text-white/50 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div ref={panelRef} className="absolute inset-x-0 top-full z-30 mt-1.5 scroll-mb-24 rounded-xl border border-white/[0.12] bg-[#1c1c1d] p-1 shadow-[0_18px_40px_rgba(0,0,0,0.5)]">
          {searchable ? (
            <div className="relative mb-1 border-b border-white/[0.08] pb-1">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-[14px] h-4 w-4 text-white/45" />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
                placeholder="Найти"
                aria-label="Поиск по списку"
                role="combobox"
                aria-expanded
                aria-controls={id}
                aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
                autoComplete="off"
                className="h-11 w-full rounded-lg bg-transparent pl-9 pr-3 text-[16px] text-white outline-none placeholder:text-white/45 sm:text-[14px]"
              />
            </div>
          ) : null}
          <div
            ref={listRef}
            id={id}
            role="listbox"
            tabIndex={-1}
            aria-label={label ?? placeholder ?? "Список"}
            aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
            className="relative max-h-[264px] overflow-y-auto overscroll-contain outline-none [scrollbar-color:rgba(255,255,255,0.18)_transparent] [scrollbar-width:thin]"
          >
            {shown.length === 0 ? <p className="px-3 py-3 text-[14px] text-white/60">Ничего не нашли</p> : null}
            {shown.map((item, index) => {
              const selected = item.value === value;
              return (
                <React.Fragment key={item.value}>
                  {item.group && item.group !== shown[index - 1]?.group ? (
                    <p className="px-3 pb-1 pt-3 text-[12px] text-white/50">{item.group}</p>
                  ) : null}
                  <div
                    id={`${id}-${index}`}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={item.disabled || undefined}
                    data-active={index === active}
                    onPointerMove={() => index !== active && setActive(index)}
                    onClick={() => pick(item)}
                    className={cn(
                      "flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 py-2 text-[14px]",
                      item.disabled ? "cursor-not-allowed text-white/35" : "cursor-pointer text-white/85",
                      index === active && !item.disabled && "bg-white/[0.07] text-white"
                    )}
                  >
                    <span className="min-w-0">{item.label}</span>
                    {selected ? (
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-[var(--ux-accent)]">
                        <Check aria-hidden className="h-3.5 w-3.5 text-white" />
                      </span>
                    ) : null}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
