"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Image from "next/image";
import { Check, ChevronDown, Disc3, Headphones, Sparkles, Wallet, X } from "lucide-react";

import { ctaClass } from "@/components/ui/cta";
import type { IcmTariffTier } from "@/lib/icm-tariffs";
import { RELEASE_BASE_PRICE_RUB } from "@/lib/release-pricing";

const EASE = [0.23, 1, 0.32, 1] as const;

type Group = { key: string; title: string; icon: React.ComponentType<{ className?: string }>; items: string[] };

const GROUPS: { key: string; title: string; icon: Group["icon"]; test: RegExp }[] = [
  { key: "income", title: "Доход", icon: Wallet, test: /доход/i },
  { key: "ai", title: "AI-студия", icon: Sparkles, test: /\bAI\b|обложк|генер|арты/i },
  { key: "support", title: "Поддержка", icon: Headphones, test: /поддержк/i },
  { key: "release", title: "Выпуск музыки", icon: Disc3, test: /./ }
];

/** Splits a tier's own feature lines into blocks; nothing is added that the tier does not say. */
function groupFeatures(tier: IcmTariffTier): Group[] {
  const groups = new Map<string, Group>();
  for (const feature of tier.features) {
    const g = GROUPS.find((group) => group.test.test(feature))!;
    const entry: Group = groups.get(g.key) ?? { key: g.key, title: g.title, icon: g.icon, items: [] };
    entry.items.push(feature);
    groups.set(g.key, entry);
  }
  if (tier.aiGiftDescription) {
    const ai: Group = groups.get("ai") ?? { key: "ai", title: "AI-студия", icon: Sparkles, items: [] };
    ai.items.unshift(tier.aiGiftDescription.split(":")[0].replace(/\s*\(≈[^)]*\)/u, ""));
    groups.set("ai", ai);
  }
  const order = ["release", "income", "ai", "support"];
  return order.map((key) => groups.get(key)).filter((g): g is Group => Boolean(g));
}

/** What the release wizard lets every artist set per platform, on any tariff. */
const PLATFORM_TOOLS = [
  { logo: "/landing/platforms/yandex-music.png", name: "Яндекс Музыка", text: "Pre-save до выхода релиза" },
  { logo: "/landing/platforms/vk-music.webp", name: "VK Музыка и ОК", text: "Pre-save, своя дата и час старта" },
  { logo: null, name: "Для каждого трека", text: "Видео к треку, рингтон, Focus track и Instant Gratification" }
];

