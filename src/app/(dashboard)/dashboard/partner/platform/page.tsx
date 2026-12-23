import { getServerSession } from "next-auth";
import { readLabelBot } from "@/lib/partner-platform-telegram";
import { readChatIndex } from "@/lib/partner-platform-chat";
import { readPayoutRequests, viewRequest } from "@/lib/partner-platform-payout-requests";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { PartnerPlatformAdmin } from "@/components/dashboard/partner-platform-admin";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount, partnerHostFor } from "@/lib/partner-account";
import { listPartnerApiKeys } from "@/lib/partner-api-keys";
import { listPartnerSiteApplications } from "@/lib/partner-api-v1";
import { readPartnerApiSubscription } from "@/lib/partner-api-subscription";
import { partnerApiAccessState, partnerApiHasPlatform } from "@/lib/partner-api-plans";
import { listPartnerPlatformArtists, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { partnerPlatformWebhookPath } from "@/lib/partner-platform-cashier";
import { PARTNER_DOMAIN_TARGET } from "@/lib/partner-domain-connect";
import { buildPayoutStatement, readPayoutMarks } from "@/lib/partner-platform-payouts";
import { listPartnerPlatformReleases } from "@/lib/partner-platform-release";
import { prisma } from "@/lib/prisma";
import { getImprintState } from "@/lib/imprint";

export const dynamic = "force-dynamic";

const TABS = ["home", "review", "artists", "chats", "payouts", "look", "settings", "api"] as const;
type Tab = (typeof TABS)[number];

/**
 * The label's own admin of its platform: home with what waits, release check, artists, payouts to
 * artists, the look, settings (contract, cashier, mail, domain) and API. No ICM internals.
 */
export default async function PartnerPlatformPage({ searchParams }: { searchParams?: Record<string, string | string[] | undefined> }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");
  const subscription = await readPartnerApiSubscription(prisma, partner.id);
  const state = partnerApiAccessState(subscription);
  if (!partnerApiHasPlatform(state)) redirect("/dashboard/partner/api");

  const [settings, artists, releases, keys, applications, payouts, marks, partnerUser, payoutRequests, chatThreads, bot] = await Promise.all([
    readPartnerPlatformSettings(prisma, partner.id),
    listPartnerPlatformArtists(prisma, partner.id),
    listPartnerPlatformReleases(prisma, partner.id),
    listPartnerApiKeys(prisma, partner.id),
    listPartnerSiteApplications(prisma, partner.id),
    buildPayoutStatement(prisma, { partnerId: partner.id, partnerUserId: partner.userId }).catch((error) => {
      console.error("[partner-platform] payouts unavailable", error);
      return { quarters: [], contractShare: null, expenses: [], balances: [], splits: {} };
    }),
    readPayoutMarks(prisma, partner.id),
    prisma.user.findUnique({ where: { id: partner.userId }, select: { email: true } }),
    readPayoutRequests(prisma, partner.id).catch(() => []),
    readChatIndex(prisma, partner.id).catch(() => []),
    readLabelBot(prisma, partner.id).catch(() => null)
  ]);
  const requested = typeof searchParams?.tab === "string" ? searchParams.tab : "";
  const legacy: Record<string, Tab> = { releases: "review", contract: "settings", cashier: "settings" };
  const tab: Tab = (TABS as readonly string[]).includes(requested) ? (requested as Tab) : legacy[requested] ?? "home";
  const origin = process.env.NODE_ENV === "production" ? "https://www.icecreammusic.net" : `http://${headers().get("host") ?? "localhost"}`;

  return (
    <DashboardShell>
      <PartnerPlatformAdmin
        initialTab={tab}
        brandName={partner.brandName}
        logoUrl={partner.logoUrl}
        accentColor={partner.accentColor}
        address={settings.domain?.status === "active" ? settings.domain.host : partnerHostFor(partner.slug)}
        canSend={state === "active" || state === "grace"}
        trialUntil={state === "trial" ? subscription.trialUntil : null}
        contract={settings.contract}
        liveVersion={settings.liveContract?.version ?? null}
        imprintName={(await getImprintState(session.user.id).catch(() => null))?.approvedName ?? null}
        prices={settings.prices}
        cashier={settings.cashier ? { provider: settings.cashier.provider, login: settings.cashier.shopId, instructions: settings.cashier.instructions, connectedAt: settings.cashier.connectedAt } : null}
        webhookUrl={`${origin}${partnerPlatformWebhookPath(partner.id)}`}
        look={settings.look}
        mail={{ replyTo: settings.mail.replyTo, smtp: settings.mail.smtp ? { host: settings.mail.smtp.host, port: settings.mail.smtp.port, secure: settings.mail.smtp.secure, user: settings.mail.smtp.user, fromEmail: settings.mail.smtp.fromEmail } : null }}
        partnerEmail={partnerUser?.email ?? ""}
        domain={settings.domain ? { host: settings.domain.host, status: settings.domain.status, checkedAt: settings.domain.checkedAt, checkError: settings.domain.checkError } : null}
        domainTarget={PARTNER_DOMAIN_TARGET}
        artists={artists.map((artist) => ({
          userId: artist.userId,
          name: artist.name,
          email: artist.email,
          createdAt: artist.createdAt,
          signed: Boolean(settings.liveContract && artist.contractVersion === settings.liveContract.version),
          signedAt: artist.contractSignedAt,
          releases: artist.releases,
          share: marks.shares[artist.userId] ?? null,
          shareOffer: marks.shareOffers[artist.userId] ?? null
        }))}
        releases={releases.map((item) => ({
          id: item.id,
          title: item.title,
          performer: item.performer,
          type: item.type,
          date: item.date,
          coverUrl: item.coverUrl,
          upc: item.upc,
          lifecycle: item.lifecycle,
          state: item.mark.state,
          priceRub: item.mark.priceRub,
          paid: Boolean(item.mark.paid),
          manualClaimAt: item.mark.manualClaimAt ?? null,
          returnedReason: item.mark.returnedReason,
          submittedAt: item.mark.submittedAt,
          artistUserId: item.mark.artistUserId,
          artistName: item.artistName,
          artistEmail: item.artistEmail,
          viaApi: item.mark.source === "api"
        }))}
        payouts={payouts}
        payoutRequests={payoutRequests.map((request) => viewRequest(partner.id, request))}
        chatThreads={chatThreads.map((thread) => ({ artistUserId: thread.artistUserId, lastText: thread.lastText, lastFrom: thread.lastFrom, lastAt: thread.lastAt, unreadForLabel: thread.unreadForLabel }))}
        bot={bot ? { username: bot.username, linked: Object.keys(bot.links).length, connectedAt: bot.connectedAt } : null}
        initialChatArtist={typeof searchParams?.artist === "string" ? searchParams.artist : null}
        apiKeys={keys}
        apiBaseUrl={`${origin}/api/v1`}
        webhook={settings.webhook ? { url: settings.webhook.url, createdAt: settings.webhook.createdAt } : null}
        applications={applications}
        slug={partner.slug}
      />
    </DashboardShell>
  );
}
