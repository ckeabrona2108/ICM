"use client";

import * as React from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Search, X } from "lucide-react";

import type { GuideCategory } from "@/lib/guide-types";

export type GuideListItem = {
  slug: string;
  title: string;
  description: string;
  readingMinutes: number;
  category: GuideCategory;
  kicker: string;
};

type Group = { id: GuideCategory; title: string; description: string; guides: GuideListItem[] };

const EASE = [0.23, 1, 0.32, 1] as const;

function GuideCard({ guide }: { guide: GuideListItem }) {
  return (
    <Link
      href={`/guides/${guide.slug}`}
      className="group flex flex-col overflow-hidden rounded-[28px] border border-white/[0.07] bg-[linear-gradient(180deg,#14151f,#0d0e16)] transition-[transform,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] [@media(hover:hover)]:hover:-translate-y-1 [@media(hover:hover)]:hover:border-[#7b61ff]/40"
    >
      <div className="flex flex-1 flex-col p-6">
        <p className="text-[13px] text-white/45">
          {guide.readingMinutes} мин чтения{guide.kicker === "Чек-лист" ? " · чек-лист" : ""}
        </p>
        <h3 className="mt-2 text-[20px] font-bold leading-snug tracking-[-0.01em] transition-colors duration-150 group-hover:text-[#c4b5fd]">{guide.title}</h3>
        <p className="mt-2 line-clamp-3 flex-1 text-[14px] leading-relaxed text-white/50">{guide.description}</p>
        <span className="mt-5 inline-flex items-center gap-1 text-[13.5px] font-semibold text-white/60 transition-colors duration-150 group-hover:text-white">
          Читать <ArrowRight className="size-4 transition-transform duration-150 [@media(hover:hover)]:group-hover:translate-x-0.5" />
        </span>
      </div>
    </Link>
  );
}

export function GuidesBrowser({ groups }: { groups: Group[] }) {
  const reduce = useReducedMotion();
  const [filter, setFilter] = React.useState<GuideCategory | "all">("all");
  const [query, setQuery] = React.useState("");
  const q = query.trim().toLowerCase();

  const all = React.useMemo(() => groups.flatMap((g) => g.guides), [groups]);
  const flat = React.useMemo(() => {
    const base = filter === "all" ? all : all.filter((g) => g.category === filter);
    return q ? base.filter((g) => `${g.title} ${g.description}`.toLowerCase().includes(q)) : base;
  }, [all, filter, q]);
  const grouped = filter === "all" && !q;

  const chip = (active: boolean) =>
    `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-[13.5px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.97] ${
      active ? "bg-white text-[#0a0b12]" : "text-white/60 hover:text-white"
    }`;

  return (
    <>
      <div className="sticky top-[84px] z-20 -mx-6 mt-12 bg-[#0a0b12]/80 px-6 py-3 backdrop-blur-xl sm:top-[92px] sm:-mx-8 sm:px-8">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div role="tablist" aria-label="Разделы" className="-mx-1 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button type="button" role="tab" aria-selected={filter === "all"} onClick={() => setFilter("all")} className={chip(filter === "all")}>
              Все <span className={filter === "all" ? "text-black/40" : "text-white/30"}>{all.length}</span>
            </button>
            {groups.map((group) => (
              <button
                key={group.id}
                type="button"
                role="tab"
                aria-selected={filter === group.id}
                onClick={() => setFilter(group.id)}
                className={chip(filter === group.id)}
              >
                {group.title} <span className={filter === group.id ? "text-black/40" : "text-white/30"}>{group.guides.length}</span>
              </button>
            ))}
          </div>
          <label className="relative block w-full lg:w-[300px]">
            <span className="sr-only">Поиск по гайдам</span>
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-white/35" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Найти гайд"
              className="h-11 w-full rounded-full border border-white/[0.1] bg-white/[0.04] pl-11 pr-10 text-[14.5px] text-white placeholder:text-white/35 focus:border-[#7b61ff]/60 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button type="button" aria-label="Очистить" onClick={() => setQuery("")} className="absolute right-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-white/45 hover:text-white">
                <X className="size-4" />
              </button>
            ) : null}
          </label>
        </div>
      </div>

      <motion.div
        key={`${filter}-${q}`}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: EASE }}
      >
        {grouped ? (
          groups.map((group) => (
            <section key={group.id} id={group.id} className="mt-16 scroll-mt-44">
              <h2 className="text-[28px] font-bold tracking-[-0.03em] sm:text-[34px]">{group.title}</h2>
              <p className="mt-2 max-w-2xl text-[15px] text-white/50">{group.description}</p>
              <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {group.guides.map((guide) => (
                  <GuideCard key={guide.slug} guide={guide} />
                ))}
              </div>
            </section>
          ))
        ) : flat.length ? (
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {flat.map((guide) => (
              <GuideCard key={guide.slug} guide={guide} />
            ))}
          </div>
        ) : (
          <div className="mt-16 rounded-[28px] border border-white/[0.07] bg-white/[0.02] px-6 py-14 text-center">
            <p className="text-[18px] font-semibold">Ничего не нашли</p>
            <p className="mt-2 text-[14.5px] text-white/50">Попробуйте другое слово или посмотрите все гайды.</p>
            <button type="button" onClick={() => { setQuery(""); setFilter("all"); }} className="mt-5 text-[14px] font-semibold text-[#c4b5fd] hover:text-white">
              Показать все
            </button>
          </div>
        )}
      </motion.div>
    </>
  );
}
