import type { Metadata } from "next";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Eye } from "lucide-react";

import { PartnerShowcase, ShowcaseService } from "@/components/partner-showcase/partner-showcase";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { readShowcasePreview } from "@/lib/partner-showcase";
import { partnerSiteLabel } from "@/lib/partner-site";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Предпросмотр витрины",
  robots: { index: false, follow: false },
  referrer: "no-referrer"
};

const previewPath = "/dashboard/partner/showcase/preview";

/**
 * The draft as clients will see it. It sits under /dashboard, so it also opens on the partner's own
 * address, but outside the cabinet layout: the page is shown full width, without the menu.
 */
export default async function ShowcasePreviewPage({ searchParams }: { searchParams?: { service?: string } }) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") notFound();
  const session = await getServerSession(authOptions);
  if (!session) redirect(`/login?callbackUrl=${encodeURIComponent(previewPath)}`);
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) notFound();
  const showcase = await readShowcasePreview(partner);
  if (!showcase) redirect("/dashboard/partner/showcase");
  const serviceSlug = searchParams?.service;
  const service = serviceSlug ? showcase.services.find((item) => item.slug === serviceSlug) : undefined;
  if (serviceSlug && !service) notFound();

  return (
    <div className="min-h-screen bg-[#0a0b12]">
      <div className="sticky top-0 z-50 border-b border-white/[0.08] bg-[#0a0b12]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1160px] items-center gap-3 px-4 py-2.5 sm:px-8">
          <Link href="/dashboard/partner/showcase" className="inline-flex min-h-9 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-white/80 hover:bg-white/[0.06] hover:text-white">
            <ArrowLeft className="size-4" aria-hidden /> <span className="hidden sm:inline">Вернуться к редактору</span><span className="sm:hidden">Назад</span>
          </Link>
          <span className="ml-auto inline-flex min-w-0 items-center gap-2 rounded-full bg-[#7b61ff]/15 px-3 py-1 text-xs font-semibold text-[#d6cbff]">
            <Eye className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">Предпросмотр · так клиенты увидят {partnerSiteLabel(partner.slug)} после публикации</span>
          </span>
        </div>
      </div>
      {service ? (
        <ShowcaseService showcase={showcase} service={service} preview siteUrl={previewPath} serviceUrl={`${previewPath}?service=${encodeURIComponent(service.slug)}`} />
      ) : (
        <PartnerShowcase showcase={showcase} preview siteUrl={previewPath} serviceHref={(slug) => `${previewPath}?service=${encodeURIComponent(slug)}`} />
      )}
    </div>
  );
}
