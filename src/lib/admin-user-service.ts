import { z } from "zod";
import type { PrismaClient, subscribe_level } from "@prisma/client";
import { resolveStoredFileUrl } from "@/lib/s3";
import { hasUserAiTokenBalanceColumn } from "@/lib/ai-token-balance-column";
import { getAiTokenBalance, getUserAiPendingTokenBalance } from "@/lib/ai-token-service";
import { getUserBalanceTotals } from "@/lib/finance-service";
import { getReleaseLifecycleStatus, shouldTreatReleaseAsApproved } from "@/lib/release-counts";
import { getReleasePaymentUsageFromRoles } from "@/lib/release-quota";
import { isMergedResubmissionCopy, loadReleaseDecisionDates, readReleaseTimeline } from "@/lib/release-timeline";

export type AdminUserAccountStatus = "ACTIVE" | "INACTIVE";

export interface AdminUserTableItem {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: "USER" | "ADMIN";
  createdAt: string;
  subscriptionPlan: subscribe_level | null;
  subscriptionStatus: string | null;
  accountStatus: AdminUserAccountStatus;
  balance: number;
  aiTokenBalance: number;
  pendingAiTokenBalance: number;
  releaseCount: number;
}

export interface AdminUsersListResult {
  items: AdminUserTableItem[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

interface AdminUserCandidate {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: "USER" | "ADMIN";
  createdAt: string;
  subscriptionPlan: subscribe_level | null;
  subscriptionStatus: string | null;
  accountStatus: AdminUserAccountStatus;
  storedBalance: number;
  aiTokenBalance: number | null;
  releaseCount: number;
  resolvedBalance?: number;
}

export interface AdminUserRelease {
  id: string;
  title: string;
  status: string;
  /** Planned release date (date only). */
  releaseDate: string;
  /** Real moments, ISO; null when nothing was recorded. */
  createdAt: string | null;
  updatedAt: string | null;
  moderationStartedAt: string | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  /** Admin-only: what covered the release (subscription slot, payment, free single...). */
  paymentBasis: AdminReleasePaymentBasis;
}

export interface AdminReleasePaymentBasis {
  kind: "subscription" | "paid" | "free_first_release" | "referral_bonus" | "partner_code" | "unpaid" | "draft";
  label: string;
}

/** Admin-only label of what covered a release, e.g. «Подписка PRO · 4 из 6». */
export function describeAdminReleasePaymentBasis(release: {
  confirmed: boolean | null;
  status?: string | null;
  roles: unknown;
}): AdminReleasePaymentBasis {
  const usage = getReleasePaymentUsageFromRoles(release.roles);
  if (usage?.type === "subscription") {
    const plan = usage.plan ? ` ${usage.plan}` : "";
    const used = usage.releasesUsedAfterSubmit;
    const slot =
      typeof used === "number"
        ? usage.releasesLimit == null
          ? ` · ${used}-й, без лимита`
          : ` · ${used} из ${usage.releasesLimit}`
        : "";
    return { kind: "subscription", label: `Подписка${plan}${slot}` };
  }
  if (usage?.type === "free_first_release") return { kind: "free_first_release", label: "Бесплатный сингл" };
  if (usage?.type === "referral_bonus") return { kind: "referral_bonus", label: "Бонус за друзей" };
  if (usage?.type === "partner_code") {
    return { kind: "partner_code", label: usage.partnerCode ? `Партнёрский код ${usage.partnerCode}` : "Партнёрский код" };
  }
  if (usage?.type === "standalone_payment") {
    if (release.confirmed) return { kind: "paid", label: "Оплачен отдельно" };
  }
  if (release.confirmed) return { kind: "paid", label: "Оплачен" };
  if (getReleaseLifecycleStatus(release.status as never, release.roles) === "draft") return { kind: "draft", label: "Черновик" };
  return { kind: "unpaid", label: "Не оплачен" };
}

export interface AdminUserProfileDetails {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: "USER" | "ADMIN";
  createdAt: string;
  updatedAt: string;
  accountStatus: AdminUserAccountStatus;
  subscriptionPlan: subscribe_level | null;
  subscriptionStatus: string | null;
  balance: number;
  aiTokenBalance: number;
  pendingAiTokenBalance: number;
  releaseCount: number;
}

export const adminUsersListQuerySchema = z.object({
  q: z.string().trim().optional(),
  subscription: z.enum(["standard", "professional", "premium", "enterprise"]).optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "ACTIVE_ONLY", "INACTIVE_ONLY"]).optional(),
  sortBy: z.enum(["createdAt", "balance", "releaseCount"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20)
});

export const adminUserReleasesQuerySchema = z.object({
  status: z.enum(["moderating", "approved", "rejected"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20)
});

export function canManageUsers(role: string | null | undefined): boolean {
  return role === "ADMIN";
}

function includesQuery(user: { id: string; name: string; email: string }, query: string): boolean {
  const q = query.toLowerCase();
  return (
    user.id.toLowerCase().includes(q) ||
    user.name.toLowerCase().includes(q) ||
    user.email.toLowerCase().includes(q)
  );
}

function mapAccountStatus(isSubscribed: boolean | null | undefined): AdminUserAccountStatus {
  return isSubscribed ? "ACTIVE" : "INACTIVE";
}

function looksLikeOnlyExtension(value: string): boolean {
  return /^[a-z0-9]{2,8}$/iu.test(value.trim().replace(/^\./u, ""));
}

function resolveUserAvatarUrl(userId: string, avatar: string | null): string | null {
  const rawAvatar = avatar?.trim();
  if (!rawAvatar) return null;

  if (looksLikeOnlyExtension(rawAvatar)) {
    const extension = rawAvatar.replace(/^\./u, "");
    return resolveStoredFileUrl({ storageKey: `avatars/${userId}.${extension}` });
  }

  const resolved = resolveStoredFileUrl({ url: rawAvatar, storageKey: null });
  if (resolved) return resolved;
  if (/^https?:\/\/s3\.icecreammusic\.net\//iu.test(rawAvatar)) return null;
  return rawAvatar;
}

function canCalculateUserFinanceBalance(prisma: PrismaClient): boolean {
  const client = prisma as unknown as Record<string, unknown>;
  return Boolean(client.financeReport && client.transaction && client.payouts);
}

async function getDisplayedUserBalance(
  prisma: PrismaClient,
  userId: string,
  storedBalance: number
): Promise<number> {
  // `user.balance` is a legacy cache and can stay stale after an import rollback.
  // The cabinet derives this value from live reports, payouts, and settlements.
  if (!canCalculateUserFinanceBalance(prisma)) return storedBalance;

  try {
    return (await getUserBalanceTotals(prisma, userId)).availableToWithdraw;
  } catch {
    // Legacy test adapters and partially migrated databases may not expose finance delegates.
    return storedBalance;
  }
}

/**
 * Old avatars stored inline as base64 (up to 2.5 MB) are served by /api/admin/users/[id]/avatar,
 * so a page of users or a user card never carries them inside the page itself.
 */
function adminAvatarUrl(userId: string, avatar: string | null): string | null {
  if (avatar?.trimStart().startsWith("data:")) return `/api/admin/users/${encodeURIComponent(userId)}/avatar`;
  return resolveUserAvatarUrl(userId, avatar);
}

export async function listAdminUsers(
  prisma: PrismaClient,
  params: z.infer<typeof adminUsersListQuerySchema>
): Promise<AdminUsersListResult> {
  const hasAiTokenBalanceColumn = await hasUserAiTokenBalanceColumn(prisma);
  const baseUsers = await prisma.user.findMany({
    select: hasAiTokenBalanceColumn
      ? {
          id: true,
          name: true,
          email: true,
          isAdmin: true,
          isSubscribed: true,
          subscribeLevel: true,
          balance: true,
          aiTokenBalance: true,
          emailVerified: true,
          _count: {
            select: {
              release: true
            }
          }
        }
      : {
          id: true,
          name: true,
          email: true,
          isAdmin: true,
          isSubscribed: true,
          subscribeLevel: true,
          balance: true,
          emailVerified: true,
          _count: {
            select: {
              release: true
            }
          }
        }
  });

  const candidates: AdminUserCandidate[] =
    baseUsers
      .filter((user) => !user.isAdmin)
      .map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        avatarUrl: null,
        role: user.isAdmin ? "ADMIN" : "USER",
        createdAt: (user.emailVerified ?? new Date(0)).toISOString(),
        subscriptionPlan: user.subscribeLevel,
        subscriptionStatus: user.isSubscribed ? "active" : null,
        accountStatus: mapAccountStatus(user.isSubscribed),
        storedBalance: Number(user.balance ?? 0),
        aiTokenBalance: hasAiTokenBalanceColumn
          ? Number(("aiTokenBalance" in user ? user.aiTokenBalance : 0) ?? 0)
          : null,
        releaseCount: user._count.release
      }));

