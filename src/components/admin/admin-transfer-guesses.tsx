"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import type { TransferGuess } from "@/lib/catalog-transfer";
import type { TransferLookalike } from "@/lib/catalog-transfer-shared";

const keyOf = (guess: TransferGuess, item?: TransferLookalike) => `${guess.requestId}:${guess.upc}:${item?.upc ?? ""}`;

/** «Это он?»: a release from a request was not found by its UPC, but a very similar one was. */
export function AdminTransferGuesses({ guesses, onChanged }: { guesses: TransferGuess[]; onChanged: () => Promise<void> }) {
  const [refused, setRefused] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const open = guesses.map((guess) => ({ guess, item: guess.candidates.find((candidate) => !refused.has(keyOf(guess, candidate))) })).filter((entry): entry is { guess: TransferGuess; item: TransferLookalike } => Boolean(entry.item));
  if (open.length === 0 && !error) return null;

  const accept = async (guess: TransferGuess, item: TransferLookalike) => {
    setBusy(keyOf(guess, item));
    setError(null);
    try {
      const response = await fetch("/api/admin/catalog-transfers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "codes", userId: guess.userId, requestId: guess.requestId, seenAt: guess.seenAt, upc: guess.upc, newUpc: item.upc.length < 12 ? item.upc.padStart(12, "0") : item.upc })
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось исправить UPC.");
    } catch (acceptError) {
      setError(acceptError instanceof Error ? acceptError.message : "Не удалось исправить UPC.");
    } finally {
      // Read again either way: one answer changes the request the other questions belong to.
      await onChanged();
      setBusy(null);
    }
  };

  return (
    <section className="rounded-2xl border border-amber-300/25 bg-amber-400/[0.05] p-5">
      <h2 className="text-[16px] font-semibold text-white">Это он?</h2>
      <p className="mt-1 text-[13px] text-white/60">По UPC из заявки на перенос релиз не нашёлся, но есть очень похожий с другим кодом.</p>
      {error ? <p role="alert" className="mt-3 text-[13px] text-rose-300">{error}</p> : null}
      <ul className="mt-3 divide-y divide-white/[0.07]">
        {open.map(({ guess, item }) => (
          <li key={keyOf(guess)} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 text-[13px]">
              <p className="text-white/55">
                В заявке ({guess.userName}): <span className="text-white/85">{guess.artist} — {guess.title}</span>, <span className="font-mono">UPC {guess.upc}</span>
              </p>
              <p className="mt-0.5 text-white/55">
                {item.releaseId ? "В кабинете" : "В Звонко"}:{" "}
                {item.releaseId ? (
                  <Link href={`/admin/releases/${item.releaseId}`} target="_blank" className="text-[#b79bff] hover:text-white">
                    {item.artist} — {item.title}
                  </Link>
                ) : (
                  <span className="text-white/85">{item.artist} — {item.title}</span>
                )}
                , <span className="font-mono text-white/85">UPC {item.upc}</span>
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={busy !== null} onClick={() => void accept(guess, item)} className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-4 text-[13px] font-semibold text-[#11131b] disabled:opacity-50">
                {busy === keyOf(guess, item) ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Да, это он
              </button>
              <button type="button" disabled={busy !== null} onClick={() => setRefused((set) => new Set(set).add(keyOf(guess, item)))} className="h-9 rounded-xl border border-white/[0.12] px-4 text-[13px] text-white/75 hover:text-white disabled:opacity-50">
                Нет
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
