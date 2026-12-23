import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { LabelContractDocument } from "@/components/dashboard/label-contract-document";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authOptions } from "@/lib/auth";
import { getActivePartnerById } from "@/lib/partner-account";
import { getPartnerPlatformMember, memberSignedCurrentContract, readPartnerPlatformSettings, signableContract } from "@/lib/partner-platform";
import { contractSummary } from "@/lib/partner-platform-contract";
import { readPayoutMarks } from "@/lib/partner-platform-payouts";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The label's contract as a document: the main terms on top, the full text or PDF, the signature. */
export default async function LabelContractPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) redirect("/dashboard");
  const partner = await getActivePartnerById(prisma, member.partnerId);
  if (!partner) redirect("/dashboard/releases");
  const settings = await readPartnerPlatformSettings(prisma, partner.id);
  const contract = signableContract(settings);
  if (!contract) redirect("/dashboard/label");
  const signed = memberSignedCurrentContract(member, settings);
  const marks = await readPayoutMarks(prisma, partner.id);
  const own = marks.shares[session.user.id];
  const accepted = marks.shareHistory[session.user.id]?.at(-1)?.from ?? null;
  const summary = contractSummary({ ...contract.terms, artistShare: own ?? contract.terms.artistShare }, partner.brandName);
  if (own !== undefined && own !== contract.terms.artistShare) {
    summary.push(`Ваши особые условия: доля ${own}% вместо ${contract.terms.artistShare}% по договору${accepted ? `, приняты ${new Date(accepted).toLocaleDateString("ru-RU")}` : ""}`);
  }
  return (
    <DashboardShell>
      <LabelContractDocument
        brandName={partner.brandName}
        title={contract.title}
        version={contract.version}
        updatedAt={contract.updatedAt}
        summary={summary}
        text={contract.text}
        fileUrl={contract.file?.url ?? null}
        signed={signed}
        signedAt={signed ? member.contractSignedAt : null}
        signedName={signed ? member.signedName : null}
      />
    </DashboardShell>
  );
}
