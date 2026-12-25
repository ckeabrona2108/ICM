"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

import { TRANSFER_GENRES } from "@/lib/catalog-transfer-genres";
import { TRANSFER_HINTS, TRANSFER_LANGUAGES, TRANSFER_RELEASE_TYPES, type TransferHintField } from "@/lib/catalog-transfer-shared";
import { cn } from "@/lib/utils";

import { INPUT } from "./transfer-ui";

const TYPE_NOTES: Record<string, string> = { Single: "1 трек", "Maxi-Single": "2–3 трека", EP: "4–6 треков", Album: "от 7 треков", Mixtype: "микстейп" };
const MONO = new Set<TransferHintField>(["isrc", "upc", "clip"]);
const NUMERIC = new Set<TransferHintField>(["upc", "copyrightShare", "relatedShare", "copyrightTotal", "relatedTotal", "year"]);

export interface CellProps {
  field: TransferHintField;
  value: string;
  onChange: (value: string) => void;
  error?: boolean;
  id: string;
  describedBy?: string;
  placeholder?: string;
  /** What to offer where the list depends on the release: known imprints, the genre's subgenres. */
  offers?: readonly string[];
}

function optionsFor(field: TransferHintField, offers: readonly string[] | undefined): { list: readonly string[]; strict: boolean } | null {
  if (field === "type") return { list: TRANSFER_RELEASE_TYPES, strict: true };
  if (field === "language") return { list: TRANSFER_LANGUAGES, strict: true };
  if (field === "genre") return { list: TRANSFER_GENRES, strict: false };
  if (offers?.length) return { list: offers, strict: false };
  return null;
}

/** One value of the transfer sheet: a text input, with a list to pick from where the column has one. */
export function TransferCell({ field, value, onChange, id, describedBy, error, placeholder, offers }: CellProps) {
  const ref = React.useRef<HTMLInputElement>(null);
  const [open, setOpen] = React.useState(false);
  /** What is typed right now; null — nothing yet, the whole list is shown. */
  const [typed, setTyped] = React.useState<string | null>(null);
  const [cursor, setCursor] = React.useState(-1);
  const options = optionsFor(field, offers);
  const query = (typed ?? "").trim().toLowerCase();
  const found = options ? options.list.filter((item) => !query || item.toLowerCase().includes(query)) : [];
  const listId = React.useId();

  const pick = (item: string) => {
    onChange(item);
    setTyped(null);
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
      setTyped(null);
    } else if (options && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      if (!open) setOpen(true);
      else if (found.length > 0) setCursor((at) => (event.key === "ArrowDown" ? (at + 1) % found.length : (at <= 0 ? found.length : at) - 1));
    } else if (event.key === "Enter") {
      // Enter picks from the list; without one it goes to the next screen, as in any form.
      if (open && found[cursor]) {
        event.preventDefault();
        pick(found[cursor]);
      }
    }
  };

  return (
    <div className="relative">
      <input
        ref={ref}
        value={options?.strict && typed !== null ? typed : value}
        onChange={(event) => {
          setTyped(event.target.value);
          setCursor(options?.strict ? 0 : -1);
          setOpen(true);
          if (!options?.strict) onChange(event.target.value);
        }}
        onFocus={(event) => {
          setOpen(true);
          setCursor(-1);
          if (options) event.currentTarget.select();
        }}
        onClick={(event) => {
          setOpen(true);
          // The mouse drops the selection made on focus; typing must search the list, not add to the old value.
          if (options && typed === null) event.currentTarget.select();
        }}
        onBlur={() => {
          if (options?.strict && query && found.length > 0) onChange(found[0]);
          setTyped(null);
          setOpen(false);
        }}
        onKeyDown={onKeyDown}
        role={options ? "combobox" : undefined}
        aria-expanded={options ? open : undefined}
        aria-controls={options && open ? listId : undefined}
        id={id}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        inputMode={NUMERIC.has(field) ? "decimal" : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder ?? `напр. ${TRANSFER_HINTS[field].example}`}
        className={cn(INPUT, "truncate", options && "pr-10", MONO.has(field) && "tabular-nums tracking-[0.01em]", error && "border-rose-400/60 bg-rose-400/[0.06]")}
      />
      {options ? <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" /> : null}
      {open && options && found.length > 0 ? (
        <CellPopover anchor={ref}>
            <ul id={listId} role="listbox" className="max-h-[232px] overflow-y-auto p-1.5">
              {found.map((item, index) => (
                <li
                  key={item}
                  role="option"
                  aria-selected={item === value}
                  ref={index === cursor ? (node) => node?.scrollIntoView({ block: "nearest" }) : undefined}
                  // Keeps the focus in the input, so the blur doesn't close the list before the click lands.
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => pick(item)}
                  className={cn("flex h-9 cursor-pointer items-center gap-2 rounded-[10px] px-2.5 text-[13.5px] text-white/80 [@media(hover:hover)]:hover:bg-white/[0.07]", index === cursor && "bg-white/[0.07] text-white")}
                >
                  <span className="min-w-0 flex-1 truncate">{item}</span>
                  {field === "type" ? <span className="text-[12.5px] text-white/40">{TYPE_NOTES[item]}</span> : null}
                  {item === value ? <Check className="h-3.5 w-3.5 text-[#a99bff]" /> : null}
                </li>
              ))}
            </ul>
        </CellPopover>
      ) : null}
    </div>
  );
}

/** Opens under its field, in a portal, so no card can cut it. */
function CellPopover({ anchor, children }: { anchor: React.RefObject<HTMLElement | null>; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const place = () => {
      const target = anchor.current;
      const node = ref.current;
      if (!target || !node) return;
      const rect = target.getBoundingClientRect();
      const above = rect.bottom + 6 + node.offsetHeight > window.innerHeight && rect.top - 6 - node.offsetHeight > 0;
      node.style.left = `${Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - node.offsetWidth - 8))}px`;
      node.style.top = `${above ? rect.top - 6 - node.offsetHeight : rect.bottom + 6}px`;
      node.style.transformOrigin = above ? "bottom left" : "top left";
      node.style.width = `${rect.width}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    if (ref.current) observer.observe(ref.current);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [anchor]);

  return createPortal(
    <div
      ref={ref}
      className="icm-cell-popover fixed z-[300] overflow-hidden rounded-[16px] border border-white/[0.09] bg-[#191a23] shadow-[0_20px_50px_-18px_rgba(0,0,0,0.85)]"
    >
      {children}
    </div>,
    document.body
  );
}
