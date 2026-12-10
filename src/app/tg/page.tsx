import type { Metadata } from "next";

import { TelegramMiniAppEntry } from "@/components/telegram/telegram-mini-app-entry";
import { getTelegramAppBotConfig } from "@/lib/telegram-mini-app";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Кабинет в Telegram",
  robots: { index: false, follow: false }
};

// Start page of the Mini App: signs in with Telegram's launch data, then opens the cabinet section.
export default function TelegramMiniAppPage({ searchParams }: { searchParams?: { to?: string; link?: string } }) {
  const config = getTelegramAppBotConfig();
  return <TelegramMiniAppEntry
      to={searchParams?.to ?? null}
      linkMode={searchParams?.link === "1"}
      botUsername={config?.botUsername ?? null}
    />;
}
