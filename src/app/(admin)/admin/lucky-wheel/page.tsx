import { AdminLuckyWheelClient } from "@/components/admin/admin-lucky-wheel-client";
import { requireAdminPage } from "@/lib/admin-page-guard";
import { getLuckyWheelAdminStats } from "@/lib/lucky-wheel";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function AdminLuckyWheelPage() {
  await requireAdminPage();
  const stats = await getLuckyWheelAdminStats(prisma).catch((error) => {
    console.error("[admin/lucky-wheel] stats failed", error);
    return null;
  });

  return (
    <div className="pb-10">
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Новогодняя рулетка</h1>
      <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/50 sm:text-[14px]">
        Один спин в день, лестница подарков за 3/5/7/10/12 дней. Когда бюджет токенов кончится, токенные сектора перестают выпадать
        (подарки лестницы выдаются всё равно). Призы с лимитом перестают выпадать, когда лимит исчерпан.
      </p>
      {stats ? (
        <AdminLuckyWheelClient stats={stats} />
      ) : (
        <p className="mt-6 text-[14px] text-amber-200">Таблицы рулетки ещё не созданы: примените миграцию 20261207120000_lucky_wheel.</p>
      )}
    </div>
  );
}
