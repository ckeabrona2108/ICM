import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { AdminPartnerApplications } from "@/components/admin/admin-partner-applications";
import { authOptions } from "@/lib/auth";
import { listPartnerApplications } from "@/lib/partner-guest-applications";

export const dynamic = "force-dynamic";

export default async function AdminPartnerApplicationsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");
  const applications = await listPartnerApplications().catch((error) => {
    console.error("[partner-applications] list failed", error);
    return null;
  });

  return (
    <div className="pb-10">
      <Link href="/admin/partners" className="text-sm text-white/60 hover:text-white">← Партнёры</Link>
      <h1 className="mt-2 text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Заявки на партнёрство без регистрации</h1>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Заявки с icecreammusic.net/partners от людей без аккаунта. Напишите человеку по контакту из заявки и отметьте, что решили.
        После одобрения он создаёт аккаунт, а партнёрский кабинет включается как обычно в разделе «Партнёры».
        Заявки из аккаунта приходят в «Поддержку».
      </p>
      <div className="mt-6">
        {applications ? (
          <AdminPartnerApplications initial={applications} />
        ) : (
          <p role="alert" className="rounded-xl border border-red-300/25 p-4 text-sm text-red-200">Не удалось загрузить заявки. Обновите страницу.</p>
        )}
      </div>
    </div>
  );
}
