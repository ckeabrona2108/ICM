"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { BeatSaleView } from "@/lib/beat-store-shared";

type Sale = BeatSaleView & { partnerName: string; partnerSlug: string; orderUrl: string };

const time = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function AdminBeatSales({ initial }: { initial: Sale[] }) {
  const [sales, setSales] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function act(sale: Sale, action: "deliver" | "resolve") {
    const question = action === "deliver"
      ? `Выдать покупателю файлы бита «${sale.beatTitle}» (${sale.license.title}) вместо партнёра? Партнёр получит уведомление.`
      : "Закрыть жалобу без выдачи файлов?";
    if (!window.confirm(question)) return;
    setBusy(sale.requestId);
    setError("");
    try {
      const response = await fetch("/api/admin/beat-sales", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: sale.requestId, action })
      });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error || "Не удалось выполнить действие.");
      const now = new Date().toISOString();
      setSales((current) => current.map((item) => item.requestId !== sale.requestId ? item : {
        ...item,
        ...(action === "deliver" ? { status: "delivered" as const, deliveredAt: item.deliveredAt ?? now, deliveredBy: "admin" as const } : {}),
        complaint: item.complaint ? { ...item.complaint, status: "resolved" as const, resolvedAt: now } : null
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось выполнить действие.");
    } finally {
      setBusy(null);
    }
  }

  if (!sales.length) return <p className="text-sm text-white/60">Заказов битов пока нет.</p>;

  return (
    <div className="space-y-3">
      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
      {sales.map((sale) => {
        const open = sale.complaint?.status === "open";
        return (
          <article key={sale.requestId} className={`rounded-2xl border p-4 ${open ? "border-amber-300/40 bg-amber-300/[0.05]" : "border-white/10 bg-white/[0.03]"}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-white">«{sale.beatTitle}» · {sale.license.title} · {new Intl.NumberFormat("ru-RU").format(sale.license.amount)} ₽</p>
                <p className="mt-1 text-sm text-white/60">
                  {sale.partnerSlug ? <Link href={`/admin/partners/showcases`} className="underline underline-offset-2">{sale.partnerName}</Link> : sale.partnerName}
                  {" · "}{sale.number} · {time.format(new Date(sale.createdAt))}
                </p>
                <p className="mt-1 text-sm text-white/70">
                  {sale.status === "delivered"
                    ? `Выдано ${sale.deliveredBy === "admin" ? "администратором" : "партнёром"} ${time.format(new Date(sale.deliveredAt ?? sale.createdAt))}`
                    : "Ждёт подтверждения оплаты"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {sale.status !== "delivered" ? (
                  <Button type="button" size="sm" disabled={busy === sale.requestId} onClick={() => void act(sale, "deliver")}>Выдать файлы</Button>
                ) : null}
                {open ? (
                  <Button type="button" size="sm" variant="outline" disabled={busy === sale.requestId} onClick={() => void act(sale, "resolve")}>Закрыть жалобу</Button>
                ) : null}
              </div>
            </div>
            {sale.complaint ? (
              <div className="mt-3 rounded-xl bg-black/20 p-3 text-sm text-white/80">
                <p className="font-medium">{open ? "Жалоба" : "Жалоба закрыта"} · {time.format(new Date(sale.complaint.at))}</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-white/70">{sale.complaint.note || "Без комментария"}</p>
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
