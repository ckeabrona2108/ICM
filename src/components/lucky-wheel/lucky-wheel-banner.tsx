import Link from "next/link";

import { LuckyWheelOpenButton } from "@/components/lucky-wheel/lucky-wheel-open-button";

import { getLuckyWheelOverview } from "@/lib/lucky-wheel";
import {
  formatWheelDay,
  luckyWheelEnded,
  luckyWheelPending,
  luckyWheelPendingText,
  type LuckyWheelOverview
} from "@/lib/lucky-wheel-shared";
import { prisma } from "@/lib/prisma";

// The New Year wheel on the cabinet overview: today's spin and the progress while the campaign runs,
// then the gifts not used yet, until the last one is used or expires.
export async function LuckyWheelBanner({ userId }: { userId: string }) {
  const overview = await getLuckyWheelOverview(prisma, userId).catch(() => null);
  if (overview && luckyWheelEnded(overview)) return <UnusedGiftsBanner overview={overview} />;
  if (!overview?.active) return null;
  // Progress to the last ladder step (days in a row).
  const total = 12;
  const percent = Math.min(100, Math.round((overview.streak / total) * 100));

  return (
    <LuckyWheelOpenButton
      className="group relative flex w-full flex-col text-left gap-3 overflow-hidden rounded-[24px] border border-white/[0.09] bg-gradient-to-r from-[#1b1430] via-[#151a2e] to-[#10202a] p-5 sm:flex-row sm:items-center"
    >
      <span aria-hidden className="text-[34px] leading-none">🎡</span>
      <span className="block min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-white">Новогодняя рулетка ICM · до {formatWheelDay(overview.endsOn)}</span>
        <span className="mt-0.5 block text-[13px] text-white/55">
          Крути колесо каждый день: бесплатные релизы, месяцы STANDARD, PRO и ENTERPRISE, мультик с твоим треком и AI-токены.
        </span>
        <span className="mt-2.5 flex items-center gap-3">
          <span className="block h-1.5 max-w-[220px] flex-1 overflow-hidden rounded-full bg-white/10">
            <span className="block h-full rounded-full bg-gradient-to-r from-pink-500 to-amber-400" style={{ width: `${percent}%` }} />
          </span>
          <span className="text-[12px] text-white/50">
            серия {overview.streak} дн. подряд
          </span>
        </span>
      </span>
      <span className="inline-flex h-10 shrink-0 items-center justify-center rounded-[16px] bg-white px-4 text-[14px] font-semibold text-[#14121f] transition group-hover:bg-white/90">
        {overview.spunToday ? "Открыть рулетку" : "Крутить 🎁"}
      </span>
    </LuckyWheelOpenButton>
  );
}

function UnusedGiftsBanner({ overview }: { overview: LuckyWheelOverview }) {
  const pending = luckyWheelPending(overview);
  if (pending.length === 0) return null;
  return (
    <Link
      href="/dashboard/lucky-wheel"
      className="group relative flex w-full flex-col gap-3 overflow-hidden rounded-[24px] border border-white/[0.09] bg-gradient-to-r from-[#1b1430] via-[#151a2e] to-[#10202a] p-5 sm:flex-row sm:items-center"
    >
      <span aria-hidden className="text-[34px] leading-none">🎁</span>
      <span className="block min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-white">Ваши подарки с рулетки</span>
        <span className="mt-0.5 block text-[14px] text-white/80">{luckyWheelPendingText(pending)}</span>
        <span className="mt-0.5 block text-[13px] text-white/55">
          Использовать можно до {formatWheelDay(overview.prizesExpireOn)} включительно.
        </span>
      </span>
      <span className="inline-flex h-10 shrink-0 items-center justify-center rounded-[16px] bg-white px-4 text-[14px] font-semibold text-[#14121f] transition group-hover:bg-white/90">
        Открыть подарки
      </span>
    </Link>
  );
}
