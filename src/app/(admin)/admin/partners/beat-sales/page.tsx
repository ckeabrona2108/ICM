import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { AdminBeatSales } from "@/components/admin/admin-beat-sales";
import { authOptions } from "@/lib/auth";
import { listBeatSales } from "@/lib/beat-store";

export const dynamic = "force-dynamic";

export default async function AdminBeatSalesPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");
  const sales = await listBeatSales().catch((error) => {
    console.error("[beat-sales] list failed", error);
    return null;
  });

  return (
    <div className="pb-10">
      <Link href="/admin/partners" className="text-sm text-white/60 hover:text-white">← Партнёры</Link>
      <h1 className="mt-2 text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Продажи битов</h1>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Заказы битов с витрин партнёров. Деньги идут партнёру напрямую; мы храним файлы и выдаём их по его подтверждению.
        Жалобы «Оплатил, но не получил» — сверху. Если партнёр молчит 3 дня, а покупатель прислал чек, нажмите «Выдать файлы».
        Если партнёр обманул, приостановите его витрину в «Проверке партнёрских витрин».
      </p>
      <div className="mt-6">
        {sales ? <AdminBeatSales initial={sales} /> : (
          <p role="alert" className="rounded-xl border border-red-300/25 p-4 text-sm text-red-200">Не удалось загрузить продажи. Обновите страницу.</p>
        )}
      </div>
    </div>
  );
}
