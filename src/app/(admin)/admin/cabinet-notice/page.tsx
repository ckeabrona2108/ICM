import { AdminCabinetNoticeClient } from "@/components/admin/admin-cabinet-notice-client";
import { readCabinetNotice } from "@/lib/cabinet-notice";
import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/admin-page-guard";

export const dynamic = "force-dynamic";

export default async function AdminCabinetNoticePage() {
  await requireAdminPage();
  const [notice, partnerNotice] = await Promise.all([readCabinetNotice(prisma), readCabinetNotice(prisma, "partners")]);
  return (
    <div className="pb-10">
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Срочное уведомление</h1>
      <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/50 sm:text-[14px]">
        Плашка вверху «Обзора» у всех артистов. Например: «Отчёт за III квартал задерживается». Артист может её
        закрыть; после нового сохранения она покажется снова.
      </p>
      <h2 className="mt-8 text-[18px] font-semibold text-white">Всем</h2>
      <p className="mt-1 text-[13px] text-white/45">Видят все артисты и партнёры.</p>
      <AdminCabinetNoticeClient initialNotice={notice} />
      <h2 className="mt-10 text-[18px] font-semibold text-white">Только партнёрам</h2>
      <p className="mt-1 text-[13px] text-white/45">
        Видят только партнёрские кабинеты, вверху раздела «Партнёрский кабинет». Обычные артисты её не видят.
      </p>
      <AdminCabinetNoticeClient initialNotice={partnerNotice} audience="partners" />
    </div>
  );
}
