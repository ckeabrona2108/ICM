import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LegacyPassportCard } from "@/components/legacy/passport-card";
import { buildPassport } from "@/lib/legacy/passport";
import { getOwnerView, readPublicLink, resolvePublicPassportOwner } from "@/lib/legacy/service";
import { isLegacyEnabled } from "@/lib/legacy/sync";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Карьерный паспорт · ICECREAMMUSIC LEGACY",
  robots: { index: false, follow: false }
};

export default async function PublicPassportPage({ params }: { params: { token: string } }) {
  if (!isLegacyEnabled()) notFound();
  const link = await readPublicLink(prisma, params.token);
  if (!link) notFound();
  const owner = await resolvePublicPassportOwner(prisma, link);
  if (!owner) notFound();
  const view = await getOwnerView(prisma, owner, { refresh: false });
  const data = buildPassport({ view, owner, fields: link.fields });
  return (
    <main className="min-h-screen bg-[#111018] px-4 py-8 sm:px-8 sm:py-16">
      <div className="mx-auto max-w-[740px]">
        <h1 className="mb-5 text-sm font-medium text-white/70">{owner.ownerType === "PARTNER" ? "Профессиональный паспорт партнёра" : "Карьерный паспорт артиста"}</h1>
        <LegacyPassportCard data={data} />
      </div>
    </main>
  );
}
