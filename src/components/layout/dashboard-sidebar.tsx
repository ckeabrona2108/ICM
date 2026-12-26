"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import * as React from "react";
import {
  AlertCircle,
  Disc3,
  BarChart3,
  Bell,
  Bookmark,
  Briefcase,
  ChevronDown,
  Clapperboard,
  Code2,
  CreditCard,
  ExternalLink,
  Gift,
  Handshake,
  Headphones,
  Headset,
  HelpCircle,
  Inbox,
  MessagesSquare,
  LayoutDashboard,
  ListMusic,
  LogOut,
  Mic2,
  Music2,
  Newspaper,
  Package,
  PanelLeftClose,
  Plug,
  Plus,
  Rocket,
  Sparkles,
  Trophy,
  Store,
  Globe,
  UserRound,
  Wallet,
  CalendarDays,
  Link2,
  LineChart,
  Users,
  Palette,
  Settings2,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";

import type { ContractStatusPayload } from "@/lib/contract-verification-shared";
import { COLLAB_MARKET_ENABLED } from "@/lib/feature-flags";
import { PartnerLogo } from "@/components/ui/partner-logo";
import { cn } from "@/lib/utils";
import { useCurrentUser } from "@/components/user/user-provider";
import { VerificationAccessModal } from "@/components/verification/verification-access-modal";
import { isPartnerHiddenPath } from "@/lib/partner-cabinet-scope";
import { isPlatformArtistHiddenPath, PLATFORM_ARTIST_HOME_PATH } from "@/lib/partner-platform-scope";

function RobotStickerIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("block", className)}
    >
      <path d="M12 4.25v2.1" />
      <path d="M9.25 6.35h5.5a3.7 3.7 0 0 1 3.7 3.7v4.9a3.7 3.7 0 0 1-3.7 3.7h-5.5a3.7 3.7 0 0 1-3.7-3.7v-4.9a3.7 3.7 0 0 1 3.7-3.7Z" />
      <path d="M8 18.65v1.35" />
      <path d="M16 18.65v1.35" />
      <path d="M5.55 10.1H4.1" />
      <path d="M19.9 10.1h-1.45" />
      <circle cx="9.75" cy="11.95" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="14.25" cy="11.95" r="0.9" fill="currentColor" stroke="none" />
      <path d="M9.4 15.05c.7.55 1.55.82 2.6.82s1.9-.27 2.6-.82" />
    </svg>
  );
}

interface NavLeaf {
  type: "leaf";
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  badgeTone?: "soon";
  count?: number;
  countTone?: "default" | "brand" | "warning" | "info" | "danger";
  unavailable?: boolean;
}

interface NavChild {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Starts something new instead of opening a list: drawn with its icon in the count's place. */
  action?: boolean;
  badge?: string;
  badgeTone?: "soon";
  unavailable?: boolean;
  count?: number;
  countTone?: "default" | "brand" | "warning" | "info" | "danger";
}

interface NavGroup {
  type: "group";
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  defaultOpen?: boolean;
  children: NavChild[];
}

/** A small heading over a block of the menu, used to split the partner menu into sections. */
interface NavSection {
  type: "section";
  id: string;
  label: string;
}

type NavItem = NavLeaf | NavGroup | NavSection;

