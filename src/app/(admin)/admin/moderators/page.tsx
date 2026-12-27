import { AdminModeratorsClient } from "@/components/admin/admin-moderators-client";
import { requireAdminPage } from "@/lib/admin-page-guard";
import { listModerators } from "@/lib/moderator-access";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function AdminModeratorsPage() {
  await requireAdminPage();
  const rows = await listModerators(prisma).catch((error) => {
    console.error("[admin/moderators] list failed", error);
    return null;
  });

  return (
    <div className="pb-10">
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Модераторы</h1>
      <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/50 sm:text-[14px]">
        Модератор видит релизы, видеошоты, работы AI-студии, партнёрские коды, поддержку, верификацию,
        плейлисты и свой отчёт. О новых релизах ему приходит письмо.
      </p>
      {rows ? (
        <AdminModeratorsClient rows={rows} />
      ) : (
        <p className="mt-6 text-[14px] text-amber-200">
          Таблица модераторов ещё не создана: примените миграцию 20261227180000_moderator_access.
        </p>
      )}
    </div>
  );
}
