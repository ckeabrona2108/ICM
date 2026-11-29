import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { AdminZvonkoCatalogClient } from "@/components/admin/admin-zvonko-catalog-client";
import { authOptions } from "@/lib/auth";

export default async function AdminZvonkoCatalogPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  return (
    <div className="pb-10">
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Каталог Звонко</h1>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Загрузите выгрузку каталога из кабинета Звонко. Покажем, каким трекам можно дописать ISRC, какие наши
        релизы не дошли до Звонко и каких релизов Звонко у нас нет. Пока вы не нажмёте «Дописать», ничего не меняется.
      </p>
      <div className="mt-6">
        <AdminZvonkoCatalogClient />
      </div>
    </div>
  );
}
