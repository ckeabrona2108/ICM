import type { Metadata } from "next";

import { labelAwareMetadata } from "@/lib/host-brand";
import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import * as React from "react";

import { authOptions } from "@/lib/auth";
import { DashboardSidebar } from "@/components/layout/dashboard-sidebar";
import { DashboardTopbar } from "@/components/layout/dashboard-topbar";
import { DashboardPrefetch } from "@/components/layout/dashboard-prefetch";
import { DashboardVerificationStatusModal } from "@/components/verification/dashboard-verification-status-modal";
import { getUserContractStatus } from "@/lib/contract-verification";
import { hasUserAiTokenBalanceColumn } from "@/lib/ai-token-balance-column";
import { formatRubCurrency } from "@/lib/currency-format";
import { getUserBalanceTotals } from "@/lib/finance-service";
import { prisma } from "@/lib/prisma";
import { isPrismaConnectionError, isPrismaPoolTimeoutError, isPrismaTableMissingError } from "@/lib/prisma-errors";
import { CabinetAccountProvider } from "@/components/user/cabinet-account";
import { getReleaseSidebarCountsForUser } from "@/lib/release-counts";
import { RELEASE_BASE_PRICE_RUB } from "@/lib/release-pricing";
import { getSubscriptionOverview } from "@/lib/subscription-limits";
import { getAiTokenBalance, syncSubscriptionTokens } from "@/lib/ai-token-service";
import { listUserReports } from "@/lib/report-service";
import { summarizeReportsToConfirm } from "@/lib/report-confirm-reminder";
import { ReportsToConfirmBanner } from "@/components/finance/reports-to-confirm-banner";
import { HolidayModerationBanner } from "@/components/dashboard/holiday-moderation-banner";
import { ModerationCalendarProvider } from "@/components/moderation-calendar-provider";
import { loadModerationCalendar } from "@/lib/moderation-calendar-settings";
import { ArtistAssistant } from "@/components/dashboard/artist-assistant";
import { LuckyWheelPopup } from "@/components/lucky-wheel/lucky-wheel-popup";
import { getActivePartnerAccount, getActivePartnerById, partnerCabinetRedirect } from "@/lib/partner-account";
import { getPartnerPlatformMember, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { PLATFORM_THEME_SPECS } from "@/lib/partner-platform-themes";
import { PLATFORM_ARTIST_HOME_PATH } from "@/lib/partner-platform-scope";
import { PlatformArtistGuard } from "@/components/dashboard/platform-artist-guard";
import { withCabinetAppearance } from "@/lib/partner-appearance-server";
import { readPartnerStudioAvailability } from "@/lib/partner-onboarding";
import { partnerWorkspaceEnabled } from "@/lib/partner-project-schema";
import { PartnerCabinetGuard, PartnerCover } from "@/components/dashboard/partner-cabinet-guard";
import { TelegramMiniAppBridge } from "@/components/telegram/telegram-mini-app-bridge";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return labelAwareMetadata({ robots: { index: false, follow: false } });
}

function isDashboardDataUnavailable(error: unknown): boolean {
  return (
    isPrismaConnectionError(error) ||
    isPrismaPoolTimeoutError(error) ||
    isPrismaTableMissingError(error, "icecream.user") ||
    isPrismaTableMissingError(error, "user")
  );
}

