import { readFile } from "node:fs/promises";
import path from "node:path";

import type { PrismaClient } from "@prisma/client";

import { expensesForReport, readArtistAgreement, readArtistExpenses } from "@/lib/artist-expenses";
import { getContractSignatureDownloadAsset, getUserContractStatus } from "@/lib/contract-verification";
import { documentLogo } from "@/lib/document-logo";
import { withNetReportRights } from "@/lib/finance-client";
import { renderPdfDocument } from "@/lib/partner-platform-statement";
import { artistReportDocument, artistReportFileName } from "@/lib/report-statement-pdf";
import { reconcileReportItems } from "@/lib/report-line-amounts";
import { listUserReports } from "@/lib/report-service";

let signaturePromise: Promise<Buffer | null> | null = null;
function licenseeSignature(): Promise<Buffer | null> {
  signaturePromise ??= readFile(path.join(process.cwd(), "public", "docs", "licensee-signature-act.png"))
    .catch(() => readFile(path.join(process.cwd(), "public", "docs", "licensee-signature.png")))
    .catch(() => null);
  return signaturePromise;
}

/** The signature the artist drew on his contract, as image bytes (data URL or storage), or null. */
async function artistSignature(prisma: PrismaClient, verificationId: string | null): Promise<Buffer | null> {
  if (!verificationId) return null;
  try {
    const asset = await getContractSignatureDownloadAsset({ prisma, id: verificationId, inline: true });
    if (!asset) return null;
    if ("body" in asset && asset.body) return Buffer.from(asset.body);
    if ("redirectUrl" in asset && asset.redirectUrl) {
      const response = await fetch(asset.redirectUrl, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      const png = bytes[0] === 0x89 && bytes[1] === 0x50;
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
      return png || jpeg ? bytes : null;
    }
  } catch (error) {
    console.error("[report-act] artist signature unavailable", error);
  }
  return null;
}

/**
 * The artist's quarter report as an act PDF (net amounts only), sent with the report and kept in
 * the wallet; null when the report isn't his.
 */
export async function artistReportPdfFor(prisma: PrismaClient, userId: string, reportId: string): Promise<{ filename: string; content: Buffer; contentType: string } | null> {
  const report = (await listUserReports(prisma, userId, { strict: true })).find((item) => item.id === reportId);
  // Only a quarter report is an act: admin credits and migrated balances have no lines.
  if (!report || report.items.length === 0) return null;
  report.items = reconcileReportItems(report.items, report.amount).map(withNetReportRights);
  const [user, contract, ledger, agreedByArtistAt] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    getUserContractStatus({ prisma, userId }).catch(() => null),
    readArtistExpenses(prisma, userId),
    report.lifecycleState === "agreed" ? readArtistAgreement(prisma, { userId, reportId }) : Promise.resolve(null)
  ]);
  const content = await renderPdfDocument(
    artistReportDocument({
      report,
      licensorName: contract?.signerData?.fullName?.trim() || user?.name?.trim() || "Артист",
      contract: contract?.contractNumber ? { number: contract.contractNumber, signedAt: contract.signedAt } : null,
      expenses: expensesForReport(ledger, { id: report.id, amount: report.amount, agreed: report.lifecycleState === "agreed" }),
      licenseeSignature: await licenseeSignature(),
      // Agreed by him in the cabinet = signed: his contract signature and the time he agreed.
      // An agreed report without that record (older ones, set by an admin) stays unsigned by him.
      licensorAgreement: agreedByArtistAt ? { agreedAt: agreedByArtistAt.toISOString(), signature: await artistSignature(prisma, contract?.verificationId ?? null) } : null,
      generatedAt: new Date(),
      logo: await documentLogo()
    })
  );
  return { filename: artistReportFileName(report.quarterLabel), content, contentType: "application/pdf" };
}
