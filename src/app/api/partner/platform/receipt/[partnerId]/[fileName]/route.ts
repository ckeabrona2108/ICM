import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { getPlatformMedia, parsePlatformReceiptPath, PLATFORM_RECEIPT_PATH } from "@/lib/partner-platform-media";
import { readPayoutMarks } from "@/lib/partner-platform-payouts";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * A receipt of a label expense. Only the label itself, the artist the expense is on and our
 * admins see it; anyone else, even with the address, gets 404.
 */
export async function GET(request: Request, { params }: { params: { partnerId: string; fileName: string } }) {
  const address = `${PLATFORM_RECEIPT_PATH}/${params.partnerId}/${params.fileName}`;
  const parsed = parsePlatformReceiptPath(address);
  const session = await getServerSession(authOptions);
  if (!parsed || !session?.user?.id) return new Response(null, { status: 404 });
  const userId = session.user.id;
  const isAdmin = Boolean((session.user as { isAdmin?: boolean }).isAdmin);
  let allowed = isAdmin;
  if (!allowed) {
    const partner = await getActivePartnerAccount(prisma, userId).catch(() => null);
    allowed = partner?.id === parsed.partnerId;
  }
  if (!allowed) {
    const marks = await readPayoutMarks(prisma, parsed.partnerId);
    allowed = marks.expenses.some((expense) => expense.receiptUrl === address && expense.artistUserId === userId);
  }
  if (!allowed) return new Response(null, { status: 404 });
  const file = await getPlatformMedia(parsed.partnerId, parsed.fileName, request.headers.get("range"), { private: true }).catch(() => null);
  if (!file) return new Response(null, { status: 404 });
  return new Response(file.body, {
    status: file.status ?? 200,
    headers: { ...(file.headers ?? {}), "Content-Type": file.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }
  });
}