/** Read alongside the rest of the page: these three used to wait for everything above them. */
async function loadPartnerContext(userId: string) {
  // A partner account sees its own name, logo and colour; the cabinet opens without them if unreadable.
  const basePartner = await getActivePartnerAccount(prisma, userId).catch((error) => {
    console.error("[dashboard] partner account unavailable", error);
    return null;
  });
  const partnerAccount = await withCabinetAppearance(prisma, basePartner);
  // An artist of a partner platform: the partner's brand and address, a trimmed cabinet.
  const platformMember = basePartner
    ? null
    : await getPartnerPlatformMember(prisma, userId).catch((error) => {
        console.error("[dashboard] platform membership unavailable", error);
        return null;
      });
  const platformPartner = platformMember ? await getActivePartnerById(prisma, platformMember.partnerId).catch(() => null) : null;
  return { partnerAccount, platformMember, platformPartner };
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session) {
    const workspacePath = partnerWorkspaceEnabled()
      ? /^\/dashboard\/projects\?invite=([A-Za-z0-9_-]{43})$/u.exec(headers().get("x-icm-pathname") ?? "")
      : null;
    if (workspacePath) redirect(`/login?callbackUrl=${encodeURIComponent(`/dashboard/projects?invite=${workspacePath[1]}`)}`);
    redirect("/login");
  }

  const hasAiTokenBalanceColumn = await hasUserAiTokenBalanceColumn(prisma);
  const unavailableContractStatus = {
    status: "unavailable" as const,
    signed: false,
    isVerified: false,
    canSubmitReleases: false,
    canCreateRelease: false,
    signedAt: null,
    contractVersion: null,
    contractNumber: null,
    reason: "Статус верификации временно недоступен.",
    rejectionReason: null,
    rejectionKind: null,
    verificationId: null
  };

  // Monthly subscription tokens: burn last month's leftover and grant this month's before the balance is read.
  await syncSubscriptionTokens(prisma, session.user.id);
  const [releaseCounts, userProfile, balanceTotals, subscriptionOverview, contractStatus, reportsToConfirm, moderationCalendar, partnerContext] = await Promise.all([
    getReleaseSidebarCountsForUser({
      userId: session.user.id,
      prisma
    }).catch((error) => {
      if (isDashboardDataUnavailable(error)) {
        return {
          all: 0,
          draft: 0,
          moderation: 0,
          changes_required: 0
        };
      }
      throw error;
    }),
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: hasAiTokenBalanceColumn
        ? {
            name: true,
            email: true,
            aiTokenBalance: true
          }
        : {
            name: true,
            email: true
          }
    }).catch((error) => {
      if (isDashboardDataUnavailable(error)) {
        return {
          name: session.user.name ?? "Пользователь",
          email: session.user.email ?? null,
          aiTokenBalance: 0
        };
      }
      throw error;
    }),
    getUserBalanceTotals(prisma, session.user.id)
      .catch((error) => {
        if (isDashboardDataUnavailable(error)) {
          return {
            agreedReportsBalance: 0,
            settlementDelta: 0,
            agreedBalance: 0,
            pendingBalance: 0,
            pendingPayout: 0,
            availableToWithdraw: 0
          };
        }
        if (
          isPrismaTableMissingError(error, "FinanceReport") ||
          isPrismaTableMissingError(error, "PayoutRequest") ||
          isPrismaTableMissingError(error, "Transaction")
        ) {
          return {
            agreedReportsBalance: 0,
            settlementDelta: 0,
            agreedBalance: 0,
            pendingBalance: 0,
            pendingPayout: 0,
            availableToWithdraw: 0
          };
        }
        throw error;
      }),
    getSubscriptionOverview(prisma, session.user.id).catch((error) => {
      if (isDashboardDataUnavailable(error)) {
        return {
          plan: "STANDARD" as const,
          currentPlan: null,
          hasActiveSubscription: false,
          status: "none" as const,
          startedAt: null,
          endsAt: null,
          countdownDays: null,
          shouldNotifyExpiry: false,
          usage: {
            periodStart: null,
            periodEnd: null,
            releasesUsed: 0,
            aiDayUsed: 0,
            aiMonthUsed: 0,
            lastAiResetDay: null
          },
          limits: {
            releasesLimit: 0,
            aiDayLimit: 0,
            aiMonthLimit: 0,
            aiEnabled: false
          },
          pricing: {
            release: RELEASE_BASE_PRICE_RUB,
            text: 75,
            karaokeText: 75,
            videoShot: 0,
            videoClip: 150
          }
        };
      }
      throw error;
    }),
    getUserContractStatus({
      prisma,
      userId: session.user.id
    }).catch((error) => {
      if (isDashboardDataUnavailable(error)) {
        return unavailableContractStatus;
      }
      throw error;
    }),
    // The banner is a reminder: the cabinet opens without it if reports cannot be read.
    listUserReports(prisma, session.user.id)
      .then(summarizeReportsToConfirm)
      .catch((error) => {
        console.error("[dashboard] reports to confirm unavailable", error);
        return summarizeReportsToConfirm([]);
      }),
    // Days off and working days the admin set on top of the production calendar.
    loadModerationCalendar(prisma),
    loadPartnerContext(session.user.id)
  ]);
  const { partnerAccount, platformMember, platformPartner } = partnerContext;
  // A partner's cabinet lives on its subdomain, everyone else's on www (sessions are per host,
  // so moving between them asks to sign in again there).
  const requestHeaders = headers();
  const cabinetRedirect = partnerCabinetRedirect({
    host: requestHeaders.get("host"),
    path: requestHeaders.get("x-icm-pathname") ?? "/dashboard",
    partnerSlug: partnerAccount?.slug ?? platformPartner?.slug ?? null
  });
  if (cabinetRedirect) redirect(cabinetRedirect);
  if (platformMember && (requestHeaders.get("x-icm-pathname") ?? "").split("?")[0].replace(/\/+$/, "") === "/dashboard") {
    redirect(PLATFORM_ARTIST_HOME_PATH);
  }
  // A partner's home is the partner page. Sent here and not from the overview page: that page sits
  // inside loading.tsx, and a redirect from there arrives after the spinner and breaks the app's router.
  if (partnerAccount && (requestHeaders.get("x-icm-pathname") ?? "").split("?")[0].replace(/\/+$/, "") === "/dashboard") {
    redirect("/dashboard/partner");
  }

  const partnerBrand = partnerAccount
    ? { brandName: partnerAccount.brandName, logoUrl: partnerAccount.logoUrl, accentColor: partnerAccount.accentColor }
    : platformPartner
      ? { brandName: platformPartner.brandName, logoUrl: platformPartner.logoUrl, accentColor: platformPartner.accentColor }
      : null;
  const isPlatformArtist = Boolean(platformMember);
  // The label's look: one of the ready themes it picked in «Оформление».
  const platformSettings = platformPartner ? await readPartnerPlatformSettings(prisma, platformPartner.id).catch(() => null) : null;
  const platformTheme = platformSettings ? PLATFORM_THEME_SPECS[platformSettings.look.theme] : null;
  // A label with its own domain keeps its artists there.
  if (platformSettings?.domain?.status === "active" && platformPartner) {
    const host = (requestHeaders.get("host") ?? "").split(":")[0].toLowerCase();
    if (host.endsWith("icecreammusic.net")) redirect(`https://${platformSettings.domain.host}${requestHeaders.get("x-icm-pathname") ?? "/dashboard"}`);
  }
  const partnerShowcaseEnabled = process.env.PARTNERS_V2_ENABLED === "true";
  const partnerStudioAvailable = !partnerAccount || !partnerShowcaseEnabled
    || await readPartnerStudioAvailability(prisma, partnerAccount.id).catch(() => false);
  // The cabinet always keeps the ICECREAMMUSIC accent so every button reads the same.
  // A partner's own colour paints their showcase, sign-in page and client links instead.

  const sidebarCounts = {
    totalReleases: releaseCounts.all,
    draftsCount: releaseCounts.draft,
    moderationCount: releaseCounts.moderation,
    changesCount: releaseCounts.changes_required,
    aiEnabled: subscriptionOverview.limits.aiEnabled
  };

  const balanceLabel = formatRubCurrency(balanceTotals.availableToWithdraw);
  const planLabel = subscriptionOverview.currentPlan ?? undefined;
  const hasSubscription = subscriptionOverview.hasActiveSubscription;
  const userName = userProfile?.name ?? session.user.name ?? "Пользователь";
  const userEmail = userProfile?.email ?? session.user.email ?? undefined;
  const aiTokenBalance = userProfile
    ? hasAiTokenBalanceColumn && "aiTokenBalance" in userProfile
      ? Number((userProfile as { aiTokenBalance?: number }).aiTokenBalance ?? 0)
      : await getAiTokenBalance(prisma, session.user.id).catch((error) => {
          if (
            isDashboardDataUnavailable(error) ||
            isPrismaTableMissingError(error, "icecream.user") ||
            isPrismaTableMissingError(error, "user")
          ) {
            return 0;
          }
          throw error;
        })
    : 0;
  const aiTokenBalanceLabel = aiTokenBalance.toLocaleString("ru-RU");

  return (
    <CabinetAccountProvider accountId={session.user.id}>
    <ModerationCalendarProvider calendar={moderationCalendar}>
    <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Onest:wght@400;500;600;700&display=swap" />
    <div
      data-partner-theme={partnerAccount?.theme ?? (platformTheme?.light ? "light" : undefined)}
      style={platformTheme ? { background: platformTheme.background, ...(platformPartner?.accentColor ? { ["--ux-accent" as string]: platformPartner.accentColor } : {}) } : undefined}
      className={`dashboard-ui relative min-h-screen overflow-x-clip bg-[var(--ux-page)] text-white [--dashboard-mobile-bottom-nav-height:72px] [--dashboard-mobile-header-height:calc(72px+env(safe-area-inset-top))] [--dashboard-mobile-header-offset:calc(104px+env(safe-area-inset-top))]`}
    >
      {partnerAccount ? <PartnerCabinetGuard theme={partnerAccount.theme} /> : null}
      {isPlatformArtist ? <PlatformArtistGuard theme={platformTheme?.light ? "light" : "dark"} /> : null}
      {/* One soft corner glow for a partner cabinet only; the artist cabinet stays flat. */}
      {partnerAccount || platformTheme ? (
        <div style={platformTheme ? { background: platformTheme.glow, opacity: 1 } : { opacity: ((partnerAccount?.glow ?? 100) / 100) * 0.5 }} className="partner-ambient pointer-events-none absolute right-0 top-[-200px] h-[520px] w-[520px] translate-x-1/3 rounded-full bg-[#7b61ff]/[0.10] blur-[110px]" />
      ) : null}

      <div className="relative h-screen min-w-0 overflow-hidden">
        <DashboardSidebar
          counts={sidebarCounts}
          contractStatus={contractStatus}
          partner={partnerBrand}
          partnerShowcaseEnabled={partnerShowcaseEnabled}
          partnerAnalyticsEnabled={partnerShowcaseEnabled && process.env.PARTNER_ANALYTICS_ENABLED === "true"}
          partnerWorkspaceEnabled={Boolean(partnerAccount) && partnerWorkspaceEnabled()}
          partnerRequestsEnabled={partnerShowcaseEnabled && process.env.PARTNER_REQUESTS_ENABLED === "true"}
          partnerStudioAvailable={partnerStudioAvailable}
          legacyEnabled={!isPlatformArtist && (process.env.LEGACY_ENABLED === "1" || session.user.role === "ADMIN")}
          platformArtist={isPlatformArtist}
        />
        <div className="h-screen min-w-0 lg:pl-[258px]">
          <div className="perf-scroll-shell relative isolate h-screen min-w-0 overflow-y-auto overflow-x-clip px-4 pb-[calc(var(--dashboard-mobile-bottom-nav-height)+env(safe-area-inset-bottom)+24px)] pt-[var(--dashboard-mobile-header-offset)] sm:px-6 lg:px-8 lg:pb-12 lg:pt-0">
            {partnerAccount?.coverUrl ? (
              <PartnerCover url={partnerAccount.coverUrl} light={false}
                shade={partnerAccount.shade} blur={partnerAccount.blur} position={partnerAccount.position} />
            ) : null}
            <DashboardPrefetch />
            <TelegramMiniAppBridge />
            {isPlatformArtist ? null : <DashboardVerificationStatusModal initialStatus={contractStatus} />}
            {isPlatformArtist ? null : <LuckyWheelPopup />}
            <DashboardTopbar
              userName={userName}
              userEmail={userEmail}
              planLabel={planLabel}
              balanceLabel={balanceLabel}
              aiTokenBalanceLabel={aiTokenBalanceLabel}
              hasSubscription={hasSubscription}
              subscriptionEndsAt={subscriptionOverview.endsAt}
              contractStatus={contractStatus}
              partnerBrandName={partnerAccount?.brandName ?? platformPartner?.brandName ?? null}
              platformArtist={isPlatformArtist}
            />
            {isPlatformArtist ? null : (
              <ReportsToConfirmBanner
                count={reportsToConfirm.count}
                amount={reportsToConfirm.amount}
                quarterLabels={reportsToConfirm.quarterLabels}
              />
            )}
            <HolidayModerationBanner />
            {children}
          </div>
        </div>
      </div>
      {isPlatformArtist ? null : <ArtistAssistant />}
    </div>
    </ModerationCalendarProvider>
    </CabinetAccountProvider>
  );
}
