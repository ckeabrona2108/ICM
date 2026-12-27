import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { CatalogTransferError, createTransferRequest, listUserTransfers, prepareTransferSigning, updateTransferRequest, withdrawTransferRequest } from "@/lib/catalog-transfer";
import { transferTrackCount, type CatalogTransferRequest } from "@/lib/catalog-transfer-shared";
import { getUserContractStatus } from "@/lib/contract-verification";
import { getImprintState } from "@/lib/imprint";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";
import { notifyAdminCatalogTransferRequested } from "@/lib/telegram-notifier";

export const dynamic = "force-dynamic";

/** Only our artists with a signed, approved contract (label-platform artists have none with us). */
async function artist() {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const contract = await getUserContractStatus({ prisma, userId: session.user.id }).catch(() => null);
  return { userId: session.user.id, contract };
}

function errorResponse(error: unknown) {
  if (error instanceof CatalogTransferError) return NextResponse.json({ error: error.message, errors: error.errors }, { status: 400 });
  console.error("[catalog-transfer] failed", error);
  return NextResponse.json({ error: "Не удалось сохранить заявку. Попробуйте ещё раз." }, { status: 500 });
}

export async function GET() {
  const access = await artist();
  if ("error" in access) return access.error;
  const allowed = Boolean(access.contract?.isVerified && access.contract.contractNumber);
  const imprint = allowed ? await getImprintState(access.userId).catch(() => null) : null;
  return NextResponse.json({
    requests: await listUserTransfers(prisma, access.userId),
    allowed,
    producer: allowed ? access.contract?.signerData?.fullName ?? "" : "",
    imprint: imprint?.approvedName ?? null,
    contractNumber: allowed ? access.contract?.contractNumber ?? null : null
  });
}

function requireContract(contract: { isVerified: boolean; contractNumber: number | null } | null) {
  if (contract?.isVerified && contract.contractNumber) return null;
  return NextResponse.json({ error: "Перенос каталога доступен после подписания договора в разделе «Профиль»." }, { status: 403 });
}

/** Sending the request signs its contract: the artist ticks that separately from the rights. */
async function signing(userId: string, body: Record<string, unknown> | null, request: Request) {
  if (body?.sign !== true) throw new CatalogTransferError("Прочитайте и подпишите договор на перенос. Если отметки для этого нет, обновите страницу: ответы сохранятся.");
  return prepareTransferSigning(prisma, userId, getRequestIp(request));
}

async function tellAdmin(access: { userId: string; contract: Awaited<ReturnType<typeof getUserContractStatus>> | null }, request: CatalogTransferRequest, corrected: boolean) {
  const user = await prisma.user.findUnique({ where: { id: access.userId }, select: { name: true, email: true } }).catch(() => null);
  await notifyAdminCatalogTransferRequested({
    event: corrected ? "corrected" : "new",
    contractNumber: request.contract?.number,
    artistName: access.contract?.signerData?.fullName || user?.name || user?.email || access.userId,
    previousDistributor: request.previousDistributor,
    releases: request.releases.length,
    tracks: transferTrackCount(request)
  }).catch(() => undefined);
}

export async function POST(request: Request) {
  const access = await artist();
  if ("error" in access) return access.error;
  const denied = requireContract(access.contract);
  if (denied) return denied;
  const limited = enforceRateLimit({ key: `catalog-transfer:create:${access.userId}`, limit: 10, windowMs: 60 * 60_000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    const created = await createTransferRequest(prisma, { userId: access.userId, input: body ?? {}, signing: await signing(access.userId, body, request) });
    await tellAdmin(access, created, false);
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

/** { requestId, previousDistributor, releases, consent, sign } — edit while on review or sent back. */
export async function PUT(request: Request) {
  const access = await artist();
  if ("error" in access) return access.error;
  const denied = requireContract(access.contract);
  if (denied) return denied;
  const limited = enforceRateLimit({ key: `catalog-transfer:update:${access.userId}`, limit: 30, windowMs: 60 * 60_000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    const before = (await listUserTransfers(prisma, access.userId)).find((item) => item.id === body?.requestId)?.status;
    const updated = await updateTransferRequest(prisma, { userId: access.userId, requestId: String(body?.requestId ?? ""), input: body ?? {}, signing: await signing(access.userId, body, request) });
    if (before === "changes") await tellAdmin(access, updated, true);
    return NextResponse.json({ request: updated });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  const access = await artist();
  if ("error" in access) return access.error;
  const requestId = new URL(request.url).searchParams.get("requestId") ?? "";
  try {
    return NextResponse.json({ request: await withdrawTransferRequest(prisma, { userId: access.userId, requestId }) });
  } catch (error) {
    return errorResponse(error);
  }
}
