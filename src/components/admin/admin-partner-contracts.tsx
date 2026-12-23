"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

export interface AdminContractRow {
  partnerId: string;
  brandName: string;
  version: string;
  title: string;
  source: "template" | "text" | "file";
  text: string;
  fileUrl: string | null;
  summary: string[];
  status: "pending" | "approved" | "rejected";
  note: string | null;
  updatedAt: string;
}

const SOURCE: Record<AdminContractRow["source"], string> = { template: "наш шаблон", text: "свой текст", file: "свой файл PDF" };

/** Labels' contracts with their artists: we read each new version before artists can sign it. */
export function AdminPartnerContracts({ rows }: { rows: AdminContractRow[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  if (!rows.length) return <p className="text-sm text-white/55">Договоров нет.</p>;

  async function decide(row: AdminContractRow, approve: boolean) {
    setBusy(true);
    setError("");
    const response = await fetch("/api/admin/partner-contracts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partnerId: row.partnerId, version: row.version, approve, note: notes[row.partnerId] || undefined })
    }).catch(() => null);
    const json = await response?.json().catch(() => null);
    setBusy(false);
    if (!response?.ok) return setError(json?.error ?? "Не удалось сохранить решение.");
    router.refresh();
  }

  return (
    <div className="grid gap-2">
      {error ? <p role="alert" className="text-sm text-red-200">{error}</p> : null}
      {rows.map((row) => (
        <div key={row.partnerId} className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-white">{row.brandName}</span>
            <span className="text-white/50">{row.title} · {SOURCE[row.source]} · {new Date(row.updatedAt).toLocaleDateString("ru-RU")}</span>
            <span className={row.status === "approved" ? "text-emerald-200" : row.status === "rejected" ? "text-red-200" : "text-amber-100"}>
              {row.status === "approved" ? "согласован" : row.status === "rejected" ? "вернули на правки" : "ждёт проверки"}
            </span>
            <button type="button" onClick={() => setOpen(open === row.partnerId ? null : row.partnerId)} className="ml-auto rounded-lg border border-white/15 px-3 py-1.5 text-[13px] text-white/85 hover:bg-white/[0.06]">
              {open === row.partnerId ? "Свернуть" : "Читать"}
            </button>
          </div>
          {open === row.partnerId ? (
            <div className="mt-3 grid gap-3">
              <ul className="grid gap-1 text-white/80">{row.summary.map((line) => <li key={line}>• {line}</li>)}</ul>
              {row.fileUrl ? (
                <a href={row.fileUrl} target="_blank" rel="noreferrer" className="text-sky-200 underline">Открыть PDF</a>
              ) : (
                <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-3 font-sans text-[13px] leading-relaxed text-white/80">{row.text}</pre>
              )}
              {row.status === "rejected" && row.note ? <p className="text-[13px] text-red-200/90">Наш комментарий: {row.note}</p> : null}
              {row.status !== "approved" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={notes[row.partnerId] ?? ""}
                    onChange={(event) => setNotes({ ...notes, [row.partnerId]: event.target.value })}
                    placeholder="Что поправить (для возврата)"
                    className="min-w-[260px] flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-[13px] text-white placeholder:text-white/35"
                  />
                  <button type="button" disabled={busy} onClick={() => decide(row, false)} className="rounded-lg border border-white/15 px-3 py-2 text-[13px] text-white disabled:opacity-50">Вернуть</button>
                  <button type="button" disabled={busy} onClick={() => decide(row, true)} className="rounded-lg bg-white px-3 py-2 text-[13px] font-semibold text-black disabled:opacity-50">Согласовать</button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
