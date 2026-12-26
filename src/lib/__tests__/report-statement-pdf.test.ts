import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { settleExpenses } from "@/lib/artist-expenses";
import { renderPdfDocument } from "@/lib/partner-platform-statement";
import { artistReportDocument, artistReportFileName, initialsOf, rollupReport } from "@/lib/report-statement-pdf";

const items = [
  { platformName: "Яндекс Музыка", upc: "111", releaseTitle: "Лёд", albumTitle: "Лёд", amount: 1200.5, streams: 40000, territory: "RU" },
  { platformName: "Яндекс Музыка", upc: "111", releaseTitle: "Лёд", albumTitle: "Лёд", amount: 99.5, streams: 3000, territory: "KZ" },
  { platformName: "VK Музыка", upc: "111", releaseTitle: "Лёд", albumTitle: "Лёд", amount: 300, streams: 12000 },
  { platformName: "Spotify", upc: "222", releaseTitle: "Ночь", albumTitle: null, amount: 50, quantity: 900 }
];

test("report rollup folds rows into releases and platforms, biggest first", () => {
  const rollup = rollupReport(items);
  assert.equal(rollup.streams, 55900);
  assert.deepEqual(rollup.releases.map((row) => [row.title, row.amount, row.streams]), [["Лёд", 1600, 55000], ["Ночь", 50, 900]]);
  assert.deepEqual(rollup.platforms.map((row) => row.name), ["Яндекс Музыка", "VK Музыка", "Spotify"]);
  assert.equal(rollup.platforms[0].amount, 1300);
});

test("licensor initials like the act: surname + initials, odd names kept", () => {
  assert.equal(initialsOf("Шманцарь Вячеслав Васильевич"), "Шманцарь В.В.");
  assert.equal(initialsOf("Иванова Анна"), "Иванова А.");
  assert.equal(initialsOf("ARTKIM"), "ARTKIM");
});

test("act PDF: contract, platforms, expenses withheld, payable; no status, no commission", async () => {
  const expenses = settleExpenses({
    reportId: "r1",
    reward: 1650,
    carried: 200,
    pending: [{ id: "e1", category: "advertising", amount: 500, note: null, createdAt: "2026-12-01T00:00:00Z", adminId: null }]
  });
  const definition = artistReportDocument({
    report: { quarterLabel: "3 квартал 2026", amount: 1650, periodStart: "2026-07-01", periodEnd: "2026-09-30", createdAt: "2026-12-24T09:00:00Z", items },
    licensorName: "Вейв Алекс Петрович",
    contract: { number: 128, signedAt: "2026-05-14T10:00:00Z" },
    expenses,
    licenseeSignature: await readFile(path.join(process.cwd(), "public", "docs", "licensee-signature-act.png")),
    licensorAgreement: null,
    generatedAt: new Date("2026-12-24T09:00:00Z"),
    logo: await readFile(path.join(process.cwd(), "public", "brand", "document-logo.png"))
  });
  const text = JSON.stringify(definition.content);
  assert.doesNotMatch(text, /комисси|ставк|ждёт согласования|Доля|МП/iu);
  assert.match(text, /Подписывается при согласовании отчёта в личном кабинете/u);
  assert.match(text, /Отчетная ведомость \(Акт\)/u);
  assert.match(text, /Лицензионному договору № 128 от 14\.05\.2026/u);
  assert.match(text, /Вейв А\.П\./u);
  assert.match(text, /Расходы на рекламу/u);
  assert.match(text, /700,00 р\./u, "written off = carried 200 + advertising 500");
  assert.match(text, /950,00 р\./u, "payable = 1650 − 700");
  const pdf = await renderPdfDocument(definition);
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  if (process.env.REPORT_PDF_OUT) await writeFile(process.env.REPORT_PDF_OUT, pdf);
  assert.equal(artistReportFileName("3 квартал 2026"), "Акт_ICECREAMMUSIC_3_квартал_2026.pdf");
});

test("agreed act carries the artist's signature and the time he agreed", async () => {
  const signature = await readFile(path.join(process.cwd(), "public", "docs", "licensee-signature-act.png"));
  const definition = artistReportDocument({
    report: { quarterLabel: "3 квартал 2026", amount: 100, periodStart: "2026-07-01", periodEnd: "2026-09-30", createdAt: "2026-12-24T09:00:00Z", items },
    licensorName: "Вейв Алекс Петрович",
    contract: null,
    expenses: settleExpenses({ reportId: "r", reward: 100, carried: 0, pending: [] }),
    licenseeSignature: signature,
    licensorAgreement: { agreedAt: "2026-12-25T11:32:00Z", signature },
    generatedAt: new Date("2026-12-25T12:00:00Z"),
    logo: null
  });
  const text = JSON.stringify(definition.content);
  assert.match(text, /Согласовано в личном кабинете 25\.12\.2026 в 14:32 \(МСК\)/u);
  assert.equal((text.match(/data:image\/png;base64/gu) ?? []).length, 2, "both sides signed");
  const pdf = await renderPdfDocument(definition);
  if (process.env.REPORT_PDF_SIGNED_OUT) await writeFile(process.env.REPORT_PDF_SIGNED_OUT, pdf);
});

test("act period is the quarter picked at upload, end of day UTC included", async () => {
  const { periodDate } = await import("@/lib/report-statement-pdf");
  // An import stores the quarter as 01.01 00:00 to 31.03 23:59:59.999 UTC; Moscow time would read 01.04.
  assert.equal(periodDate("2027-01-01T00:00:00.000Z"), "01.01.2027");
  assert.equal(periodDate("2027-03-31T23:59:59.999Z"), "31.03.2027");
  assert.equal(periodDate("2026-09-30"), "30.09.2026");
});
