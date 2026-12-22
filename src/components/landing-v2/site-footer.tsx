import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { TelegramIcon, VkIcon } from "@/components/auth/social-login-buttons";
import { CookieSettingsLink } from "@/components/consent/cookie-banner";
import { getTelegramAppBotConfig } from "@/lib/telegram-mini-app";

const POLICY_URL = "/docs/%D0%9F%D0%BE%D0%BB%D0%B8%D1%82%D0%B8%D0%BA%D0%B0.pdf";
const VK_URL = "https://vk.com/icecreammusicru";

const link = "text-[15px] text-white/55 transition-colors duration-150 hover:text-white";

/** The footer shared by every public page: brand and contacts, three columns of links, legal line. */
export function SiteFooter({ className = "mt-16" }: { className?: string }) {
  const telegramUrl = `https://t.me/${getTelegramAppBotConfig()?.botUsername ?? "icecreammusictrackbot"}`;

  const columns = [
    {
      title: "Артистам",
      links: [
        { href: "/register", label: "Выпустить релиз" },
        { href: "/#subscriptions", label: "Тарифы" },
        { href: "/karaoke", label: "Караоке-видео" },
        { href: "/plugins", label: "Плагины GLAZE" }
      ]
    },
    {
      title: "Материалы",
      links: [
        { href: "/guides", label: "Гайды для артистов" },
        { href: "/#ai-studio", label: "AI-студия" },
        { href: "/#faq", label: "Вопросы и ответы" }
      ]
    },
    {
      title: "Компания",
      links: [
        { href: "/login", label: "Войти в кабинет" },
        { href: "/partners", label: "Партнёрам" },
        { href: VK_URL, label: "Сообщество ВКонтакте", external: true },
        { href: telegramUrl, label: "Кабинет в Telegram", external: true }
      ]
    }
  ];

  return (
    <footer className={`relative ${className}`}>
      {/* No colour change and no edge: the page background runs on, with a soft glow in the middle of the footer */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-24 bottom-0 bg-[radial-gradient(55%_45%_at_50%_45%,rgba(123,97,255,0.09),transparent_75%)]"
      />

      <div className="relative mx-auto max-w-7xl px-6 pb-10 pt-16 sm:px-8 sm:pt-20">
        <div className="grid gap-12 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:gap-8">
          <div>
            <Link href="/" className="inline-flex items-center gap-3">
              <Image src="/brand/logo.png" alt="" width={317} height={400} className="h-10 w-auto object-contain" />
              <span className="text-[22px] font-bold tracking-[-0.03em]">ICECREAMMUSIC</span>
            </Link>
            <p className="mt-4 max-w-xs text-[15px] leading-relaxed text-white/50">
              Дистрибуция музыки на 150+ площадок, промо и аналитика в одном кабинете.
            </p>
            <div className="mt-6 flex items-center gap-2.5">
              {[
                { href: VK_URL, label: "ВКонтакте", icon: <VkIcon />, tone: "#0077FF" },
                { href: telegramUrl, label: "Telegram", icon: <TelegramIcon />, tone: "#2AABEE" }
              ].map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={s.label}
                  className="grid size-11 place-items-center rounded-full border border-white/[0.08] bg-white/[0.04] transition-[transform,border-color,background-color] duration-150 active:scale-[0.94] [@media(hover:hover)]:hover:border-white/20 [@media(hover:hover)]:hover:bg-white/[0.08] [&_svg]:size-5"
                  style={{ color: s.tone }}
                >
                  {s.icon}
                </a>
              ))}
            </div>
            <a
              href={telegramUrl}
              target="_blank"
              rel="noreferrer"
              className="group mt-6 inline-flex items-center gap-1.5 text-[15px] font-semibold text-white transition-colors hover:text-[#c4b5fd]"
            >
              Написать нам в Telegram
              <ArrowUpRight className="size-4 transition-transform duration-150 [@media(hover:hover)]:group-hover:-translate-y-0.5 [@media(hover:hover)]:group-hover:translate-x-0.5" />
            </a>
          </div>

          <div className="grid grid-cols-2 gap-10 sm:grid-cols-3 lg:col-span-3">
            {columns.map((col) => (
              <nav key={col.title} aria-label={col.title}>
                <p className="text-[15px] font-semibold text-white">{col.title}</p>
                <ul className="mt-5 space-y-3.5">
                  {col.links.map((l) => (
                    <li key={l.label}>
                      {"external" in l && l.external ? (
                        <a href={l.href} target="_blank" rel="noreferrer" className={link}>
                          {l.label}
                        </a>
                      ) : (
                        <Link href={l.href} className={link}>
                          {l.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-white/[0.06] pt-6 text-[13px] text-white/40 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <span>© 2026 ICECREAMMUSIC</span>
            <a href={POLICY_URL} className="transition-colors hover:text-white">
              Политика конфиденциальности
            </a>
            <CookieSettingsLink className="transition-colors hover:text-white" />
          </div>
          <p className="leading-relaxed lg:text-right">
            ИП Шманцарь Вячеслав Васильевич · ОГРН 324390000034601 · ИНН 391301950740
            <br />
            +79024226647 (поддержка по телефону не осуществляется)
          </p>
        </div>
      </div>
    </footer>
  );
}
