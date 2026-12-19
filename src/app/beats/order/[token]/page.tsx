import { Disc3 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BeatOrderComplaint } from "@/components/partner-showcase/beat-order-complaint";
import { BEAT_FILE_LABELS, DOWNLOADS_PER_FILE, formatBytes, readBeatOrder } from "@/lib/beat-store";
import { showcaseMediaUrl } from "@/components/partner-showcase/showcase-links";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Заказ бита",
  robots: { index: false, follow: false },
  referrer: "no-referrer"
};

const date = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" });

/** The buyer's personal page: the order, then the files and the PDF licence once the partner confirms payment. */
export default async function BeatOrderPage({ params }: { params: { token: string } }) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") notFound();
  const order = await readBeatOrder(params.token);
  if (!order) notFound();
  const base = `/api/public/beat-orders/${encodeURIComponent(params.token)}`;
  const cover = order.coverUrl ? showcaseMediaUrl(order.coverUrl) : undefined;
  const price = new Intl.NumberFormat("ru-RU").format(order.license.amount);
  const delivered = order.status === "delivered";

  return (
    <main className="flex min-h-screen justify-center bg-[#0b0c12] px-4 py-12 text-white">
      <div className="w-full max-w-[520px] space-y-4">
        <p className="text-center text-[12px] font-semibold uppercase tracking-[0.2em] text-[#c7bcff]">ICECREAMMUSIC</p>
        <section className="rounded-[24px] border border-white/[0.08] bg-[#15161d] p-6">
          <div className="flex items-center gap-4">
            <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/[0.06]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {cover ? <img src={cover} alt="" className="size-full object-cover" /> : <Disc3 aria-hidden className="size-7 text-white/35" />}
            </div>
            <div className="min-w-0">
              <h1 className="break-words text-xl font-semibold">«{order.beatTitle}»</h1>
              <p className="mt-1 text-sm text-white/60">{order.partnerName} · {order.license.title} · {price} ₽</p>
            </div>
          </div>
          <p className="mt-4 text-xs text-white/45">Заказ {order.number} от {date.format(new Date(order.createdAt))}</p>
        </section>

        {delivered && !order.expired ? (
          <section className="rounded-[24px] border border-emerald-300/20 bg-[#15161d] p-6">
            <h2 className="text-lg font-semibold">Файлы готовы</h2>
            <p className="mt-1 text-sm leading-relaxed text-white/60">
              Ссылка действует до {date.format(new Date(order.expiresAt ?? Date.now()))}. Каждый файл можно скачать {DOWNLOADS_PER_FILE} раз.
              Ссылка личная — не пересылайте её.
            </p>
            <ul className="mt-4 space-y-2">
              {order.downloads.map((file) => (
                <li key={file.kind}>
                  <a href={file.left ? `${base}/files/${file.kind}` : undefined} aria-disabled={!file.left}
                    className={`flex items-center justify-between gap-3 rounded-xl border border-white/10 px-4 py-3 text-sm ${file.left ? "hover:bg-white/[0.05]" : "pointer-events-none opacity-50"}`}>
                    <span className="min-w-0">
                      <span className="block font-semibold">{BEAT_FILE_LABELS[file.kind]}</span>
                      <span className="block truncate text-xs text-white/50">{file.name} · {formatBytes(file.size)}</span>
                    </span>
                    <span className="shrink-0 text-xs text-white/60">{file.left ? `Скачать · осталось ${file.left}` : "Лимит исчерпан"}</span>
                  </a>
                </li>
              ))}
              <li>
                <a href={`${base}/license`} target="_blank" rel="noreferrer"
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#7b61ff] px-4 py-3 text-sm font-semibold hover:bg-[#8b74ff]">
                  Лицензионный договор (PDF) <span className="text-xs font-normal text-white/80">Открыть</span>
                </a>
              </li>
            </ul>
          </section>
        ) : delivered ? (
          <section className="rounded-[24px] border border-white/[0.08] bg-[#15161d] p-6">
            <h2 className="text-lg font-semibold">Ссылка устарела</h2>
            <p className="mt-1 text-sm leading-relaxed text-white/60">
              Попросите партнёра отправить её заново — в заявке у него есть кнопка «Отправить ссылку заново». Лицензия остаётся действительной:
            </p>
            <a href={`${base}/license`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-semibold underline underline-offset-4">
              Открыть PDF-лицензию
            </a>
          </section>
        ) : (
          <section className="rounded-[24px] border border-white/[0.08] bg-[#15161d] p-6">
            <h2 className="text-lg font-semibold">{order.confirmed ? "Ждём подтверждения оплаты" : "Заявка ещё не подтверждена"}</h2>
            <p className="mt-1 text-sm leading-relaxed text-white/60">
              {order.confirmed
                ? "Партнёр получил заявку и напишет вам, как оплатить. Деньги идут ему напрямую. Когда он подтвердит оплату, здесь появятся файлы и лицензия, а ссылка придёт в мессенджер или на почту."
                : "Подтвердите заявку кодом из письма или нажмите «Запустить» в чате с ботом — тогда она придёт партнёру."}
            </p>
            {order.complaint ? (
              <p className="mt-4 rounded-xl bg-amber-300/[0.08] p-3 text-sm leading-relaxed text-amber-100">
                Вы сообщили, что оплатили, но не получили файлы. Мы напомнили партнёру. Если он не ответит в течение 3 дней,
                ICECREAMMUSIC разберётся и при подтверждении оплаты выдаст файлы сам.
              </p>
            ) : order.confirmed ? (
              <BeatOrderComplaint endpoint={base} available={order.canComplain} after={order.complainAfter} />
            ) : null}
          </section>
        )}
        <p className="px-2 text-center text-xs leading-relaxed text-white/40">
          ICECREAMMUSIC хранит файлы и выдаёт их по подтверждению партнёра, но не принимает оплату и не является стороной договора.
        </p>
      </div>
    </main>
  );
}
