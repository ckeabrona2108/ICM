"use client";

import { ArrowRight, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * Shown above the chats while neither Telegram nor VK is connected: an empty inbox alone
 * does not say why no client writes, or where to connect a channel.
 */
export function ConnectSetupBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/partner/connect/channels", { signal: controller.signal, cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { channels?: Array<{ status: string }> } | null) => {
        // Only when the answer is known: a failed request shows nothing rather than a wrong prompt.
        if (data?.channels?.some(({ status }) => status !== "development") && !data.channels.some(({ status }) => status === "connected" || status === "verifying")) setShow(true);
      })
      .catch(() => null);
    return () => controller.abort();
  }, []);
  if (!show) return null;
  return (
    <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-violet-300/20 bg-violet-400/[0.07] p-4 sm:p-5">
      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-violet-400/15 text-violet-200">
        <Send className="size-5" />
      </span>
      <div className="min-w-0 flex-[1_1_14rem]">
        <h2 className="font-semibold text-white">Подключите канал связи</h2>
        <p className="text-sm leading-6 text-white/70">
          Клиенты смогут писать в мессенджер, а вы увидите переписку здесь.
        </p>
      </div>
      <Link
        href="/dashboard/partner/settings#connect"
        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#ad99ff] px-4 text-sm font-semibold text-[#19142d] transition hover:bg-[#c3b4ff] active:scale-[0.97]"
      >
        Подключить <ArrowRight aria-hidden className="size-4" />
      </Link>
    </section>
  );
}