  let itemsSorted = candidates;

  if (params.q) itemsSorted = itemsSorted.filter((item) => includesQuery(item, params.q ?? ""));
  if (params.subscription) itemsSorted = itemsSorted.filter((item) => item.subscriptionPlan === params.subscription);
  if (params.status === "ACTIVE" || params.status === "ACTIVE_ONLY") {
    itemsSorted = itemsSorted.filter((item) => item.accountStatus === "ACTIVE");
  }
  if (params.status === "INACTIVE" || params.status === "INACTIVE_ONLY") {
    itemsSorted = itemsSorted.filter((item) => item.accountStatus === "INACTIVE");
  }

  const direction = params.sortOrder === "asc" ? 1 : -1;
  if (params.sortBy === "balance") {
    itemsSorted = await Promise.all(
      itemsSorted.map(async (item) => ({
        ...item,
        resolvedBalance: await getDisplayedUserBalance(prisma, item.id, item.storedBalance)
      }))
    );
  }
  itemsSorted.sort((a, b) => {
    if (params.sortBy === "balance") {
      return ((a.resolvedBalance ?? a.storedBalance) - (b.resolvedBalance ?? b.storedBalance)) * direction;
    }
    if (params.sortBy === "releaseCount") return (a.releaseCount - b.releaseCount) * direction;
    const da = new Date(a.createdAt).getTime();
    const db = new Date(b.createdAt).getTime();
    return (da - db) * direction;
  });

