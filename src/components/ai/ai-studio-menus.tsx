"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";

import { cn } from "@/lib/utils";

export interface ChipMenuItem {
  id: string;
  label: string;
  description?: string | null;
  meta?: string | null;
}

type Placement = "up" | "down";
type Align = "left" | "right";

/**
 * Fixed position of a panel next to its button. The panel lives in a portal on <body>,
 * so cards with overflow-hidden around the composer can no longer clip it.
 */
function useAnchoredPanel(
  open: boolean,
  anchorRef: React.RefObject<HTMLElement | null>,
  placement: Placement,
  align: Align,
  width: number
): React.CSSProperties | null {
  const [style, setStyle] = React.useState<React.CSSProperties | null>(null);

  React.useLayoutEffect(() => {
    if (!open) {
      setStyle(null);
      return;
    }
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const panelWidth = Math.min(width, viewportWidth - 24);
      let left = align === "left" ? rect.left : rect.right - panelWidth;
      left = Math.max(12, Math.min(left, viewportWidth - panelWidth - 12));
      // Open towards the side with more room when the preferred side is too tight.
      const roomAbove = rect.top - 12;
      const roomBelow = viewportHeight - rect.bottom - 12;
      const goUp = placement === "up" ? roomAbove >= 260 || roomAbove >= roomBelow : roomBelow < 260 && roomAbove > roomBelow;
      setStyle(
        goUp
          ? { position: "fixed", left, width: panelWidth, bottom: viewportHeight - rect.top + 8, maxHeight: roomAbove - 8 }
          : { position: "fixed", left, width: panelWidth, top: rect.bottom + 8, maxHeight: roomBelow - 8 }
      );
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, anchorRef, placement, align, width]);

  return style;
}

/** Closes on a click outside the button and the panel, and on Escape. */
function useDismiss(open: boolean, refs: Array<React.RefObject<HTMLElement | null>>, onClose: () => void) {
  React.useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (refs.some((ref) => ref.current?.contains(target))) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, refs, onClose]);
}

function useIsNarrow(): boolean {
  const [narrow, setNarrow] = React.useState(false);
  React.useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return narrow;
}

