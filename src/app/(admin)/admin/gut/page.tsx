import { AdminGutClient } from "@/components/admin/admin-gut-client";
import { requireStaffPage } from "@/lib/admin-page-guard";
import { isGutTableMissing, listGutCodes, nextGut, reconcileGutCodes, type GutListRow } from "@/lib/gut/registry";
import { gutSheetUrl, isGutSheetConfigured, readGutSheetState } from "@/lib/gut/sheet";
import { prisma } from "@/lib/prisma";
import { buildReleaseCoverCandidateUrls } from "@/lib/release-cover";

export const dynamic = "force-dynamic";

export default async function AdminGutPage() {
  const session = await requireStaffPage();
  let rows: GutListRow[] | null = null;
  let next: string | null = null;
  try {
    await reconcileGutCodes(prisma, { full: true });
  } catch (error) {
    // The list is still worth showing as it was a minute ago.
    if (!isGutTableMissing(error)) console.error("[admin/gut] refresh failed", error);
  }
  try {
    rows = await listGutCodes(prisma);
    next = await nextGut(prisma);
  } catch (error) {
    if (!isGutTableMissing(error)) throw error;
  }
  const releases = await prisma.release.findMany({
    where: { id: { in: [...new Set((rows ?? []).flatMap((row) => (row.linked && row.releaseId ? [row.releaseId] : [])))] } },
    select: { id: true, preview: true, userId: true, title: true }
  });
  const covers = Object.fromEntries(
    releases.flatMap((release) => {
      const url = release.preview ? buildReleaseCoverCandidateUrls({ ...release, roles: {} })[0] : undefined;
      return url ? [[release.id, url]] : [];
    })
  );
  const configured = isGutSheetConfigured();
  const state = configured ? await readGutSheetState(prisma) : {};

  return (
    <div className="pb-10">
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Реестр GUT</h1>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Код для Звонко («ПО КОД»), свой у каждого трека. На доработке номер ждёт релиз 30 дней, после удаления 180 дней, потом его получает следующий релиз.
      </p>
      <div className="mt-6">
        {rows ? (
          <AdminGutClient
            rows={rows}
            next={next}
            isAdmin={session.user.role === "ADMIN"}
            now={Date.now()}
            covers={covers}
            ready={rows.some((row) => row.source === "legacy")}
            sheet={{ configured, url: gutSheetUrl(), syncedAt: state.syncedAt ?? null, error: state.error ?? null, differences: state.differences ?? [] }}
          />
        ) : (
          <p className="rounded-2xl border border-amber-400/30 bg-amber-500/[0.08] px-5 py-4 text-[14px] text-amber-100">Таблица реестра ещё не создана на сервере. Её создаёт команда обновления сайта.</p>
        )}
      </div>
    </div>
  );
}
