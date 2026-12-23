import { getServerSession } from "next-auth";
import { readLabelBot } from "@/lib/partner-platform-telegram";
import { readChatIndex } from "@/lib/partner-platform-chat";
import { readPayoutRequests, requestableLines, viewRequest } from "@/lib/partner-platform-payout-requests";
import { redirect } from "next/navigation";

import { LabelHome } from "@/components/dashboard/label-home";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authOptions } from "@/lib/auth";
import { getActivePartnerById } from "@/lib/partner-account";
import {
  getPartnerPlatformMember,
  memberSignedCurrentContract,
  readPartnerPlatformAccess,
  readPartnerPlatformSettings,
  signableContract
} from "@/lib/partner-platform";
import { recheckArtistPendingPayments } from "@/lib/partner-platform-cashier";
import { contractSummary } from "@/lib/partner-platform-contract";
import { notifyPartnerPlatformReviewSafe } from "@/lib/partner-platform-notify";
import { buildArtistExpenses, buildArtistPayoutLines, readPayoutMarks } from "@/lib/partner-platform-payouts";
import { listMemberPlatformReleases } from "@/lib/partner-platform-release";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The home page of a label's artist: the steps to the first release, the contract, releases with their path, payouts. */
export default async function LabelPage({ searchParams }: { searchParams?: Record<string, string | string[] | undefined> }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) redirect("/dashboard");
  const partner = await getActivePartnerById(prisma, member.partnerId);
  if (!partner) redirect("/dashboard/releases");
  const [settings, access, partnerUser] = await Promise.all([
    readPartnerPlatformSettings(prisma, partner.id),
    readPartnerPlatformAccess(prisma, partner.id),
    prisma.user.findUnique({ where: { id: partner.userId }, select: { email: true } })
  ]);

  let releases = await listMemberPlatformReleases(prisma, session.user.id);
  if (settings.cashier && settings.cashier.provider !== "manual") {
    const applied = await recheckArtistPendingPayments(prisma, {
      partnerId: partner.id,
      releases: releases
        .filter((item) => item.mark.state === "awaiting_payment")
        .map((item) => ({ id: item.id, pendingProviderPaymentId: item.mark.pendingPayment?.providerPaymentId ?? null, pendingCreatedAt: item.mark.pendingPayment?.createdAt ?? null }))
    });
    for (const id of applied) {
      const item = releases.find((release) => release.id === id);
      await notifyPartnerPlatformReviewSafe({ partnerId: partner.id, releaseId: id, title: item?.title ?? "Релиз", paid: true });
    }
    if (applied.length) releases = await listMemberPlatformReleases(prisma, session.user.id);
  }
  const [payouts, expenses, marks, allRequests] = await Promise.all([
    buildArtistPayoutLines(prisma, { partnerId: partner.id, partnerUserId: partner.userId, artistUserId: session.user.id }).catch((error) => {
      console.error("[label] payouts unavailable", error);
      return [];
    }),
    buildArtistExpenses(prisma, { partnerId: partner.id, partnerUserId: partner.userId, artistUserId: session.user.id }).catch(() => ({ items: [], balance: null })),
    readPayoutMarks(prisma, partner.id),
    readPayoutRequests(prisma, partner.id).catch(() => [])
  ]);
  const myRequests = allRequests.filter((request) => request.userId === session.user.id);
  const available = Math.round(requestableLines(payouts, myRequests, session.user.id).reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
  const contract = signableContract(settings);
  const params = searchParams ?? {};
  return (
    <DashboardShell>
      <LabelHome
        brandName={partner.brandName}
        logoUrl={partner.logoUrl}
        accentColor={partner.accentColor}
        userName={session.user.name ?? null}
        welcomeText={settings.look.welcomeText}
        replyTo={settings.mail.replyTo ?? partnerUser?.email ?? null}
        open={access.open}
        contract={
          contract
            ? { title: contract.title, summary: contractSummary({ ...contract.terms, artistShare: marks.shares[session.user.id] ?? contract.terms.artistShare }, partner.brandName), updatedAt: contract.updatedAt }
            : null
        }
        signed={memberSignedCurrentContract(member, settings)}
        signedBefore={Boolean(member.contractSignedAt)}
        signedAt={member.contractSignedAt}
        prices={settings.prices}
        cashier={settings.cashier ? (settings.cashier.provider === "manual" ? "manual" : "online") : null}
        manualInstructions={settings.cashier?.provider === "manual" ? settings.cashier.instructions : null}
        releases={releases.map((item) => ({
          id: item.id,
          title: item.title,
          performer: item.performer,
          type: item.type,
          date: item.date,
          coverUrl: item.coverUrl,
          lifecycle: item.lifecycle,
          state: item.mark.state,
          priceRub: item.mark.priceRub,
          paid: Boolean(item.mark.paid),
          manualClaimAt: item.mark.manualClaimAt ?? null,
          returnedReason: item.mark.returnedReason,
          submittedAt: item.mark.submittedAt
        }))}
        payouts={payouts.map((line) => ({
          reportId: line.reportId,
          quarterLabel: line.quarterLabel,
          role: line.role,
          gross: line.gross,
          recouped: line.recouped,
          amount: line.amount,
          paidAt: line.paidAt,
          releases: line.releases.map((release) => ({ title: release.title, income: release.income, percent: release.percent })),
          breakdown: line.breakdown,
          recoupedItems: line.recoupedItems
        }))}
        expenses={{
          items: expenses.items.map((expense) => ({ id: expense.id, title: expense.title, amount: expense.amount, createdAt: expense.createdAt, status: expense.status, declineReason: expense.declineReason, receiptUrl: expense.receiptUrl })),
          balance: expenses.balance ? { total: expenses.balance.total, recouped: expenses.balance.recouped, left: expenses.balance.left } : null
        }}
        splits={Object.fromEntries(releases.map((item) => [item.id, marks.splits[item.id] ?? []]))}
        payoutAvailable={available}
        labelBot={await readLabelBot(prisma, partner.id).then((bot) => (bot ? { username: bot.username, linked: Boolean(bot.links[session.user.id]) } : null)).catch(() => null)}
        chatUnread={(await readChatIndex(prisma, partner.id).catch(() => [])).find((item) => item.artistUserId === session.user.id)?.unreadForArtist ?? 0}
        payoutRequests={myRequests.slice(0, 20).map((request) => {
          const view = viewRequest(partner.id, request);
          return { ...view, details: "" };
        })}
        shareOffer={
          marks.shareOffers[session.user.id] && contract
            ? {
                share: marks.shareOffers[session.user.id].share,
                current: marks.shares[session.user.id] ?? contract.terms.artistShare,
                contractShare: contract.terms.artistShare,
                offeredAt: marks.shareOffers[session.user.id].offeredAt
              }
            : null
        }
        justSent={typeof params.sent === "string" ? params.sent : null}
        paymentReturn={typeof params.pay === "string"}
      />
    </DashboardShell>
  );
}
