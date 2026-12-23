"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

export interface AdminDomainRow {
  partnerId: string;
  brandName: string;
  slug: string;
  host: string;
  status: "requested" | "active";
  requestedAt: string;
  checkError: string | null;
}

/**
 * Partners' own domains. They connect by themselves (DNS check + our proxy's API); the button is
 * only for a server where the proxy automation is not set up.
 */
export function AdminPartnerDomains({ rows, automated }: { rows: AdminDomainRow[]; automated: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  if (!rows.length) return <p className="text-sm text-white/55">Своих доменов пока нет.</p>;
  return (
    <div className="grid gap-2">
      {error ? <p role="alert" className="text-sm text-red-200">{error}</p> : null}
      {rows.map((row) => (
        <div key={row.partnerId} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm">
          <span className="font-semibold text-white">{row.brandName}</span>
          <code className="text-white/80">{row.host}</code>
          <span className="text-white/45">→ {row.slug}</span>
          <span className={row.status === "active" ? "text-emerald-200" : "text-amber-100"}>{row.status === "active" ? "подключён" : "ждёт DNS или сертификата"}</span>
          {row.status !== "active" && row.checkError ? <span className="w-full text-[12px] text-white/50">{row.checkError}</span> : null}
          {row.status === "requested" && !automated ? (
            <button
              type="button"
              disabled={busy === row.partnerId}
              onClick={async () => {
                if (!window.confirm(`Хост ${row.host} добавлен в прокси с сертификатом?`)) return;
                setBusy(row.partnerId);
                setError("");
                const response = await fetch("/api/admin/partner-domains", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partnerId: row.partnerId }) }).catch(() => null);
                setBusy(null);
                if (!response?.ok) return setError("Не удалось отметить домен.");
                router.refresh();
              }}
              className="ml-auto rounded-lg bg-white px-3 py-1.5 text-[13px] font-semibold text-black disabled:opacity-50"
            >
              Отметить подключённым
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