function buildNav(
  counts: {
    totalReleases: number;
    draftsCount: number;
    moderationCount: number;
    changesCount: number;
    supportUnreadCount: number;
    aiEnabled: boolean;
  },
  isPartner = false,
  partnerShowcaseEnabled = false,
  partnerRequestsEnabled = false,
  partnerAnalyticsEnabled = false,
  partnerWorkspaceEnabled = false,
  partnerStudioAvailable = true,
  legacyEnabled = false,
  platformArtist = false
): NavItem[] {
  const base: NavItem[] = [
    { type: "leaf", href: "/dashboard", label: "Обзор", icon: LayoutDashboard },
    ...(legacyEnabled ? [{
      type: "leaf" as const,
      href: isPartner ? "/dashboard/partner/legacy" : "/dashboard/career",
      label: isPartner ? "Карьера партнёра" : "Моя карьера",
      icon: Trophy
    }] : []),
    ...(isPartner
      ? [
          { type: "leaf" as const, href: "/dashboard/partner", label: partnerShowcaseEnabled ? "Кабинет партнёра" : "Главная партнёра", icon: Handshake },
          { type: "leaf" as const, href: "/dashboard/partner/connect", label: "Чаты с клиентами", icon: MessagesSquare },
          { type: "leaf" as const, href: "/dashboard/partner/settings", label: "Настройки", icon: Settings2 },
          ...(partnerShowcaseEnabled
            ? [
                { type: "leaf" as const, href: "/dashboard/partner/showcase", label: "Витрина и услуги", icon: Globe },
                // Beats with their files and licences: they show on the showcase at once, without a new review.
                { type: "leaf" as const, href: "/dashboard/partner/beats", label: "Мои биты", icon: Disc3 },
                // Logo and background of the cabinet: the same fields the admin can set, now in the partner's own hands.
                { type: "leaf" as const, href: "/dashboard/partner/appearance", label: "Оформление", icon: Palette },
                ...(partnerRequestsEnabled ? [{ type: "leaf" as const, href: "/dashboard/partner/requests", label: "Заявки", icon: Inbox }] : []),
                ...(partnerWorkspaceEnabled ? [{ type: "leaf" as const, href: "/dashboard/projects", label: "Проекты", icon: Briefcase }] : []),
                ...(partnerAnalyticsEnabled ? [{ type: "leaf" as const, href: "/dashboard/partner/analytics", label: "Аналитика витрины", icon: LineChart }] : [])
              ]
            : []),
          ...(!partnerShowcaseEnabled || partnerStudioAvailable
            ? [{ type: "leaf" as const, href: "/dashboard/studio", label: partnerShowcaseEnabled ? "Моя студия" : "Студия", icon: Headphones }]
            : []),
          ...(partnerShowcaseEnabled
            ? [{
                type: "group" as const, id: "partner-label", label: "Лейбл", icon: Users,
                children: [
                  { href: "/dashboard/partner/artists", label: "Артисты", icon: Users },
                  { href: "/dashboard/partner/calendar", label: "Календарь релизов", icon: CalendarDays },
                  { href: "/dashboard/partner/links", label: "Ссылки лейбла", icon: Link2 }
                ]
              }]
            : [
                { type: "leaf" as const, href: "/dashboard/partner/artists", label: "Артисты", icon: Users },
                { type: "leaf" as const, href: "/dashboard/partner/calendar", label: "Календарь релизов", icon: CalendarDays },
                { type: "leaf" as const, href: "/dashboard/partner/links", label: "Ссылки лейбла", icon: Link2 }
              ])
        ]
      : []),
    ...(partnerWorkspaceEnabled && isPartner && !partnerShowcaseEnabled
      ? [{ type: "leaf" as const, href: "/dashboard/projects", label: "Рабочие проекты", icon: Briefcase }]
      : []),
    { type: "leaf", href: "/dashboard/news", label: "Новости", icon: Bell },
    {
      type: "group",
      id: "music",
      label: isPartner && partnerShowcaseEnabled ? "Дистрибуция" : "Ваша музыка",
      icon: Music2,
      children: [
        { href: "/dashboard/releases/new", label: "Новый релиз", icon: Plus, action: true },
        {
          href: "/dashboard/releases",
          label: "Все релизы",
          icon: Package,
          count: counts.totalReleases,
          countTone: "brand"
        },
        {
          href: "/dashboard/drafts",
          label: "Черновики",
          icon: Package,
          count: counts.draftsCount,
          countTone: "warning"
        },
        {
          href: "/dashboard/moderation",
          label: "Модерация",
          icon: Package,
          count: counts.moderationCount,
          countTone: "info"
        },
        {
          href: "/dashboard/changes-required",
          label: "Требуются изменения",
          icon: Package,
          count: counts.changesCount,
          countTone: "danger"
        }
      ]
    },
    {
      type: "leaf",
      href: "/dashboard/statistics",
      label: isPartner && partnerShowcaseEnabled ? "Статистика релизов" : "Аналитика",
      icon: BarChart3
    },
    {
      type: "leaf",
      href: "/dashboard/promo",
      label: "Промо",
      icon: Rocket
    },
    ...(COLLAB_MARKET_ENABLED
      ? ([
          {
            type: "leaf",
            href: "/dashboard/community",
            label: "Коллабы",
            icon: UserRound
          },
          {
            type: "leaf",
            href: "/dashboard/community?view=collaborations&tab=favorites",
            label: "Избранное",
            icon: Bookmark
          }
        ] satisfies NavItem[])
      : []),
    {
      type: "leaf",
      href: "/dashboard/smart-links",
      label: "Смарт-ссылки",
      icon: ExternalLink
    },
    {
      type: "leaf",
      href: "/dashboard/playlists",
      label: "Плейлисты",
      icon: Music2
    },
    { type: "leaf", href: "/dashboard/karaoke", label: "Караоке (TTML)", icon: Mic2 },
    { type: "leaf", href: "/dashboard/faq", label: "FAQ", icon: HelpCircle },
    {
      type: "leaf",
      href: "/dashboard/plugins",
      label: "Плагины GLAZE",
      icon: Store
    },
    { type: "leaf", href: "/dashboard/finance", label: "Кошелёк", icon: Wallet },
    { type: "leaf", href: "/dashboard/profile", label: "Профиль", icon: UserRound },
    {
      type: "leaf",
      href: "/dashboard/support",
      label: "Поддержка",
      icon: Headset,
      count: counts.supportUnreadCount,
      countTone: "danger"
    },
    ...(isPartner
      ? [{ type: "leaf" as const, href: "/dashboard/partner/api", label: "API и White Label", icon: Code2 }]
      : []),
    { type: "leaf", href: "/dashboard/subscription", label: "Тарифы", icon: CreditCard },
    { type: "leaf", href: "/dashboard/referrals", label: "Пригласить друга", icon: Gift }
  ];

  base.splice(3, 0, {
    type: "group",
    id: "ai",
    label: "AI",
    icon: RobotStickerIcon,
    children: [
      { href: "/dashboard/ai-studio", label: "AI Студия", icon: RobotStickerIcon },
      { href: "/dashboard/video-snippets", label: "Видео-сниппеты", icon: RobotStickerIcon }
      // AI-артисты, TextBook, Workspace and TikTok Boost stay out of the menu until they launch.
    ]
  });

  if (platformArtist) {
    // An artist of a partner platform: the label page first, our products and money hidden.
    const visible = base.flatMap((item): NavItem[] => {
      if (item.type === "section") return [item];
      if (item.type === "leaf") return isPlatformArtistHiddenPath(item.href) ? [] : [item];
      const children = item.children.filter((child) => !isPlatformArtistHiddenPath(child.href));
      return children.length ? [{ ...item, children }] : [];
    });
    return [
      { type: "leaf" as const, href: PLATFORM_ARTIST_HOME_PATH, label: "Главная", icon: Handshake },
      { type: "leaf" as const, href: "/dashboard/label/chat", label: "Чат с лейблом", icon: MessagesSquare },
      ...artistSections(visible)
    ];
  }
  if (!isPartner) return artistSections(base);
  // A partner cabinet drops AI, plugins, tariffs and referrals; a group with nothing left goes too.
  const visible = base.flatMap((item): NavItem[] => {
    if (item.type === "section") return [item];
    if (item.type === "leaf") return isPartnerHiddenPath(item.href) ? [] : [item];
    const children = item.children.filter((child) => !isPartnerHiddenPath(child.href));
    return children.length ? [{ ...item, children }] : [];
  });
  const key = (item: NavItem) => (item.type === "leaf" ? item.href : `${item.type}:${item.id}`);
  if (partnerShowcaseEnabled) return partnerSections(visible, key);
  // A partner's menu leads with the label's own work: news, music, studio, AI, then everything else as usual.
  const rank = (item: NavItem) => PARTNER_NAV_ORDER.indexOf(key(item));
  const leading = visible.filter((item) => rank(item) >= 0).sort((a, b) => rank(a) - rank(b));
  return [...leading, ...visible.filter((item) => rank(item) < 0)];
}

