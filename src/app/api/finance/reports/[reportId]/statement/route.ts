import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { documentLogo } from "@/lib/document-logo";
import { listUserReports } from "@/lib/report-service";
import { prisma } from "@/lib/prisma";
import { formatRubCurrency } from "@/lib/currency-format";
import { artistReportItems, reportDetailColumns, reportDetailText } from "@/lib/report-details-xlsx";
import { periodDate } from "@/lib/report-statement-pdf";
import { breakdownByTracks, tracksWord } from "@/lib/report-track-breakdown";

function escapeHtml(value: string): string {
  return value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
}

export async function GET(_request: Request, { params }: { params: { reportId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const report = (await listUserReports(prisma, session.user.id, { strict: true }))
    .find((item) => item.id === params.reportId);
  if (!report) return NextResponse.json({ error: "Отчет не найден." }, { status: 404 });
  // Only the artist's own money, adding up to what was credited.
  const items = artistReportItems(report);
  // The release and the track stand above their lines, so those columns are not repeated in each.
  const columns = reportDetailColumns(items).filter((column) => !["UPC", "Название", "Исполнитель", "Релиз", "ISRC"].includes(column.label));
  const numeric = (kind: string) => (kind === "count" || kind === "money" ? ' class="n"' : "");
  const heading = (kind: string, name: string, note: string, amount: number) =>
    `<tr class="${kind}"><td colspan="${Math.max(1, columns.length - 1)}">${escapeHtml(name)}${note ? ` <span>${escapeHtml(note)}</span>` : ""}</td><td class="n">${escapeHtml(formatRubCurrency(amount))}</td></tr>`;
  const rows = breakdownByTracks(items)
    .map((release) =>
      heading("release", [release.artist, release.title].filter(Boolean).join(" — "), [tracksWord(release.tracks.length), release.upc && `UPC ${release.upc}`].filter(Boolean).join(" · "), release.amount) +
      release.tracks
        .map((track, index) =>
          heading("track", `${index + 1}. ${track.title}`, [`Количество: ${track.count.toLocaleString("ru-RU")}`, track.isrc && `ISRC ${track.isrc}`].filter(Boolean).join(" · "), track.amount) +
          track.items.map((item) => `<tr>${columns.map((column) => `<td${numeric(column.kind)}>${escapeHtml(reportDetailText(column, item))}</td>`).join("")}</tr>`).join("")
        )
        .join("")
    )
    .join("");
  const headers = columns.map((column) => `<th${numeric(column.kind)}>${escapeHtml(column.label)}</th>`).join("");
  const logo = await documentLogo();
  const image = logo ? `<img src="data:image/png;base64,${logo.toString("base64")}" alt="ICECREAMMUSIC" height="60">` : "";
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Отчетная ведомость</title><style>body{font:13px Arial,sans-serif;margin:32px;color:#1d1d22;-webkit-print-color-adjust:exact;print-color-adjust:exact}header{display:flex;align-items:center;gap:16px;margin-bottom:24px}h1{font-size:22px;margin:0 0 4px}p{margin:0;color:#5f5f69}.w{overflow-x:auto}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #e4e4ea;padding:7px 10px;text-align:left;vertical-align:top}th{background:#242428;color:#fff;white-space:nowrap}.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.release td{background:#eeeafe;font-weight:700}.track td{background:#f6f6f8;font-weight:700;padding-left:20px}.release span,.track span{font-weight:400;color:#5f5f69;margin-left:6px}@media print{body{margin:0}thead{display:table-header-group}tr{break-inside:avoid}.release,.track{break-after:avoid}}@media(max-width:640px){body{margin:16px}}</style></head><body><header>${image}<div><h1>Отчетная ведомость</h1><p>ICECREAMMUSIC · ${escapeHtml(report.quarterLabel)} · с ${periodDate(report.periodStart)} по ${periodDate(report.periodEnd)} · ${escapeHtml(formatRubCurrency(report.amount))}</p></div></header><div class="w"><table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></div></body></html>`;
  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Content-Disposition": "inline", "Cache-Control": "private, no-store" }
  });
}
