"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileSpreadsheet, X } from "lucide-react";

import { formatRubCurrency } from "@/lib/currency-format";
import { pluralReports } from "@/lib/report-confirm-reminder";

const DISMISS_KEY = "icm:reports-to-confirm-dismissed";

/**
 * Reminder on every cabinet page (full card on the overview, one line elsewhere) while reports wait for the artist's confirmation: their money
 * reaches the balance only after it. Hidden on the finance page, where the reports are; closing
 * it hides it until the browser tab is closed, and a new report brings it back.
 */
export function ReportsToConfirmBanner({
  count,
  amount,
  quarterLabels
}: {
  count: number;
  amount: number;
  quarterLabels: string[];
}) {
  const pathname = usePathname();
  const signature = `${count}:${amount}`;
  const [dismissed, setDismissed] = React.useState(true);

  React.useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(DISMISS_KEY) === signature);
    } catch {
      setDismissed(false);
    }
  }, [signature]);

  if (count === 0 || dismissed || pathname?.startsWith("/dashboard/finance")) return null;

  const periods = quarterLabels.length > 0 && quarterLabels.length <= 3 ? quarterLabels.join(", ") : null;
  const title = count === 1 ? "Отчёт ждёт подтверждения" : `${count} ${pluralReports(count)} ждут подтверждения`;
  const dismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, signature);
    } catch {
      // Nothing to remember without storage: the banner is back on the next page.
    }
  };
  const closeButton = (
    <button
      type="button"
      aria-label="Скрыть"
      onClick={dismiss}
      className="grid size-8 shrink-0 place-items-center rounded-full text-white/40 transition-colors hover:bg-white/[0.06] hover:text-white"
    >
      <X className="h-4 w-4" />
    </button>
  );

  // Full card only on the overview; every other page gets one quiet line so the page itself stays first.
  if (pathname !== "/dashboard") {
    return (
      <div className="mb-5 mt-1 flex min-h-11 items-center gap-3 rounded-full border border-white/10 bg-white/[0.03] py-1.5 pl-4 pr-1.5 text-[13px]">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-amber-300" />
        <p className="min-w-0 flex-1 truncate text-white/75">
          {title} · <span className="tabular-nums text-white">{formatRubCurrency(amount)}</span>
        </p>
        <Link href="/dashboard/finance" className="shrink-0 rounded-full px-3 py-1.5 font-semibold text-[#c4b5fd] transition-colors hover:bg-white/[0.06] hover:text-white">
          Подтвердить
        </Link>
        {closeButton}
      </div>
    );
  }

  return (
    <div className="mb-5 mt-1 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[24px] border border-white/10 bg-white/[0.03] p-4 sm:flex-nowrap sm:p-5">
      <span className="hidden size-11 shrink-0 place-items-center rounded-full bg-white/[0.06] text-white/70 sm:grid">
        <FileSpreadsheet className="h-5 w-5" />
      </span>
      <div className="min-w-[12rem] flex-1">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-amber-300" />
          {title} · <span className="tabular-nums">{formatRubCurrency(amount)}</span>
        </p>
        <p className="mt-1 hidden text-[13px] leading-5 text-white/55 sm:block">
          {periods ? `${periods}. ` : ""}{count === 1 ? "Подтвердите отчёт" : "Подтвердите отчёты"} — деньги попадут на баланс, и можно будет заказать выплату.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Link
          href="/dashboard/finance"
          className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-[#7b61ff] px-5 sm:h-11 text-[14px] font-semibold text-white transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#8b72ff] active:scale-[0.97]"
        >
          Подтвердить
        </Link>
        {closeButton}
      </div>
    </div>
  );
}