/**
 * The partner menu in a few named blocks that fold up: home and news on top, then the studio and
 * showcase, work with clients, distribution (AI tools included), the label, and the account last.
 * FAQ and the rest go to «Ещё».
 */
const PARTNER_SECTIONS: Array<{ id: string; label: string; keys: string[]; labels?: Record<string, string> }> = [
  // No title: the home page and news stay on top, always visible.
  { id: "home", label: "", keys: ["/dashboard/partner", "/dashboard/news"], labels: { "/dashboard/partner": "Главная" } },
  {
    id: "showcase", label: "Студия и витрина",
    keys: ["/dashboard/partner/showcase", "/dashboard/partner/beats", "/dashboard/studio", "/dashboard/partner/appearance", "/dashboard/partner/analytics"],
    labels: { "/dashboard/partner/showcase": "Витрина и услуги", "/dashboard/partner/analytics": "Просмотры и заявки" }
  },
  {
    id: "clients", label: "Работа с клиентами",
    keys: ["/dashboard/partner/requests", "/dashboard/partner/connect", "/dashboard/projects"],
    labels: { "/dashboard/partner/connect": "Чаты с клиентами" }
  },
  {
    id: "distribution", label: "Дистрибуция",
    keys: ["group:music", "/dashboard/statistics", "/dashboard/promo", "/dashboard/smart-links", "/dashboard/playlists", "/dashboard/karaoke", "group:ai"],
    labels: { "group:music": "Релизы" }
  },
  { id: "label", label: "Лейбл", keys: ["/dashboard/partner/artists", "/dashboard/partner/calendar", "/dashboard/partner/links"] },
  {
    id: "account", label: "Аккаунт и настройки",
    keys: ["/dashboard/partner/settings", "/dashboard/partner/legacy", "/dashboard/finance", "/dashboard/profile", "/dashboard/support"],
    labels: { "/dashboard/partner/settings": "Настройки партнёра" }
  }
];

function partnerSections(visible: NavItem[], key: (item: NavItem) => string): NavItem[] {
  // The label's pages come as one group from buildNav; here they are shown as plain rows of their block.
  const items = visible.flatMap((item): NavItem[] => item.type === "group" && item.id === "partner-label"
    ? item.children.map((child) => ({ type: "leaf" as const, ...child }))
    : [item]);
  const byKey = new Map(items.map((item) => [key(item), item]));
  const used = new Set<string>();
  const result: NavItem[] = [];
  for (const section of PARTNER_SECTIONS) {
    const rows = section.keys.flatMap((name) => {
      const item = byKey.get(name);
      if (!item || used.has(name)) return [];
      used.add(name);
      const label = section.labels?.[name];
      return [label ? { ...item, label } as NavItem : item];
    });
    if (!rows.length) continue;
    if (section.label) result.push({ type: "section", id: section.id, label: section.label });
    result.push(...rows);
  }
  const rest = items.filter((item) => item.type !== "section" && !used.has(key(item)));
  if (rest.length) result.push({ type: "section", id: "more", label: "Ещё" }, ...rest);
  return result;
}

/** The artist menu: daily work first, then promotion, tools and the account. Nothing is dropped, only grouped. */
function artistSections(items: NavItem[]): NavItem[] {
  const key = (item: NavItem) => (item.type === "leaf" ? item.href : `${item.type}:${item.id}`);
  const ai = items.find((item): item is NavGroup => item.type === "group" && item.id === "ai");
  const ready = (ai?.children ?? []).filter((child) => child.badge !== "Скоро");
  const soon = (ai?.children ?? []).filter((child) => child.badge === "Скоро");
  const icons: Record<string, NavLeaf["icon"]> = {
    "/dashboard/ai-studio": Sparkles,
    "/dashboard/video-snippets": Clapperboard,
    "/dashboard/playlists": ListMusic,
    "/dashboard/plugins": Plug,
    "/dashboard/news": Newspaper
  };
  const pool = new Map<string, NavItem>();
  for (const item of items) {
    if (item === ai) continue;
    if (item.type === "group" && item.id === "music") {
      pool.set(key(item), { ...item, icon: Disc3, defaultOpen: true });
    } else pool.set(key(item), item);
  }
  for (const child of ready) pool.set(child.href, { type: "leaf", ...child });
  const blocks: Array<{ id: string; label?: string; keys: string[] }> = [
    { id: "main", keys: ["/dashboard", "group:music", "/dashboard/statistics", "/dashboard/finance", "/dashboard/career"] },
    { id: "promotion", label: "Продвижение", keys: ["/dashboard/promo", "/dashboard/smart-links", "/dashboard/playlists", "/dashboard/community", "/dashboard/community?view=collaborations&tab=favorites"] },
    { id: "tools", label: "Инструменты", keys: ["/dashboard/ai-studio", "/dashboard/video-snippets", "/dashboard/karaoke", "/dashboard/plugins"] },
    { id: "account", label: "Аккаунт", keys: ["/dashboard/news", "/dashboard/profile", "/dashboard/subscription", "/dashboard/referrals", "/dashboard/support", "/dashboard/faq"] }
  ];
  const result: NavItem[] = [];
  for (const block of blocks) {
    if (block.label && block.keys.some((name) => pool.has(name))) result.push({ type: "section", id: block.id, label: block.label });
    for (const name of block.keys) {
      const item = pool.get(name);
      if (!item) continue;
      pool.delete(name);
      result.push(item.type === "leaf" && icons[item.href] ? { ...item, icon: icons[item.href] } : item);
    }
    if (block.id === "tools" && soon.length) {
      result.push({ type: "group", id: "ai-soon", label: "Скоро в AI", icon: RobotStickerIcon, children: soon });
    }
  }
  return [...result, ...pool.values()];
}

