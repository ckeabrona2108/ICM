import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/layout/page-header";
import { LuckyWheelClient } from "@/components/lucky-wheel/lucky-wheel-client";
import { authOptions } from "@/lib/auth";
import { getLuckyWheelOverview } from "@/lib/lucky-wheel";
import { luckyWheelEnded } from "@/lib/lucky-wheel-shared";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function LuckyWheelPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=%2Fdashboard%2Flucky-wheel");

  const overview = await getLuckyWheelOverview(prisma, session.user.id).catch((error) => {
    console.error("[lucky-wheel] overview failed", error);
    return null;
  });

  const ended = overview ? luckyWheelEnded(overview) : false;

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        title={ended ? "Подарки с рулетки" : "Новогодняя рулетка"}
        description={
          ended
            ? "Акция закончилась, всё выигранное осталось здесь."
            : "Один бесплатный спин каждый день. Заходи без пропусков — за дни подряд гарантированные подарки."
        }
      />
      {overview ? (
        <LuckyWheelClient initial={overview} />
      ) : (
        <p className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-5 text-[14px] text-amber-100">
          Рулетка временно недоступна. Обновите страницу чуть позже.
        </p>
      )}
    </div>
  );
}
