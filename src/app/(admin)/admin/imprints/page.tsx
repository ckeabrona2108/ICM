import Link from "next/link";
import { requireAdminPage } from "@/lib/admin-page-guard";
import { listImprints } from "@/lib/imprint";
import { getImprintThreshold } from "@/lib/legacy/imprint-threshold";
import { prisma } from "@/lib/prisma";
import { ImprintAdmin } from "./management";

export default async function ImprintsPage({ searchParams }: { searchParams: { page?: string } }) {
  await requireAdminPage();
  const page = Math.max(0, Math.min(100000, Math.floor(Number(searchParams.page) || 0)));
  const [rows, threshold] = await Promise.all([listImprints(page), getImprintThreshold(prisma)]);
  return <main className="min-w-0 space-y-5">
    <h1 className="text-2xl font-semibold">Импринты</h1>
    <ImprintAdmin rows={rows.slice(0,25)} threshold={threshold} />
    <nav className="flex gap-4">
      {page > 0 && <Link href={`?page=${page-1}`}>← Назад</Link>}
      {rows.length > 25 && <Link href={`?page=${page+1}`}>Далее →</Link>}
    </nav>
  </main>;
}
