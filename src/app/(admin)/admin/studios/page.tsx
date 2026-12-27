import { requireAdminPage } from "@/lib/admin-page-guard";

export default async function AdminStudiosPage() {
  await requireAdminPage();
  return (
    <div className="pb-10">
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Студии</h1>
      <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/50 sm:text-[14px]">
        Управление подключёнными студиями и доступами к каталогу релизов.
      </p>

      <div className="mt-6 rounded-2xl border border-white/[0.06] bg-[#161720] p-5 text-[13px] leading-relaxed text-white/65">
        Раздел в разработке: здесь появится список студий, роли и лимиты публикаций.
      </div>
    </div>
  );
}
