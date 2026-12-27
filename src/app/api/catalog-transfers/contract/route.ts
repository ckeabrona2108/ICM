import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { CatalogTransferError, loadTransferContract, prepareTransferSigning, previewTransferContract, signTransferRequest } from "@/lib/catalog-transfer";
import { transferContractResponse } from "@/lib/catalog-transfer-contract";
import { transferTrackCount } from "@/lib/catalog-transfer-shared";
import { getUserContractStatus } from "@/lib/contract-verification";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";
import { notifyAdminCatalogTransferRequested } from "@/lib/telegram-notifier";

export const dynamic = "force-dynamic";

async function artist(needsContract = true) {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const userId = session.user.id;
  const limited = enforceRateLimit({ key: `catalog-transfer:contract:${userId}`, limit: 60, windowMs: 10 * 60_000 });
  if (limited) return { error: limited };
  if (!needsContract) return { userId, name: session.user.email ?? userId };
  const contract = await getUserContractStatus({ prisma, userId }).catch(() => null);
  if (!contract?.isVerified || !contract.contractNumber) return { error: NextResponse.json({ error: "Сначала подпишите основной договор в разделе «Профиль»." }, { status: 403 }) };
  return { userId, name: contract.signerData?.fullName || session.user.email || userId };
}

function failed(error: unknown) {
  if (error instanceof CatalogTransferError) return NextResponse.json({ error: error.message, errors: error.errors }, { status: 400 });
  console.error("[catalog-transfer] contract failed", error);
  return NextResponse.json({ error: "Не удалось открыть договор. Попробуйте ещё раз." }, { status: 500 });
}

/** GET ?requestId=… — the signed contract of the artist's own request. */
export async function GET(request: Request) {
  const access = await artist(false);
  if ("error" in access) return access.error;
  try {
    const found = await loadTransferContract(prisma, { userId: access.userId, requestId: new URL(request.url).searchParams.get("requestId") ?? "", format: "docx", forAdmin: false });
    if (!found) return NextResponse.json({ error: "Договор не найден." }, { status: 404 });
    return transferContractResponse(found, "docx");
  } catch (error) {
    return failed(error);
  }
}

/** The text to read before signing. A draft in the body, or { requestId, saved: true } for a request already sent. */
export async function POST(request: Request) {
  const access = await artist();
  if ("error" in access) return access.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    const html = await previewTransferContract(prisma, { userId: access.userId, requestId: typeof body?.requestId === "string" ? body.requestId : undefined, input: body?.saved === true ? null : body ?? {} });
    return transferContractResponse({ body: html, fileName: "" }, "html");
  } catch (error) {
    return failed(error);
  }
}

/** { requestId, sign: true } — signs the contract of a request sent before contracts came with it. */
export async function PUT(request: Request) {
  const access = await artist();
  if ("error" in access) return access.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body?.sign !== true) return NextResponse.json({ error: "Подтвердите, что подписываете договор." }, { status: 400 });
  try {
    const signing = await prepareTransferSigning(prisma, access.userId, getRequestIp(request));
    const { request: signed, fresh } = await signTransferRequest(prisma, { userId: access.userId, requestId: String(body.requestId ?? ""), signing });
    if (fresh) {
      await notifyAdminCatalogTransferRequested({
        event: "signed",
        artistName: access.name,
        previousDistributor: signed.previousDistributor,
        releases: signed.releases.length,
        tracks: transferTrackCount(signed),
        contractNumber: signed.contract?.number
      }).catch(() => undefined);
    }
    return NextResponse.json({ request: signed });
  } catch (error) {
    return failed(error);
  }
}
