import { getServerSession } from "next-auth";
import { Headset } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SupportTicketChat } from "@/components/support/support-ticket-chat";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function SupportPage() {
  const session = await getServerSession(authOptions);
  const partner = session ? await getActivePartnerAccount(prisma, session.user.id).catch(() => null) : null;
  return (
    <DashboardShell>
      {partner ? (
        <div className="flex items-start gap-3 rounded-[20px] border border-white/[0.08] bg-white/[0.03] px-4 py-3.5">
          <span
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[var(--ux-accent)]"
            style={{ background: "color-mix(in srgb, var(--ux-accent) 16%, transparent)" }}
          >
            <Headset className="h-[18px] w-[18px]" />
          </span>
          <div>
            <p className="text-[14px] font-semibold text-white">У вас персональный менеджер</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-white/55">
              Обращения {partner.brandName} разбираются в первую очередь, релизы проходят модерацию в приоритете.
              Пишите сюда по любому вопросу.
            </p>
          </div>
        </div>
      ) : null}
      <SupportTicketChat />
    </DashboardShell>
  );
}