function PlatformTools() {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="overflow-hidden rounded-[24px] border border-white/[0.06] bg-[linear-gradient(135deg,rgba(123,97,255,0.10),rgba(255,255,255,0.02)_55%)] sm:col-span-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-4 rounded-[24px] px-5 py-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a78bfa]/50 sm:px-6 sm:py-5"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[18px] font-semibold tracking-[-0.02em]">Инструменты площадок</span>
          <span className="mt-0.5 block text-[13.5px] text-white/50">Pre-save, видео и Focus track — на всех тарифах</span>
        </span>
        <span className="flex shrink-0 -space-x-2">
          {PLATFORM_TOOLS.filter((t) => t.logo).map((t) => (
            <span key={t.name} className="relative size-8 overflow-hidden rounded-full border-2 border-[#111219] bg-white">
              <Image src={t.logo!} alt="" fill sizes="32px" className="object-cover" />
            </span>
          ))}
        </span>
        <ChevronDown className={`size-5 shrink-0 text-white/50 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${open ? "rotate-180" : ""}`} />
      </button>
      <div className={`grid transition-[grid-template-rows,opacity] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)] ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className="min-h-0">
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-3 sm:px-6 sm:pb-6">
            {PLATFORM_TOOLS.map((t) => (
              <div key={t.name}>
                <p className="text-[15px] font-semibold">{t.name}</p>
                <p className="mt-1 text-[14px] leading-snug text-white/55">{t.text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function TariffDetailsDialog({
  tiers,
  activeId,
  onChangeActive,
  onClose,
  onChoose
}: {
  tiers: IcmTariffTier[];
  activeId: string | null;
  onChangeActive: (id: string) => void;
  onClose: () => void;
  onChoose: (tier: IcmTariffTier) => void;
}) {
  const reduce = useReducedMotion();
  const [mounted, setMounted] = React.useState(false);
  const open = activeId !== null;
  const tier = tiers.find((t) => t.id === activeId) ?? null;

  React.useEffect(() => setMounted(true), []);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && tier ? (
        <motion.div
          key="tariff-dialog"
          className="fixed inset-0 z-[400] flex items-end justify-center p-0 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
          transition={{ duration: 0.2 }}
        >
          <button type="button" aria-label="Закрыть" onClick={onClose} className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-sm" />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tariff-dialog-title"
            className="relative flex max-h-[92dvh] w-full max-w-[880px] flex-col overflow-hidden rounded-t-[28px] border border-white/[0.08] bg-[#111219] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] sm:rounded-[24px]"
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 8, transition: { duration: 0.16, ease: EASE } }}
            transition={{ duration: 0.26, ease: EASE }}
          >
            <div className="flex flex-col gap-4 border-b border-white/[0.06] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7">
              <div className="min-w-0">
                <h2 id="tariff-dialog-title" className="text-[26px] font-bold tracking-[-0.03em] sm:text-[32px]">
                  Все возможности
                </h2>
                <p className="mt-1 text-[14.5px] text-white/55">
                  <span className="font-semibold text-white">{tier.price}</span> {tier.period}
                  {tier.secondaryPrice ? <span> · {tier.secondaryPrice.replace(/^или\s+/u, "≈ ").replace("/мес", " в месяц")}</span> : null}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div role="tablist" aria-label="Тариф" className="relative grid flex-1 grid-cols-3 rounded-full border border-white/[0.08] bg-white/[0.03] p-1 sm:flex-none">
                  {tiers.map((t) => {
                    const active = t.id === tier.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onChangeActive(t.id)}
                        className={`relative rounded-full px-3 py-2 text-[12.5px] font-semibold transition-colors duration-150 sm:px-4 sm:text-[13.5px] ${active ? "text-[#0a0b12]" : "text-white/60 hover:text-white"}`}
                      >
                        {active ? (
                          <motion.span
                            layoutId="tariff-tab-pill"
                            className="absolute inset-0 rounded-full bg-white"
                            transition={reduce ? { duration: 0 } : { type: "spring", duration: 0.35, bounce: 0.15 }}
                          />
                        ) : null}
                        <span className="relative">{t.title}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Закрыть"
                  className="grid size-10 shrink-0 place-items-center rounded-full border border-white/[0.12] text-white/70 transition-[transform,color,border-color] duration-150 active:scale-[0.94] [@media(hover:hover)]:hover:border-white/30 [@media(hover:hover)]:hover:text-white"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-5 sm:p-7">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={tier.id}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, filter: "blur(4px)", y: 6 }}
                  animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, filter: "blur(4px)", y: -4 }}
                  transition={{ duration: 0.18, ease: EASE }}
                  className="grid gap-3 sm:grid-cols-3"
                >
                  {(() => {
                    const groups = groupFeatures(tier);
                    return groups.map((group) => {
                      const Icon = group.icon;
                      if (group.key === "support") {
                        // One line only: a thin strip instead of a half-empty card.
                        return (
                          <div key={group.key} className="flex items-center gap-3 rounded-[24px] border border-[#7b61ff]/20 bg-[linear-gradient(90deg,rgba(123,97,255,0.12),rgba(123,97,255,0.03)_60%)] px-5 py-4 sm:col-span-3 sm:px-6">
                            <Icon className="size-5 shrink-0 text-[#c4b5fd]" />
                            <p className="text-[15px] font-semibold">{group.items.join(", ")}</p>
                            <span className="ml-auto hidden rounded-full bg-[#7b61ff]/15 px-3 py-1 text-[13px] font-medium text-[#d6cbff] sm:inline">
                              ответим раньше остальных
                            </span>
                          </div>
                        );
                      }
                      if (group.key === "income") {
                        const share = group.items[0]?.match(/\d+%/)?.[0];
                        return (
                          <div key={group.key} className="flex flex-col justify-between rounded-[24px] border border-white/[0.06] bg-white/[0.025] p-5 sm:p-6">
                            <div className="flex items-center gap-2.5 text-white/60">
                              <Icon className="size-5 text-[#c4b5fd]" />
                              <span className="text-[15px] font-medium">{group.title}</span>
                            </div>
                            <div className="mt-3 sm:mt-6">
                              <p className="text-[44px] sm:text-[56px] font-bold leading-none tracking-[-0.05em] tabular-nums">{share ?? ""}</p>
                              <p className="mt-2 text-[14px] text-white/55">дохода остаётся артисту</p>
                            </div>
                          </div>
                        );
                      }
                      const lead = group.key === "release";
                      const span = lead ? "sm:col-span-2" : "sm:col-span-3";
                      return (
                        <div
                          key={group.key}
                          className={`relative overflow-hidden rounded-[24px] border p-5 sm:p-6 ${span} ${
                            lead
                              ? "border-[#7b61ff]/30 bg-[radial-gradient(120%_100%_at_100%_0%,rgba(123,97,255,0.22),transparent_60%),#151425]"
                              : "border-white/[0.06] bg-white/[0.025]"
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <Icon className="size-5 text-[#c4b5fd]" />
                            <h3 className="text-[18px] font-semibold tracking-[-0.02em]">{group.title}</h3>
                          </div>
                          <ul className={`mt-4 grid gap-2.5 ${group.key === "ai" ? "sm:grid-cols-2" : ""}`}>
                            {group.items.map((item) => (
                              <li key={item} className="flex items-start gap-2.5 text-[14.5px] leading-snug text-white/75">
                                <Check className="mt-0.5 size-4 shrink-0 text-[#a78bfa]" strokeWidth={2.4} />
                                {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    });
                  })()}
                  <PlatformTools />
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="flex flex-col-reverse gap-3 border-t border-white/[0.06] p-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <p className="text-[13px] text-white/45">Без подписки — {RELEASE_BASE_PRICE_RUB} ₽ за релиз. Первый сингл — бесплатно.</p>
              <button
                type="button"
                onClick={() => onChoose(tier)}
                className={ctaClass("primary", "md")}
              >
                Выбрать {tier.title}
              </button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
