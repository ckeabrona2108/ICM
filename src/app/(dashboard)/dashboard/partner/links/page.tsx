import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { ExternalLink, Link2 } from "lucide-react";

import { PartnerCopyButton } from "@/components/dashboard/partner-copy-button";
import { PartnerCoverImage } from "@/components/dashboard/partner-cover-image";
import { PartnerLinkPageForm } from "@/components/dashboard/partner-link-page-form";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount, partnerHostFor } from "@/lib/partner-account";
import { partnerShortUrlsFor, readPartnerLinks } from "@/lib/partner-short-links";
import { prisma } from "@/lib/prisma";
import { getSmartLinksByUser } from "@/lib/smart-link-service";

export const dynamic = "force-dynamic";

const cardClass = "rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-6 sm:p-7";

/** The label's short smart links and what its pages show: logo and links. */
export default async function PartnerLinksPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const [links, smartLinks] = await Promise.all([readPartnerLinks(prisma, partner.id), getSmartLinksByUser(partner.userId)]);
  const shortUrls = await partnerShortUrlsFor(prisma, partner, smartLinks.map((item) => item.releaseId));
  const host = partnerHostFor(partner.slug);

  return (
    <DashboardShell>
      <PageHeader
        title="Ссылки лейбла"
        description="Короткие смарт-ссылки ваших релизов в оформлении лейбла: ваш логотип, название и ваши ссылки."
      />

      <section className={cardClass}>
        <div className="flex flex-wrap items-start gap-4">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl" style={{ background: "color-mix(in srgb, var(--ux-accent) 18%, transparent)" }}>
            <Link2 className="h-5 w-5 text-[var(--ux-accent)]" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-white">
              Формат: <span className="font-mono text-[var(--ux-accent)]">{host}/7K2D9Q</span>
            </p>
            <p className="mt-1 max-w-[680px] text-[13.5px] leading-relaxed text-white/55">
              У каждого релиза свой короткий код, он не меняется. На странице слушатель видит ваш логотип, название и ссылки лейбла.
              Прежние ссылки вида icecreammusic.net/l/… тоже продолжают работать.
            </p>
          </div>
        </div>
      </section>

      <section className={cardClass}>
        <h2 className="mb-5 text-[18px] font-semibold text-white">Оформление страницы</h2>
        <PartnerLinkPageForm brandName={partner.brandName} initialLogoUrl={partner.logoUrl} initialLinks={links} />
      </section>

      <section className={cardClass}>
        <h2 className="text-[18px] font-semibold text-white">Ссылки релизов</h2>
        <p className="mt-1 text-[13.5px] text-white/50">Появляются, когда модерация принимает релиз.</p>
        {smartLinks.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-white/[0.06] bg-black/15 px-4 py-5 text-[14px] text-white/55">
            Пока нет принятых релизов: ссылка появится здесь сразу после модерации.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-white/[0.06]">
            {smartLinks.map((item) => {
              const url = shortUrls.get(item.releaseId) ?? item.publicUrl;
              return (
                <div key={item.releaseId} className="flex flex-wrap items-center gap-3 py-3">
                  <PartnerCoverImage url={item.coverUrl} className="h-12 w-12 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14.5px] font-semibold text-white">{item.title}</p>
                    <p className="truncate text-[12.5px] text-white/50">{item.artist}</p>
                  </div>
                  <span className="max-w-full truncate rounded-xl border border-white/[0.08] bg-black/25 px-3 py-2 font-mono text-[12.5px] text-white/80">
                    {url.replace(/^https:\/\//u, "")}
                  </span>
                  <div className="flex items-center gap-2">
                    <PartnerCopyButton value={url} label="Скопировать ссылку" />
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Открыть ссылку"
                      className="grid h-9 w-9 place-items-center rounded-xl border border-white/[0.12] bg-white/[0.06] text-white/70 hover:text-white"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </DashboardShell>
  );
}
