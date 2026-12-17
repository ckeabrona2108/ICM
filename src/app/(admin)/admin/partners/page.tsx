import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { AdminPartnerPlanPauses } from "@/components/admin/admin-partner-plan-pauses";
import { AdminPartnersClient } from "@/components/admin/admin-partners-client";
import { Button } from "@/components/ui/button";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export default async function AdminPartnersPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");
  const pendingShowcases = process.env.PARTNERS_V2_ENABLED === "true"
    ? await prisma.partner_showcases.count({ where: { review_status: "pending" } }).catch(() => 0)
    : 0;

  return (
    <div className="pb-10">
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Партнёры</h1>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Партнёрский кабинет: лейбл грузит релизы своих артистов бесплатно, со своим названием, логотипом и цветом и
        страницей на поддомене icecreammusic.net.
      </p>
      {process.env.PARTNERS_V2_ENABLED === "true" && (
        <Button asChild variant="outline" className="mt-4">
          <Link href="/admin/partners/showcases">
            Проверка партнёрских витрин
            {pendingShowcases > 0 && (
              <span className="ml-2 rounded-full bg-[#7b61ff] px-2 py-0.5 text-[12px] font-semibold text-white">
                {pendingShowcases} ждут
              </span>
            )}
          </Link>
        </Button>
      )}
      <div className="mt-6">
        <AdminPartnersClient />
      </div>
      <div className="mt-5">
        <AdminPartnerPlanPauses />
      </div>
    </div>
  );
}
