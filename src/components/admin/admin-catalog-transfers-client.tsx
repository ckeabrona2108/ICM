"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { ChevronRight, Download } from "lucide-react";

import { TransferView, transferDay, transferName } from "@/components/admin/catalog-transfers/transfer-view";
import { card, plural, primary } from "@/components/admin/report-import/shared";
import type { AdminTransferRequest } from "@/lib/catalog-transfer";
import { TRANSFER_MAX_ARTIST_LINKS } from "@/lib/catalog-transfer-shared";
import { TRANSFER_STEPS, transferProgress, type TransferTurn } from "@/lib/catalog-transfer-steps";
import { cn } from "@/lib/utils";

const GROUPS: Array<{ turn: TransferTurn; title: string }> = [
  { turn: "admin", title: "Нужно сделать" },
  { turn: "zvonko", title: "Ждём Звонко" },
  { turn: "artist", title: "Ждём артиста" },
  { turn: "closed", title: "Закрытые" }
];

export function AdminCatalogTransfersClient({ initialRequests }: { initialRequests: AdminTransferRequest[] }) {
  const [requests, setRequests] = React.useState(initialRequests);
  const [picking, setPicking] = React.useState(false);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [closedOpen, setClosedOpen] = React.useState(false);
  const top = React.useRef<HTMLDivElement>(null);
  const openId = useSearchParams().get("request");
  const opened = requests.find((item) => item.id === openId);

  const reload = async () => {
    const response = await fetch("/api/admin/catalog-transfers", { cache: "no-store" });
    const payload = (await response.json().catch(() => null)) as { requests?: AdminTransferRequest[] } | null;
    if (payload?.requests) setRequests(payload.requests);
  };
  const go = (id: string | null) => {
    window.history.pushState(null, "", id ? `?request=${encodeURIComponent(id)}` : window.location.pathname);
    top.current?.scrollIntoView({ block: "start" });
  };

  if (opened) {
    return (
      <div ref={top} className="max-w-[1000px] scroll-mt-4">
        <TransferView key={opened.id} request={opened} onBack={() => go(null)} onChanged={reload} />
      </div>
    );
  }

  const rows = requests.map((request) => ({ request, progress: transferProgress(request) }));
  const chosen = requests.filter((item) => picked.has(item.id));
  const links = chosen.reduce((sum, item) => sum + (item.artistLinks?.length ?? 0), 0);

  return (
    <div ref={top} className="max-w-[1000px] scroll-mt-4 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold text-white">Переносы каталога</h1>
          <p className="mt-1 text-[14px] text-white/60">Артисты переводят к нам релизы от других дистрибьюторов. Откройте заявку, внутри всё по шагам.</p>
        </div>
        {requests.length > 1 ? (
          <button
            type="button"
            onClick={() => {
              setPicking((value) => !value);
              setPicked(new Set());
            }}
            className="min-h-10 text-[14px] text-white/60 hover:text-white"
          >
            {picking ? "Отменить выбор" : "Скачать несколько одним файлом"}
          </button>
        ) : null}
      </div>

      {picking ? (
        <div className={cn(card, "flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-[14px]")}>
          <p className={links > TRANSFER_MAX_ARTIST_LINKS ? "max-w-[60ch] text-amber-200" : "text-white/70"}>
            {links > TRANSFER_MAX_ARTIST_LINKS
              ? `В таблице место для карточек только ${TRANSFER_MAX_ARTIST_LINKS} артистов, а выбрано ${links}. Скачайте заявки по отдельности, иначе часть ссылок пропадёт.`
              : chosen.length > 0 ? `Выбрано: ${chosen.length}` : "Отметьте заявки, их релизы попадут в одну таблицу."}
          </p>
          {chosen.length > 0 ? (
            <a href={`/api/admin/catalog-transfers/sheet?ids=${encodeURIComponent(chosen.map((item) => `${item.userId}:${item.id}`).join(","))}`} className={primary}>
              <Download className="h-4 w-4" /> Скачать таблицу
            </a>
          ) : null}
        </div>
      ) : null}

      {requests.length === 0 ? <p className={cn(card, "p-6 text-[14px] text-white/60")}>Заявок пока нет.</p> : null}
      {GROUPS.map((group) => {
        const items = rows.filter((row) => row.progress.turn === group.turn);
        if (items.length === 0) return null;
        const folded = group.turn === "closed" && !closedOpen;
        return (
          <section key={group.turn}>
            {group.turn === "closed" ? (
              <button type="button" aria-expanded={closedOpen} onClick={() => setClosedOpen((value) => !value)} className="flex min-h-10 items-center gap-2 text-[15px] text-white/60 hover:text-white">
                {group.title} <span className="tabular-nums text-white/40">{items.length}</span>
                <ChevronRight className={cn("h-4 w-4 transition-transform duration-150", closedOpen && "rotate-90")} />
              </button>
            ) : (
              <h2 className="text-[15px] font-medium text-white">
                {group.title} <span className="ml-1 tabular-nums text-white/40">{items.length}</span>
              </h2>
            )}
            {folded ? null : (
              <ul className={cn(card, "mt-2.5 divide-y divide-white/[0.06] overflow-hidden")}>
                {items.map(({ request, progress }) => {
                  const index = TRANSFER_STEPS.indexOf(progress.step);
                  return (
                    <li key={request.id} className="flex items-center hover:bg-white/[0.025]">
                      {picking ? (
                        <input
                          type="checkbox"
                          checked={picked.has(request.id)}
                          onChange={(event) => {
                            const next = new Set(picked);
                            if (event.target.checked) next.add(request.id);
                            else next.delete(request.id);
                            setPicked(next);
                          }}
                          aria-label={`Выбрать: ${transferName(request)}`}
                          className="ml-5 h-4 w-4 shrink-0 accent-[#7b61ff]"
                        />
                      ) : null}
                      <button type="button" onClick={() => go(request.id)} className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-5 py-4 text-left sm:grid-cols-[minmax(0,1fr)_260px_auto]">
                        <span className="min-w-0">
                          <span className="block truncate text-[15.5px] font-medium text-white">{transferName(request)}</span>
                          <span className="block truncate text-[13.5px] text-white/55">
                            {plural(request.releases.length, "релиз", "релиза", "релизов")} из {request.previousDistributor}, {transferDay(request.createdAt)}
                          </span>
                        </span>
                        <span className="col-start-1 row-start-2 min-w-0 sm:col-start-2 sm:row-start-1">
                          <span className={cn("block text-[14px]", group.turn === "admin" ? (progress.doubts > 0 && progress.step === "check" ? "text-amber-200" : "text-white") : "text-white/65")}>{progress.action}</span>
                          {group.turn === "admin" || group.turn === "zvonko" ? (
                            <span className="mt-1.5 flex items-center gap-1" role="img" aria-label={`Шаг ${index + 1} из ${TRANSFER_STEPS.length}`}>
                              {TRANSFER_STEPS.map((step, position) => (
                                <span key={step} className={cn("h-1 w-7 rounded-full", position < index ? "bg-[#7b61ff]" : position === index ? "bg-white" : "bg-white/[0.14]")} />
                              ))}
                            </span>
                          ) : null}
                        </span>
                        <ChevronRight aria-hidden className="col-start-2 row-span-2 row-start-1 h-5 w-5 text-white/35 sm:col-start-3 sm:row-span-1" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
