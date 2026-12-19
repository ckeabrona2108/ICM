"use client";

import { useState } from "react";

const date = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** «Оплатил, но не получил»: a day after the request, the buyer tells the partner and ICECREAMMUSIC. */
export function BeatOrderComplaint({ endpoint, available, after }: { endpoint: string; available: boolean; after: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  if (sent) {
    return (
      <p role="status" className="mt-4 rounded-xl bg-amber-300/[0.08] p-3 text-sm leading-relaxed text-amber-100">
        Сообщение отправлено. Мы напомнили партнёру; если он не ответит в течение 3 дней, ICECREAMMUSIC разберётся сам.
      </p>
    );
  }
  if (!available) {
    return (
      <p className="mt-4 text-xs leading-relaxed text-white/45">
        Оплатили, а файлов нет? Сообщить о проблеме можно с {date.format(new Date(after))}: сначала дайте партнёру сутки на ответ.
      </p>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-4 text-sm font-semibold text-amber-200 underline underline-offset-4">
        Оплатил, но не получил файлы
      </button>
    );
  }

  async function send() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "complain", note })
      });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error || "Не удалось отправить сообщение.");
      setSent(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось отправить сообщение.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <label className="block text-sm">
        <span className="mb-1.5 block text-white/80">Когда и как вы оплатили? Номер операции или ссылка на чек</span>
        <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={1500} rows={4}
          className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-sm text-white outline-none focus:border-[#7b61ff]" />
      </label>
      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
      <button type="button" disabled={busy || note.trim().length < 5} onClick={() => void send()}
        className="rounded-xl bg-amber-300 px-4 py-2.5 text-sm font-semibold text-[#1a1406] disabled:opacity-50">
        {busy ? "Отправляем…" : "Сообщить о проблеме"}
      </button>
    </div>
  );
}
