import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { AdminPartnerPlanPauses } from "@/components/admin/admin-partner-plan-pauses";
import { AdminPartnersClient } from "@/components/admin/admin-partners-client";
import { authOptions } from "@/lib/auth";

export default async function AdminPartnersPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  return (
    <div className="pb-10">
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Партнёры</h1>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Партнёрский кабинет: лейбл грузит релизы своих артистов бесплатно, со своим названием, логотипом и цветом и
        страницей на поддомене icecreammusic.net.
      </p>
      <div className="mt-6">
        <AdminPartnersClient />
      </div>
      <div className="mt-5">
        <AdminPartnerPlanPauses />
      </div>
    </div>
  );
}
