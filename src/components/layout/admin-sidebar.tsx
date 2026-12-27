"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import {
  X,
  BarChart3,
  CircleHelp,
  Clapperboard,
  Ticket,
	  CreditCard,
	  FileText,
  FileWarning,
	  Flag,
	  Headset,
	  LogOut,
  Megaphone,
  Music2,
  Percent,
  Sparkles,
  Trophy,
	  UserRound,
  Verified
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";

import { MODERATOR_HOME_PATH, MODERATOR_SECTIONS } from "@/lib/staff-role";
import { cn } from "@/lib/utils";

const items = [
  { href: "/admin", label: "Дашборд", icon: FileText },
  { href: "/admin/news", label: "Новости сервиса", icon: FileText },
  { href: "/admin/cabinet-notice", label: "Срочное уведомление", icon: Megaphone },
  { href: "/admin/appearance", label: "Оформление", icon: Sparkles },
  { href: "/admin/users", label: "Пользователи", icon: UserRound },
  { href: "/admin/moderators", label: "Модераторы", icon: UserRound },
  { href: "/admin/releases", label: "Релизы", icon: Music2 },
  { href: "/admin/video-shots", label: "Видеошоты", icon: Clapperboard },
  { href: "/admin/ai-tokens", label: "AI-токены пользователей", icon: CreditCard },
  { href: "/admin/ai-generations", label: "Работы AI-студии", icon: Sparkles },
  { href: "/admin/partners", label: "Партнёры", icon: UserRound },
  { href: "/admin/imprints", label: "Импринты", icon: Music2 },
  { href: "/admin/legacy", label: "Legacy Management", icon: Trophy },
  { href: "/admin/partner-codes", label: "Партнёрские коды", icon: Ticket },
  { href: "/admin/referrals", label: "Приглашения", icon: Ticket },
  { href: "/admin/lucky-wheel", label: "Новогодняя рулетка", icon: Ticket },
	  { href: "/admin/support/tickets", label: "Поддержка", icon: Headset },
	  { href: "/admin/social-moderation", label: "Жалобы и посты", icon: Flag },
	  { href: "/admin/promo", label: "Промо", icon: Ticket },
  { href: "/admin/analytics", label: "Аналитика CSV", icon: BarChart3 },
  { href: "/admin/zvonko-catalog", label: "Каталог Звонко", icon: Music2 },
  { href: "/admin/gut", label: "Реестр GUT", icon: Music2 },
  { href: "/admin/catalog-transfers", label: "Переносы каталога", icon: Music2 },
  { href: "/admin/catalog-sync", label: "Smart Catalog Sync", icon: BarChart3 },
  { href: "/admin/faq", label: "FAQ", icon: CircleHelp },
  { href: "/admin/verification", label: "Верификация", icon: Verified },
  { href: "/admin/verification/updates", label: "Обновления договоров", icon: FileWarning },
  { href: "/admin/commission", label: "Комиссия", icon: Percent },
  { href: "/admin/payments", label: "Заявки на выплаты", icon: CreditCard },
  { href: "/admin/expense-requests", label: "Заявки на расходы", icon: CreditCard },
  { href: "/admin/reports", label: "Финансовые отчёты", icon: FileText, exact: true },
  { href: "/admin/reports/changes-requested", label: "Отчёты на доработке", icon: FileWarning },
  { href: "/admin/payout-schedule", label: "Периоды выплат", icon: CreditCard },
  { href: "/admin/playlists", label: "Плейлисты", icon: Music2 },
  { href: "/admin/moderation-report", label: "Отчёт модераторов", icon: BarChart3 }
];

const moderatorItems = items
  .filter((item) => (MODERATOR_SECTIONS as readonly string[]).includes(item.href))
  .map((item) => (item.href === "/admin/moderation-report" ? { ...item, label: "Отчёт" } : item));

export function AdminSidebar({ moderator = false }: { moderator?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  React.useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    const onToggleMobileSidebar = () => {
      setMobileMenuOpen((prev) => !prev);
    };

    window.addEventListener(
      "admin:toggle-mobile-sidebar",
      onToggleMobileSidebar as EventListener
    );

    return () => {
      window.removeEventListener(
        "admin:toggle-mobile-sidebar",
        onToggleMobileSidebar as EventListener
      );
    };
  }, []);

  const handleLogout = async () => {
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      router.push("/admin/login");
      router.refresh();
    }
  };

  const sidebarNavigation = (
    <>
      <Link href={moderator ? MODERATOR_HOME_PATH : "/admin"} className="mb-10 flex items-center gap-2 px-1">
        <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden">
          <Image
            src="/brand/logo.png"
            alt="ICECREAMMUSIC"
            width={56}
            height={56}
            className="h-10 w-10 object-contain"
          />
        </span>
        <span className="min-w-0 leading-[1.05]">
          <span className="block text-[12px] font-bold tracking-[0.02em] text-white">ICECREAM</span>
          <span className="block text-[12px] font-bold tracking-[0.02em] text-white">MUSIC</span>
        </span>
      </Link>

      <nav className="space-y-1">
        {(moderator ? moderatorItems : items).map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/admin" || item.exact
              ? pathname === item.href
              : item.href === "/admin/verification"
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13.5px] font-medium leading-snug transition-colors",
                active
                  ? "bg-[#7b61ff]/20 text-white ring-1 ring-inset ring-[#7b61ff]/40"
                  : "text-white/65 hover:bg-white/[0.04] hover:text-white"
              )}
            >
              <Icon className={cn("h-4 w-4 shrink-0", active ? "text-white" : "text-white/55")} />
              <span className="min-w-0">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="mt-6 border-t border-white/[0.08] pt-4">
        <button
          type="button"
          onClick={() => {
            void handleLogout();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg border border-white/[0.12] bg-white/[0.03] px-3 py-2.5 text-[13.5px] font-medium text-white/80 transition-colors hover:bg-white/[0.07] hover:text-white"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          Выйти
        </button>
      </div>
    </>
  );

  return (
    <>
      <aside className="perf-scroll-shell sticky top-0 hidden h-screen w-[260px] shrink-0 overflow-y-auto border-r border-white/[0.06] bg-[#08090d]/95 px-4 py-6 backdrop-blur-xl lg:block">
        {sidebarNavigation}
      </aside>

      <AnimatePresence initial={false}>
        {mobileMenuOpen ? (
          <>
            <motion.button
              type="button"
              aria-label="Закрыть меню администратора"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-[84] bg-[#04050a]/88 backdrop-blur-[8px] lg:hidden"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={{ x: -28, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -20, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-y-0 left-0 z-[85] flex w-[min(86vw,320px)] max-w-[320px] flex-col border-r border-white/[0.12] bg-[#0a0c12] px-4 py-4 shadow-[24px_0_70px_-34px_rgba(0,0,0,0.98)] lg:hidden"
            >
              <div className="mb-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.04] text-white/[0.78] transition-colors hover:bg-white/[0.08]"
                  aria-label="Закрыть меню администратора"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
              <div className="overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+24px)]">
                {sidebarNavigation}
              </div>
            </motion.aside>
          </>
        ) : null}
      </AnimatePresence>
    </>
  );
}