/** A chip with a short list: «Качество: Быстро», «Длина: 5 сек». */
export function ChipMenu({
  label,
  items,
  value,
  onSelect,
  accent = false,
  placement = "up",
  align = "left",
  title
}: {
  label: string;
  items: ChipMenuItem[];
  value: string | null;
  onSelect: (id: string) => void;
  accent?: boolean;
  placement?: Placement;
  align?: Align;
  title?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const buttonRef = React.useRef<HTMLButtonElement | null>(null);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const close = React.useCallback(() => setOpen(false), []);
  const refs = React.useMemo(() => [buttonRef, panelRef], []);
  useDismiss(open, refs, close);
  const style = useAnchoredPanel(open, buttonRef, placement, align, 300);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "inline-flex h-9 items-center gap-1 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/[0.08]",
          open ? "bg-white/[0.1]" : "bg-white/[0.04]",
          accent ? "text-white" : "text-white/75 hover:text-white"
        )}
      >
        <span className="max-w-[220px] truncate">{label}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 text-white/45 transition-transform", open ? "rotate-180" : "")} />
      </button>
      {open && style
        ? createPortal(
            <div
              ref={panelRef}
              data-composer-portal=""
              role="menu"
              style={style}
              className="z-[80] overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#1d1f29] p-1.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]"
            >
              {title ? <div className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium text-white/50">{title}</div> : null}
              {items.map((item) => {
                const selected = item.id === value;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      onSelect(item.id);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06]",
                      selected ? "bg-white/[0.06]" : ""
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[13.5px] font-medium text-white">{item.label}</span>
                        {item.meta ? <span className="shrink-0 text-[12px] text-white/50">{item.meta}</span> : null}
                      </span>
                      {item.description ? (
                        <span className="mt-0.5 block text-[12px] leading-4 text-white/55">{item.description}</span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center">
                      {selected ? <Check className="h-4 w-4 text-white" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>,
            document.body
          )
        : null}
    </>
  );
}

/** Format buttons right in the composer: «Обложка 1:1», «Пост 4:5», «YouTube 16:9». */
export function FormatChips({
  label,
  options,
  value,
  onSelect
}: {
  label: string;
  options: Array<{ id: string; label: string; aspect: { width: number; height: number } | null }>;
  value: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 sm:flex-wrap">
      {options.map((option) => {
        const selected = option.id === value;
        const aspect = option.aspect;
        const scale = aspect ? 14 / Math.max(aspect.width, aspect.height) : 0;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(option.id)}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border px-3 text-[13px] transition-colors",
              selected
                ? "border-white/30 bg-white/[0.1] font-semibold text-white"
                : "border-white/[0.08] bg-white/[0.02] text-white/70 hover:border-white/[0.16] hover:text-white"
            )}
          >
            {aspect ? (
              <span
                aria-hidden="true"
                className="rounded-[3px] border-[1.6px] border-current"
                style={{ width: Math.round(aspect.width * scale), height: Math.round(aspect.height * scale) }}
              />
            ) : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export interface ModelPickerOption {
  id: string;
  label: string;
  description: string | null;
  price: string | null;
}

const MODEL_FAMILIES = [
  "Nano Banana",
  "GPT Image",
  "Seedream",
  "Seedance",
  "FLUX",
  "Ideogram",
  "Krea",
  "MiniMax",
  "Claude",
  "GPT",
  "Gemini",
  "Grok",
  "DeepSeek",
  "Kimi",
  "Qwen",
  "GLM",
  "Mistral",
  "Kling",
  "PixVerse",
  "Mureka",
  "ElevenLabs",
  "Lyria"
];

export function getModelFamily(label: string): string {
  const lower = label.trim().toLowerCase();
  return MODEL_FAMILIES.find((family) => lower.startsWith(family.toLowerCase())) ?? label.trim().split(/\s+/u)[0] ?? label;
}

/**
 * Model picker in the spirit of 21st.dev «Model Picker»: families on the left, search on top,
 * one line on what each model is good at and its price. A bottom sheet on phones.
 */
export function ModelPicker({
  title,
  priceNote,
  options,
  value,
  onSelect,
  placement = "up"
}: {
  title: string;
  priceNote: string;
  options: ModelPickerOption[];
  value: string | null;
  onSelect: (id: string) => void;
  placement?: Placement;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [family, setFamily] = React.useState<string | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement | null>(null);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const searchRef = React.useRef<HTMLInputElement | null>(null);
  const narrow = useIsNarrow();
  const close = React.useCallback(() => setOpen(false), []);
  const refs = React.useMemo(() => [buttonRef, panelRef], []);
  useDismiss(open, refs, close);
  const style = useAnchoredPanel(open && !narrow, buttonRef, placement, "left", 440);

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setFamily(null);
      return;
    }
    if (!narrow) window.setTimeout(() => searchRef.current?.focus(), 0);
  }, [open, narrow]);

  const selected = options.find((option) => option.id === value) ?? null;
  const families = Array.from(new Set(options.map((option) => getModelFamily(option.label))));
  const normalized = query.trim().toLowerCase();
  const filtered = options.filter((option) => {
    if (family && getModelFamily(option.label) !== family) return false;
    if (!normalized) return true;
    return option.label.toLowerCase().includes(normalized) || (option.description ?? "").toLowerCase().includes(normalized);
  });
  const groups: Array<{ family: string; items: ModelPickerOption[] }> = [];
  for (const option of filtered) {
    const name = getModelFamily(option.label);
    const group = groups.find((item) => item.family === name);
    if (group) group.items.push(option);
    else groups.push({ family: name, items: [option] });
  }

  const familyTabs = (
    <div className="flex shrink-0 gap-1.5 overflow-x-auto px-3 py-2.5">
      {[null, ...families].map((name) => (
        <button
          key={name ?? "all"}
          type="button"
          onClick={() => setFamily(name)}
          aria-pressed={family === name}
          className={cn(
            "inline-flex h-8 shrink-0 items-center rounded-full px-3 text-[12.5px] transition-colors",
            family === name ? "bg-white text-[#111218] font-semibold" : "bg-white/[0.05] text-white/75 hover:bg-white/[0.09] hover:text-white"
          )}
        >
          {name ?? "Все"}
        </button>
      ))}
    </div>
  );

  const list = (
    <div role="listbox" aria-label={title} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
      {groups.length === 0 ? <p className="px-3 py-6 text-center text-[13px] text-white/50">Ничего не нашли</p> : null}
      {groups.map((group) => (
        <div key={group.family}>
          {family ? null : <div className="px-2.5 pb-1 pt-3 text-[11.5px] font-medium text-white/40">{group.family}</div>}
          {group.items.map((option) => {
            const isSelected = option.id === value;
            return (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onSelect(option.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-white/[0.06]",
                  isSelected ? "bg-white/[0.08]" : ""
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[14px] font-semibold text-white">
                    <span className="truncate">{option.label}</span>
                    {isSelected ? <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={3} /> : null}
                  </span>
                  {option.description ? (
                    <span className="mt-0.5 block text-[12.5px] leading-[18px] text-white/55">{option.description}</span>
                  ) : null}
                </span>
                {option.price ? (
                  <span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-[12px] tabular-nums text-white/80">
                    {option.price}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  const search = (
    <label className="flex h-12 shrink-0 items-center gap-2.5 border-b border-white/[0.08] px-4 text-white/50">
      <Search className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">Найти модель</span>
      <input
        ref={searchRef}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Найти модель"
        className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/40 sm:text-[14px]"
      />
    </label>
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "inline-flex h-9 max-w-full items-center gap-1.5 rounded-xl px-2.5 text-[13.5px] font-semibold text-white transition-colors hover:bg-white/[0.08]",
          open ? "bg-white/[0.1]" : ""
        )}
      >
        <span className="truncate">{selected?.label ?? title}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-white/50 transition-transform", open ? "rotate-180" : "")} />
      </button>

      {open && narrow
        ? createPortal(
            <div data-composer-portal="" className="fixed inset-0 z-[80] flex flex-col justify-end bg-black/60" onClick={close}>
              <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                onClick={(event) => event.stopPropagation()}
                className="flex max-h-[82vh] flex-col overflow-hidden rounded-t-[24px] border-t border-white/[0.12] bg-[#171a24] pb-[env(safe-area-inset-bottom)]"
              >
                <div aria-hidden="true" className="mx-auto mb-1 mt-2.5 h-1 w-10 rounded-full bg-white/25" />
                <div className="flex items-center gap-2 px-4 pb-2 pt-1">
                  <div className="min-w-0 flex-1">
                    <div className="text-[17px] font-bold text-white">{title}</div>
                    <div className="text-[12.5px] text-white/55">{priceNote}</div>
                  </div>
                  <button
                    type="button"
                    onClick={close}
                    aria-label="Закрыть"
                    className="grid h-10 w-10 place-items-center rounded-xl bg-white/[0.06] text-white/80"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {search}
                {familyTabs}
                {list}
              </div>
            </div>,
            document.body
          )
        : null}

      {open && !narrow && style
        ? createPortal(
            <div
              ref={panelRef}
              data-composer-portal=""
              role="dialog"
              aria-label={title}
              style={{ ...style, height: Math.min(460, Number(style.maxHeight ?? 460)) }}
              className="z-[80] flex flex-col overflow-hidden rounded-[20px] border border-white/[0.12] bg-[#171a24] shadow-[0_40px_90px_-20px_rgba(0,0,0,0.95)]"
            >
              {search}
              {familyTabs}
              {list}
              <div className="shrink-0 border-t border-white/[0.08] px-4 py-2 text-[12px] text-white/50">{priceNote}</div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
