"use client";

import * as React from "react";
import { Check, ChevronDown } from "lucide-react";

import { TRANSFER_STEPS, transferStep, type CatalogTransferRequest } from "@/lib/catalog-transfer-shared";
import { cn } from "@/lib/utils";

import { plural } from "./transfer-draft";

const dayFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "Europe/Moscow" });

/** Where the request is now: Проверка → Отправлено → Переносится → Готово, with the dates already passed. */
export function TransferProgress({ request }: { request: CatalogTransferRequest }) {
  const current = transferStep(request.status);
  if (current === null) return null;
  const done = request.status === "done";
  const fixing = request.status === "changes";
  return (
    <ol className="mt-5 grid grid-cols-4 gap-1.5 sm:gap-2.5">
      {TRANSFER_STEPS.map((step, index) => {
        const passed = done || index < current;
        const active = !done && index === current;
        const at = index === 0 ? request.createdAt : index <= current ? [...request.history].reverse().find((event) => event.status === step.status)?.at : undefined;
        return (
          <li key={step.status} aria-current={active ? "step" : undefined} className="min-w-0">
            <span className={cn("block h-1.5 rounded-full", passed ? "bg-[#7b61ff]" : active ? (fixing ? "bg-amber-400" : "bg-[#b9a8ff]") : "bg-white/[0.09]")} />
            <span className={cn("mt-2.5 flex items-center gap-1.5 text-[12px] font-medium leading-tight sm:text-[14px]", active ? "text-white" : passed ? "text-white/75" : "text-white/35")}>
              {passed ? <Check aria-hidden className="hidden h-3.5 w-3.5 shrink-0 text-[#a99bff] sm:block" strokeWidth={2.5} /> : null}
              {step.label}
            </span>
            {at ? <span className="mt-0.5 block text-[12px] text-white/45">{dayFormat.format(new Date(at)).replace(".", "")}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

const QUESTIONS = [
  { q: "Пропадут ли прослушивания и плейлисты?", a: "Релиз переносится с теми же UPC и ISRC, поэтому площадки узнают его как прежний: прослушивания, плейлисты и история остаются за ним. Главное, чтобы коды в заявке совпадали с кодами у прежнего дистрибьютора. Статистика из кабинета прежнего дистрибьютора к нам не переносится." },
  { q: "Где взять UPC и ISRC?", a: "В кабинете прежнего дистрибьютора, на странице релиза: UPC один на весь релиз, ISRC у каждого трека свой. Если их там не видно, запросите список кодов в его поддержке." },
  { q: "Когда снимать релизы у прежнего дистрибьютора?", a: "Только после того, как заявка получит статус «Готово». Если снять раньше, треки на время пропадут с площадок." },
  { q: "Что делать с договором у прежнего дистрибьютора?", a: "Проверьте в нём срок действия и порядок расторжения: часто о нём нужно предупредить заранее. Расторжение и взаиморасчёты определяются вашим соглашением с прежним дистрибьютором, ICECREAMMUSIC не является его стороной." },
  { q: "Можно перенести только часть релизов?", a: "Да. Добавьте в заявку те релизы, которые хотите перенести. Остальные можно отправить позже отдельной заявкой." }
];

export function TransferQuestions() {
  const [open, setOpen] = React.useState<number | null>(null);
  return (
    <div className="mt-4 divide-y divide-white/[0.08] rounded-[24px] border border-white/[0.09] bg-[#13151d] px-5 sm:px-6">
      {QUESTIONS.map((item, index) => {
        const shown = open === index;
        return (
          <div key={item.q}>
            <h3>
              <button
                type="button"
                id={`transfer-q-${index}`}
                aria-expanded={shown}
                aria-controls={`transfer-a-${index}`}
                onClick={() => setOpen(shown ? null : index)}
                className="flex w-full items-center justify-between gap-4 py-[18px] text-left text-[15.5px] font-medium text-white/85 transition-colors duration-150 [@media(hover:hover)]:hover:text-white"
              >
                {item.q}
                <ChevronDown aria-hidden className={cn("h-[18px] w-[18px] shrink-0 text-white/45 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]", shown && "rotate-180")} />
              </button>
            </h3>
            <div
              id={`transfer-a-${index}`}
              role="region"
              aria-labelledby={`transfer-q-${index}`}
              className={cn("grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none", shown ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0")}
            >
              <div className="min-h-0 overflow-hidden">
                <p className="max-w-3xl pb-5 text-[14.5px] leading-[1.6] text-white/60">{item.a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function arrivedText(arrived: number, total: number) {
  return `Уже в кабинете: ${arrived} из ${total} ${plural(total, "релиза", "релизов", "релизов")}`;
}