const PARTNER_NAV_ORDER = [
  "/dashboard/partner",
  "/dashboard/partner/legacy",
  "/dashboard/partner/showcase",
  "/dashboard/partner/beats",
  "/dashboard/partner/requests",
  "/dashboard/partner/connect",
  "/dashboard/projects",
  "/dashboard/partner/analytics",
  "/dashboard/studio",
  "group:partner-label",
  "/dashboard/partner/artists",
  "/dashboard/partner/calendar",
  "/dashboard/partner/links",
  "/dashboard/news",
  "group:music",
  "group:ai"
];

const SIDEBAR_CLOSED_SECTIONS_KEY = "icm:sidebar:closed-sections";

/** Leaves that own their sub-pages, so the menu stays lit inside them. */
const SECTION_LEAVES = new Set(["/dashboard/projects", "/dashboard/partner/showcase", "/dashboard/partner/requests", "/dashboard/partner/connect"]);

/** Name, logo and colour of the partner account the cabinet belongs to. */
export interface DashboardPartnerBrand {
  brandName: string;
  logoUrl: string | null;
  accentColor: string;
}

export function DashboardSidebar({
  counts,
  contractStatus,
  partner = null,
  partnerShowcaseEnabled = false,
  partnerRequestsEnabled = false,
  partnerAnalyticsEnabled = false,
  partnerWorkspaceEnabled = false,
  partnerStudioAvailable = true,
  legacyEnabled = false,
  platformArtist = false
}: {
  partner?: DashboardPartnerBrand | null;
  /** An artist of a partner platform: the partner's brand on top, a trimmed menu. */
  platformArtist?: boolean;
  partnerShowcaseEnabled?: boolean;
  partnerRequestsEnabled?: boolean;
  partnerAnalyticsEnabled?: boolean;
  partnerWorkspaceEnabled?: boolean;
  partnerStudioAvailable?: boolean;
  legacyEnabled?: boolean;
  counts: {
    totalReleases: number;
    draftsCount: number;
    moderationCount: number;
    changesCount: number;
    aiEnabled: boolean;
  };
  contractStatus: ContractStatusPayload;
}) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { user } = useCurrentUser();
  const effectiveVerification =
    contractStatus.status === "update_required" ? contractStatus : user?.verification ?? contractStatus;
  const [optimisticPath, setOptimisticPath] = React.useState<string | null>(null);
  const [liveCounts, setLiveCounts] = React.useState({
    ...counts,
    supportUnreadCount: 0,
    aiEnabled: counts.aiEnabled
  });
  const [verificationModalOpen, setVerificationModalOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [unavailableToast, setUnavailableToast] = React.useState<string | null>(null);
  const unavailableToastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const nav = React.useMemo(
    () => buildNav(liveCounts, Boolean(partner) && !platformArtist, partnerShowcaseEnabled, partnerRequestsEnabled, partnerAnalyticsEnabled, partnerWorkspaceEnabled, partnerStudioAvailable, legacyEnabled, platformArtist),
    [liveCounts, partner, partnerShowcaseEnabled, partnerRequestsEnabled, partnerAnalyticsEnabled, partnerWorkspaceEnabled, partnerStudioAvailable, legacyEnabled, platformArtist]
  );
  const openPath = optimisticPath ?? pathname;
  // The transfer has no item of its own: it is opened from «Все релизы», so that one stays lit.
  const activePath = openPath.startsWith("/dashboard/catalog-transfer") ? "/dashboard/releases" : openPath;
  const handleLogout = React.useCallback(async () => {
    try {
      await signOut({ redirect: false });
    } finally {
      // Navigation is explicit so a failed redirect response cannot leave a stale dashboard visible.
      window.location.assign("/login");
    }
  }, []);

  const loadReleaseCounts = React.useCallback(async () => {
    try {
      const load = async () => {
        const response = await fetch("/api/releases/counts", { method: "GET", cache: "no-store" });
        if (!response.ok) return null;
        return (await response.json().catch(() => null)) as
          | {
              all?: number;
              draft?: number;
              moderation?: number;
              changes_required?: number;
            }
          | null;
      };
      const payload = await load();
      if (!payload) return;

      const all = Number(payload.all);
      const draft = Number(payload.draft);
      const moderation = Number(payload.moderation);
      const changesRequired = Number(payload.changes_required);

      if (
        !Number.isFinite(all) ||
        !Number.isFinite(draft) ||
        !Number.isFinite(moderation) ||
        !Number.isFinite(changesRequired)
      ) {
        return;
      }

      const totalReleases = Math.max(0, Math.floor(all));
      const draftsCount = Math.max(0, Math.floor(draft));
      const moderationCount = Math.max(0, Math.floor(moderation));
      const changesCount = Math.max(0, Math.floor(changesRequired));
      setLiveCounts((prev) => {
        if (
          prev.totalReleases === totalReleases &&
          prev.draftsCount === draftsCount &&
          prev.moderationCount === moderationCount &&
          prev.changesCount === changesCount
        ) {
          return prev;
        }
        return {
          ...prev,
          totalReleases,
          draftsCount,
          moderationCount,
          changesCount
        };
      });
    } catch {
      // ignore and retry on next refresh tick
    }
  }, []);

  React.useEffect(() => {
    setLiveCounts((prev) => ({ ...prev, ...counts }));
  }, [counts]);

  React.useEffect(() => {
    if (!optimisticPath) return;
    if (pathname === optimisticPath || pathname.startsWith(`${optimisticPath}/`)) {
      setOptimisticPath(null);
    }
  }, [optimisticPath, pathname]);

  React.useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    if (!mobileMenuOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen]);

  React.useEffect(() => {
    const onDraftsCount = (event: Event) => {
      const custom = event as CustomEvent<{ draftsCount?: number }>;
      const next = Number(custom.detail?.draftsCount);
      if (!Number.isFinite(next)) return;
      setLiveCounts((prev) => ({ ...prev, draftsCount: Math.max(0, Math.floor(next)) }));
      void loadReleaseCounts();
    };

    const onReleaseCountsRefresh = () => {
      void loadReleaseCounts();
    };

    const onSupportUnreadCount = (event: Event) => {
      const custom = event as CustomEvent<{ count?: number }>;
      const next = Number(custom.detail?.count);
      if (!Number.isFinite(next)) return;
      const unread = Math.max(0, Math.floor(next));
      setLiveCounts((prev) => {
        if (prev.supportUnreadCount === unread) return prev;
        return {
          ...prev,
          supportUnreadCount: unread
        };
      });
    };

    const onToggleMobileSidebar = () => {
      setMobileMenuOpen((prev) => !prev);
    };

    window.addEventListener("dashboard:drafts-count", onDraftsCount as EventListener);
    window.addEventListener(
      "dashboard:release-counts-refresh",
      onReleaseCountsRefresh as EventListener
    );
    window.addEventListener(
      "dashboard:support-unread-count",
      onSupportUnreadCount as EventListener
    );
    window.addEventListener(
      "dashboard:toggle-mobile-sidebar",
      onToggleMobileSidebar as EventListener
    );
    return () => {
      window.removeEventListener("dashboard:drafts-count", onDraftsCount as EventListener);
      window.removeEventListener(
        "dashboard:release-counts-refresh",
        onReleaseCountsRefresh as EventListener
      );
      window.removeEventListener(
        "dashboard:support-unread-count",
        onSupportUnreadCount as EventListener
      );
      window.removeEventListener(
        "dashboard:toggle-mobile-sidebar",
        onToggleMobileSidebar as EventListener
      );
    };
  }, [loadReleaseCounts]);

  React.useEffect(() => {
    let cancelled = false;
    const loadUnread = async () => {
      try {
        const response = await fetch("/api/support/unread-count", {
          method: "GET",
          cache: "no-store"
        });
        if (!response.ok) return;
        const payload = (await response.json().catch(() => null)) as
          | { count?: number }
          | { error?: string }
          | null;
        if (!payload || !("count" in payload) || typeof payload.count !== "number") return;
        if (cancelled) return;
        const next = Math.max(0, Math.floor(payload.count));
        setLiveCounts((prev) => {
          if (prev.supportUnreadCount === next) return prev;
          return { ...prev, supportUnreadCount: next };
        });
      } catch {
        // ignore and retry on next poll
      }
    };

    void loadUnread();
    const timer = setInterval(() => {
      void loadUnread();
    }, 45_000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  React.useEffect(() => {
    void loadReleaseCounts();
  }, [loadReleaseCounts]);

  React.useEffect(() => {
    const timer = setInterval(() => {
      void loadReleaseCounts();
    }, 45_000);
    return () => {
      clearInterval(timer);
    };
  }, [loadReleaseCounts]);

  React.useEffect(() => {
    return () => {
      if (unavailableToastTimerRef.current) {
        clearTimeout(unavailableToastTimerRef.current);
      }
    };
  }, []);

  const showUnavailableNotice = React.useCallback(() => {
    setUnavailableToast("Раздел временно недоступен");
    if (unavailableToastTimerRef.current) {
      clearTimeout(unavailableToastTimerRef.current);
    }
    unavailableToastTimerRef.current = setTimeout(() => {
      setUnavailableToast(null);
      unavailableToastTimerRef.current = null;
    }, 3000);
  }, []);

  const initialOpen = React.useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const item of nav) {
      if (item.type === "group") {
        map[item.id] = item.defaultOpen ?? false;
      }
    }
    return map;
  }, [nav]);

  const [open, setOpen] = React.useState<Record<string, boolean>>(initialOpen);

  const toggle = (id: string) => setOpen((state) => ({ ...state, [id]: !state[id] }));
  const requiresVerificationGate = React.useCallback(
    (href: string) => href === "/dashboard/releases/new" && !effectiveVerification.canCreateRelease,
    [effectiveVerification.canCreateRelease]
  );
  const prefetchHref = React.useCallback(
    (href: string) => {
      void router.prefetch(href);
    },
    [router]
  );
  const startNavigation = React.useCallback((href: string) => {
    setOptimisticPath(href);
    setMobileMenuOpen(false);
  }, []);
  const mobileNavItems = React.useMemo(
    () => platformArtist ? [
      { href: "/dashboard/label", label: "Главная", icon: LayoutDashboard },
      { href: "/dashboard/releases", label: "Релизы", icon: Package },
      { href: "/dashboard/label/chat", label: "Чат", icon: MessagesSquare },
      { href: "/dashboard/profile", label: "Профиль", icon: UserRound }
    ] : partner && partnerShowcaseEnabled ? [
      { href: "/dashboard/partner", label: "Главная", icon: LayoutDashboard },
      { href: "/dashboard/partner/showcase", label: "Витрина", icon: Globe },
      { href: "/dashboard/partner/connect", label: "Чаты", icon: MessagesSquare },
      ...(partnerRequestsEnabled ? [{ href: "/dashboard/partner/requests", label: "Заявки", icon: Inbox }] : []),
      ...(partnerWorkspaceEnabled ? [{ href: "/dashboard/projects", label: "Проекты", icon: Briefcase }] : []),
      { href: "/dashboard/releases", label: "Релизы", icon: Package }
    ] : [
      { href: "/dashboard", label: "Обзор", icon: LayoutDashboard },
      { href: "/dashboard/releases", label: "Релизы", icon: Package },
      { href: "/dashboard/statistics", label: "Аналитика", icon: BarChart3 },
      { href: "/dashboard/finance", label: "Кошелёк", icon: Wallet },
      { href: "/dashboard/profile", label: "Профиль", icon: UserRound }
    ],
    [partner, partnerRequestsEnabled, partnerShowcaseEnabled, partnerWorkspaceEnabled, platformArtist]
  );

  React.useEffect(() => {
    setOpen((current) => {
      let changed = false;
      const next = { ...current };

      for (const item of nav) {
        if (item.type !== "group") continue;
        const hasActiveChild = item.children.some(
          (child) => activePath === child.href || activePath.startsWith(`${child.href}/`)
        );
        const currentValue = current[item.id] ?? false;
        if (hasActiveChild && !currentValue) {
          next[item.id] = true;
          changed = true;
          continue;
        }
        if (!(item.id in next)) {
          next[item.id] = false;
          changed = true;
        }
      }

      return changed ? next : current;
    });
  }, [activePath, nav]);

  const isNavItemActive = (item: NavItem) =>
    item.type === "leaf"
      ? activePath === item.href || activePath.startsWith(`${item.href}/`)
      : item.type === "group"
        ? item.children.some((child) => activePath === child.href || activePath.startsWith(`${child.href}/`))
        : false;

  // Blocks of the menu: rows under their section title (the first block may have none).
  const navBlocks = React.useMemo(() => {
    const blocks: Array<{ section: Extract<NavItem, { type: "section" }> | null; items: NavItem[] }> = [];
    for (const item of nav) {
      if (item.type === "section") blocks.push({ section: item, items: [] });
      else if (blocks.length) blocks[blocks.length - 1].items.push(item);
      else blocks.push({ section: null, items: [item] });
    }
    return blocks;
  }, [nav]);

  // Folded sections are remembered on this device; the one with the open page always stays open.
  const [closedSections, setClosedSections] = React.useState<Set<string>>(() => new Set());
  React.useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SIDEBAR_CLOSED_SECTIONS_KEY) ?? "[]");
      if (Array.isArray(saved)) setClosedSections(new Set(saved.filter((id): id is string => typeof id === "string")));
    } catch {}
  }, []);
  const toggleSection = (id: string) => {
    setClosedSections((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        window.localStorage.setItem(SIDEBAR_CLOSED_SECTIONS_KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };

  const renderNavItem = (item: NavItem) => {
          if (item.type === "section") return null;
          if (item.type === "leaf") {
            return (
              <NavLink
                key={item.href}
                item={item}
                pathname={activePath}
                onUnavailableClick={showUnavailableNotice}
                onVerificationRequired={() => setVerificationModalOpen(true)}
                requiresVerificationGate={requiresVerificationGate}
                onNavigate={startNavigation}
                onPrefetch={prefetchHref}
              />
            );
          }

          const ActiveIcon = item.icon;
          const isOpen = open[item.id];
          const groupActive = item.children.some(
            (child) => activePath === child.href || activePath.startsWith(`${child.href}/`)
          );

          return (
            <div key={item.id}>
              <button
                type="button"
                data-bypass-wizard-guard="true"
                aria-expanded={isOpen}
                aria-controls={`dashboard-sidebar-group-${item.id}`}
                onClick={() => toggle(item.id)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[14.5px] font-medium transition-colors",
                  groupActive ? "text-white" : "text-white/65 hover:bg-white/[0.04] hover:text-white"
                )}
              >
                <ActiveIcon className={cn("h-[18px] w-[18px] shrink-0", groupActive && "text-[#a593ff]")} />
                <span className="flex-1 text-left">{item.label}</span>
                <ChevronDown
                  className={cn("h-3.5 w-3.5 text-white/50 transition-transform", isOpen && "rotate-180")}
                />
              </button>
              <AnimatePresence initial={false}>
                {isOpen ? (
                  <motion.div
                    id={`dashboard-sidebar-group-${item.id}`}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="my-1 ml-5 space-y-0.5">
                      {item.children.map((child) => (
                        <SubNavLink
                          key={child.href}
                          child={child}
                          pathname={activePath}
                          onUnavailableClick={showUnavailableNotice}
                          onVerificationRequired={() => setVerificationModalOpen(true)}
                          requiresVerificationGate={requiresVerificationGate}
                          onNavigate={startNavigation}
                          onPrefetch={prefetchHref}
                        />
                      ))}
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>
          );
  };

  const sidebarNavigation = (
    <>
      <Link href="/dashboard" className="mb-4 flex items-center justify-start gap-2 px-1.5">
        <span className="grid h-10 w-10 place-items-center overflow-hidden">
          {partner ? (
            <PartnerLogo src={partner.logoUrl} name={partner.brandName} accent={partner.accentColor} className="h-8 w-8 rounded-lg object-contain text-[14px]" />
          ) : (
            <Image
              src="/brand/logo.png"
              alt="ICM"
              width={317}
              height={400}
              className="h-8 w-auto object-contain"
            />
          )}
        </span>
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[13px] font-semibold tracking-[0.01em] text-white">
            {partner ? partner.brandName : "ICECREAMMUSIC"}
          </span>
          {partner && !platformArtist ? <span className="block text-[10.5px] text-white/50">на ICECREAMMUSIC</span> : null}
        </span>
      </Link>

      <nav className="flex-1 space-y-0.5">
        {navBlocks.map((block, blockIndex) => {
          const rows = block.items.map((item) => renderNavItem(item));
          if (!block.section) return <div key={`block-${blockIndex}`} className="space-y-0.5">{rows}</div>;
          const section = block.section;
          const sectionOpen = !closedSections.has(section.id) || block.items.some(isNavItemActive);
          return (
            <div key={`section-${section.id}`} className={blockIndex ? "pt-3" : ""}>
              <button
                type="button"
                data-bypass-wizard-guard="true"
                aria-expanded={sectionOpen}
                onClick={() => toggleSection(section.id)}
                className="group flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[12px] font-semibold text-white/50 transition-colors duration-150 hover:text-white/75"
              >
                <span className="flex-1">{section.label}</span>
                <ChevronDown className={cn("h-3.5 w-3.5 text-white/50 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:text-white/60", !sectionOpen && "-rotate-90")} />
              </button>
              <AnimatePresence initial={false}>
                {sectionOpen ? (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                    className="space-y-0.5 overflow-hidden"
                  >
                    {rows}
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>
          );
        })}

        {!partner && !platformArtist ? (
          <Link
            href="/dashboard/become-partner"
            aria-current={pathname === "/dashboard/become-partner" ? "page" : undefined}
            className={cn(
              "mt-2 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[14.5px] font-medium transition-colors hover:bg-white/[0.04] hover:text-white",
              pathname === "/dashboard/become-partner" ? "bg-white/[0.08] text-white" : "text-white/65"
            )}
          >
            <Handshake className="h-[18px] w-[18px] shrink-0" />
            <span>Стать партнёром</span>
          </Link>
        ) : null}
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[14.5px] font-medium text-white/65 transition-colors hover:bg-white/[0.04] hover:text-white"
        >
          <LogOut className="h-[18px] w-[18px] shrink-0" />
          <span>Выход</span>
        </button>
      </nav>
    </>
  );

  return (
    <>
      <aside
        data-dashboard-sidebar="true"
        className="perf-fixed-layer fixed inset-y-0 left-0 z-30 hidden w-[258px] shrink-0 flex-col border-r border-white/[0.08] bg-[#101011]/96 backdrop-blur-[2px] lg:flex"
      >
        <div className="perf-scroll-shell flex h-full flex-col overflow-y-auto px-3.5 py-5">{sidebarNavigation}</div>
      </aside>

      <AnimatePresence initial={false}>
        {mobileMenuOpen ? (
          <>
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-[74] bg-[#0c0c0d]/88 backdrop-blur-[8px] lg:hidden"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              data-dashboard-sidebar="true"
              role="dialog"
              aria-modal="true"
              aria-label="Меню кабинета"
              initial={{ x: -28, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -20, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-y-0 left-0 z-[75] flex w-[min(86vw,320px)] max-w-[320px] flex-col border-r border-white/[0.12] bg-[#0c0c0d] shadow-[24px_0_70px_-34px_rgba(0,0,0,0.98)] lg:hidden"
            >
              <div className="flex items-center justify-end px-4 pt-4">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.04] text-white/[0.78] transition-colors hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b61ff]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0c0c0d]"
                  aria-label="Закрыть меню кабинета"
                >
                  <PanelLeftClose className="h-4.5 w-4.5" />
                </button>
              </div>
              <div className="perf-scroll-shell flex h-full flex-col overflow-y-auto px-3.5 pb-[calc(env(safe-area-inset-bottom)+96px)] pt-2">
                {sidebarNavigation}
              </div>
            </motion.aside>
          </>
        ) : null}
      </AnimatePresence>

      <nav aria-label="Быстрая навигация кабинета" className="perf-fixed-layer fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.1] bg-[#101011]/96 px-1.5 pb-[calc(env(safe-area-inset-bottom)+6px)] pt-1.5 backdrop-blur-[6px] lg:hidden">
        <div className={cn("mx-auto grid max-w-xl gap-1", mobileNavItems.length === 6 ? "grid-cols-6" : mobileNavItems.length === 4 ? "grid-cols-4" : "grid-cols-5")}>
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const isOverview = item.href === "/dashboard" || item.href === "/dashboard/partner" || item.href === "/dashboard/label";
            const active = activePath === item.href || (!isOverview && activePath.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                aria-current={active ? "page" : undefined}
                data-bypass-wizard-guard="true"
                onClick={() => startNavigation(item.href)}
                className={cn(
                  "flex flex-col items-center justify-center rounded-lg px-1 py-2 text-center transition-colors",
                  active ? "bg-[#7b61ff]/20 text-white" : "text-white/60 hover:bg-white/[0.04] hover:text-white"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="mt-1 text-[10px] font-medium leading-none">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <AnimatePresence initial={false}>
        {unavailableToast ? (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            className="pointer-events-none fixed right-5 top-5 z-[90] rounded-xl border border-white/[0.1] bg-[#1f1f20]/95 px-4 py-3 text-[14px] font-medium text-white/85 shadow-[0_14px_30px_-18px_rgba(0,0,0,0.8)] backdrop-blur-[4px]"
            role="status"
            aria-live="polite"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-white/70" />
              {unavailableToast}
            </span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <VerificationAccessModal
        open={verificationModalOpen}
        status={effectiveVerification}
        onClose={() => setVerificationModalOpen(false)}
      />
    </>
  );
}

function NavLink({
  item,
  pathname,
  onUnavailableClick,
  onVerificationRequired,
  requiresVerificationGate,
  onNavigate,
  onPrefetch
}: {
  item: NavLeaf;
  pathname: string;
  onUnavailableClick?: () => void;
  onVerificationRequired?: () => void;
  requiresVerificationGate?: (href: string) => boolean;
  onNavigate?: (href: string) => void;
  onPrefetch?: (href: string) => void;
}) {
  const Icon = item.icon;
  const active = pathname === item.href
    || (SECTION_LEAVES.has(item.href) && pathname.startsWith(`${item.href}/`));

  return (
    <Link
      href={item.href}
      prefetch
      data-bypass-wizard-guard="true"
      onMouseEnter={() => onPrefetch?.(item.href)}
      onFocus={() => onPrefetch?.(item.href)}
      onClick={(event) => {
        if (item.unavailable) {
          event.preventDefault();
          onUnavailableClick?.();
          return;
        }
        if (requiresVerificationGate?.(item.href)) {
          event.preventDefault();
          onVerificationRequired?.();
          return;
        }
        onNavigate?.(item.href);
      }}
      className={cn(
        "relative flex items-center gap-3 rounded-lg px-3 py-2 text-[14.5px] font-medium transition-colors",
        active
          ? "text-white"
          : "text-white/70 hover:bg-white/[0.04] hover:text-white"
      )}
    >
      {active ? (
        <motion.span
          layoutId="cabinet-active"
          className="absolute inset-0 rounded-lg bg-white/[0.08]"
          transition={{ type: "spring", stiffness: 380, damping: 32 }}
        />
      ) : null}
      <Icon className={cn("relative h-[18px] w-[18px] shrink-0", active && "text-[#a593ff]")} />
      <span className="relative flex-1">{item.label}</span>
      {item.badge ? (
        <span
          className={cn(
            "relative rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]",
            item.badgeTone === "soon"
              ? "border-white/10 bg-white/[0.05] text-cyan-200"
              : "border-white/[0.18] bg-white/[0.07] text-white/85"
          )}
        >
          {item.badge}
        </span>
      ) : null}
      {typeof item.count === "number" && item.count > 0 ? (
        <span
          className={cn(
            "relative rounded-full border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
            item.countTone === "danger" &&
              "border-[#ff5d6d]/30 bg-[#ff5d6d]/15 text-[#ff8390]",
            item.countTone === "info" &&
              "border-white/10 bg-white/[0.05] text-sky-200",
            item.countTone === "warning" &&
              "border-white/10 bg-white/[0.05] text-white/85",
            item.countTone === "brand" &&
              "border-[#a78bfa]/40 bg-[#7b61ff]/20 text-[#d5c8ff]",
            (!item.countTone || item.countTone === "default") &&
              "border-white/[0.16] bg-white/[0.08] text-white/[0.82]"
          )}
        >
          +{item.count}
        </span>
      ) : null}
    </Link>
  );
}

function SubNavLink({
  child,
  pathname,
  onUnavailableClick,
  onVerificationRequired,
  requiresVerificationGate,
  onNavigate,
  onPrefetch
}: {
  child: NavChild;
  pathname: string;
  onUnavailableClick?: () => void;
  onVerificationRequired?: () => void;
  requiresVerificationGate?: (href: string) => boolean;
  onNavigate?: (href: string) => void;
  onPrefetch?: (href: string) => void;
}) {
  const active = pathname === child.href;

  return (
    <Link
      href={child.href}
      prefetch
      data-bypass-wizard-guard="true"
      onMouseEnter={() => onPrefetch?.(child.href)}
      onFocus={() => onPrefetch?.(child.href)}
      onClick={(event) => {
        if (child.unavailable) {
          event.preventDefault();
          onUnavailableClick?.();
          return;
        }
        if (requiresVerificationGate?.(child.href)) {
          event.preventDefault();
          onVerificationRequired?.();
          return;
        }
        onNavigate?.(child.href);
      }}
      className={cn(
        "relative flex items-center gap-2 rounded-lg px-2.5 py-[7px] text-[14px] tracking-[-0.01em] font-medium transition-colors",
        active
          ? "bg-white/[0.08] text-white"
          : "text-white/70 hover:bg-white/[0.04] hover:text-white",
        child.unavailable && "opacity-85"
      )}
    >
      <span className="min-w-0 flex-1 truncate">
        {child.label}
      </span>
      {child.action ? (
        <span aria-hidden="true" className="grid h-[22px] w-6 shrink-0 place-items-center rounded-md bg-[#7b61ff] text-white">
          <child.icon className="h-3.5 w-3.5" />
        </span>
      ) : null}
      {child.badge ? (
        <span
          className={cn(
            "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]",
            child.badgeTone === "soon"
              ? "border-white/10 bg-white/[0.05] text-cyan-200"
              : "border-white/[0.18] bg-white/[0.07] text-white/85"
          )}
        >
          {child.badge}
        </span>
      ) : null}
      {typeof child.count === "number" && child.count > 0 ? (
        <span
          className={cn(
            "grid h-[22px] min-w-6 shrink-0 place-items-center rounded-md px-1.5 text-[12px] font-semibold tabular-nums",
            child.countTone === "danger" &&
              "bg-[#e8776b]/15 text-[#f0a69d]",
            child.countTone === "info" &&
              "bg-[#7b61ff]/30 text-[#d5ccff]",
            child.countTone === "warning" &&
              "bg-white/[0.09] text-white/85",
            child.countTone === "brand" &&
              "bg-emerald-400/15 text-emerald-300",
            (!child.countTone || child.countTone === "default") &&
              "border-white/[0.16] bg-white/[0.08] text-white/[0.82]"
          )}
        >
          {child.count}
        </span>
      ) : null}
    </Link>
  );
}