  const total = itemsSorted.length;
  const totalPages = Math.max(1, Math.ceil(total / params.perPage));
  const page = Math.min(params.page, totalPages);
  const start = (page - 1) * params.perPage;

  // Avatars only for the page shown: a few old ones are stored inline as base64 (up to 2.5 MB each),
  // so reading the column for every user made each list load pull megabytes from the database.
  const pageSlice = itemsSorted.slice(start, start + params.perPage);
  const avatarRows = pageSlice.length
    ? await prisma.user.findMany({
        where: { id: { in: pageSlice.map((item) => item.id) } },
        select: { id: true, avatar: true }
      })
    : [];
  const avatarById = new Map(avatarRows.map((row) => [row.id, adminAvatarUrl(row.id, row.avatar)]));

  const pageItems = await Promise.all(
    pageSlice.map(async (item) => {
      const [balance, pendingAiTokenBalance] = await Promise.all([
        item.resolvedBalance ?? getDisplayedUserBalance(prisma, item.id, item.storedBalance),
        getUserAiPendingTokenBalance(prisma, item.id)
      ]);
      const aiTokenBalance = item.aiTokenBalance ?? await getAiTokenBalance(prisma, item.id);

      return {
        ...item,
        avatarUrl: avatarById.get(item.id) ?? null,
        balance,
        aiTokenBalance,
        pendingAiTokenBalance
      } satisfies AdminUserTableItem;
    })
  );

  return {
    items: pageItems,
    page,
    perPage: params.perPage,
    total,
    totalPages
  };
}

export async function getAdminUserProfileDetails(
  prisma: PrismaClient,
  userId: string
): Promise<AdminUserProfileDetails | null> {
  const hasAiTokenBalanceColumn = await hasUserAiTokenBalanceColumn(prisma);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: hasAiTokenBalanceColumn
      ? {
          id: true,
          name: true,
          email: true,
          avatar: true,
          isAdmin: true,
          isSubscribed: true,
          subscribeLevel: true,
          balance: true,
          aiTokenBalance: true,
          emailVerified: true,
          _count: {
            select: {
              release: true
            }
          }
        }
      : {
          id: true,
          name: true,
          email: true,
          avatar: true,
          isAdmin: true,
          isSubscribed: true,
          subscribeLevel: true,
          balance: true,
          emailVerified: true,
          _count: {
            select: {
              release: true
            }
          }
        }
  });

  if (!user) return null;

  const aiTokenBalance = hasAiTokenBalanceColumn
    ? Number(("aiTokenBalance" in user ? user.aiTokenBalance : 0) ?? 0)
    : await getAiTokenBalance(prisma, user.id);
  const [pendingAiTokenBalance, balance] = await Promise.all([
    getUserAiPendingTokenBalance(prisma, user.id),
    getDisplayedUserBalance(prisma, user.id, Number(user.balance ?? 0))
  ]);

  const createdAt = user.emailVerified ?? new Date(0);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarUrl: adminAvatarUrl(user.id, user.avatar),
    role: user.isAdmin ? "ADMIN" : "USER",
    createdAt: createdAt.toISOString(),
    updatedAt: createdAt.toISOString(),
    accountStatus: mapAccountStatus(user.isSubscribed),
    subscriptionPlan: user.subscribeLevel,
    subscriptionStatus: user.isSubscribed ? "active" : null,
    balance,
    aiTokenBalance,
    pendingAiTokenBalance,
    releaseCount: user._count.release
  };
}

export async function listUserReleasesForAdmin(
  prisma: PrismaClient,
  userId: string,
  params: z.infer<typeof adminUserReleasesQuerySchema>
): Promise<{ items: AdminUserRelease[]; page: number; perPage: number; total: number; totalPages: number }> {
  const where = {
    userId,
    ...(params.status ? { status: params.status } : {})
  };

  // An artist has few releases: load them all so merged resubmission copies can be left out
  // before paging (they live on as the original release and would show up as duplicates).
  const all = (
    await prisma.release.findMany({
      where,
      orderBy: { date: "desc" },
      select: {
        id: true,
        title: true,
        status: true,
        confirmed: true,
        upc: true,
        date: true,
        roles: true,
        moderationStartedAt: true
      }
    })
  ).filter((release) => !isMergedResubmissionCopy(release.roles));

  const total = all.length;
  const releases = all.slice((params.page - 1) * params.perPage, params.page * params.perPage);
  const decisions = await loadReleaseDecisionDates(
    prisma,
    releases.map((release) => release.id)
  );
  const iso = (value: Date | null) => (value ? value.toISOString() : null);

  const totalPages = Math.max(1, Math.ceil(total / params.perPage));
  return {
    items: releases.map((release) => {
      const timeline = readReleaseTimeline(release.roles, {
        moderationStartedAt: release.moderationStartedAt,
        decisions: decisions.get(release.id)
      });
      const accepted = shouldTreatReleaseAsApproved({
        status: release.status,
        confirmed: release.confirmed,
        upc: release.upc,
        roles: release.roles
      });
      return {
        id: release.id,
        title: release.title,
        status: accepted ? "approved" : release.status,
        releaseDate: release.date.toISOString(),
        createdAt: iso(timeline.createdAt),
        updatedAt: iso(timeline.updatedAt),
        moderationStartedAt: iso(timeline.submittedAt),
        approvedAt: accepted ? iso(timeline.approvedAt) : null,
        rejectedAt: release.status === "rejected" ? iso(timeline.rejectedAt ?? timeline.changesRequestedAt) : null,
        paymentBasis: describeAdminReleasePaymentBasis(release)
      };
    }),
    page: params.page,
    perPage: params.perPage,
    total,
    totalPages
  };
}
