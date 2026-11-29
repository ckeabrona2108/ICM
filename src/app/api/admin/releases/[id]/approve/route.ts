import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { approveReleaseByAdmin, canManageReleasesSession } from "@/lib/admin-release-service";
import { checkZvonkoLink, setReleaseZvonkoLink } from "@/lib/zvonko-link-service";
import { checkReleaseTrackIsrcs, saveReleaseTrackIsrcs } from "@/lib/track-isrc";

export async function POST(
  request: Request,
  context: { params: { id: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const releaseId = context.params.id?.trim();
  if (!releaseId) {
    return NextResponse.json({ error: "Release id is required" }, { status: 400 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const upc =
    payload && typeof payload === "object" && "upc" in payload
      ? String((payload as { upc?: unknown }).upc ?? "")
      : "";

  // Optional Zvonko smart link: checked before approving, so a link of another release does not slip in.
  const zvonkoUrl =
    payload && typeof payload === "object" && "zvonkoUrl" in payload
      ? String((payload as { zvonkoUrl?: unknown }).zvonkoUrl ?? "").trim()
      : "";
  const zvonko = zvonkoUrl ? await checkZvonkoLink(zvonkoUrl, upc) : null;
  if (zvonko && !zvonko.ok) {
    return NextResponse.json({ error: zvonko.error }, { status: 400 });
  }

  // ISRC per track (optional, from Zvonko). Checked before approving and written to this release's
  // tracks first: an approved copy carries them into the original release when it is merged.
  const isrcInput = payload && typeof payload === "object" && "isrcs" in payload ? (payload as { isrcs?: unknown }).isrcs : null;
  const isrcs = await checkReleaseTrackIsrcs({ prisma, releaseId, input: isrcInput });
  if (!isrcs.ok) {
    return NextResponse.json({ error: isrcs.error }, { status: 400 });
  }
  await saveReleaseTrackIsrcs({ prisma, releaseId, entries: isrcs.entries });

  const approved = await approveReleaseByAdmin({
    prisma,
    adminId: session.user.id,
    releaseId,
    upc
  });
  if (!approved) {
    return NextResponse.json({ error: "Release not found" }, { status: 404 });
  }
  if ("error" in approved) {
    if (approved.error === "UPC_ALREADY_EXISTS") {
      return NextResponse.json(
        { error: "UPC уже используется в другом релизе." },
        { status: 409 }
      );
    }
    if (approved.error === "STATUS_TRANSITION_NOT_ALLOWED") {
      return NextResponse.json(
        { error: "Релиз нельзя принять в текущем статусе." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: approved.error },
      { status: 400 }
    );
  }

  // Approval means the internal review is complete. Public release posts and
  // follower notices are created only by a future trusted DSP confirmation.

  if (zvonko?.ok) {
    // The release is approved either way; a page that did not load is read again by the daily job.
    await setReleaseZvonkoLink({ releaseId: approved.releaseId, url: zvonkoUrl, page: zvonko.page }).catch((error) => {
      console.error("[zvonko-link] save on approve failed", { releaseId: approved.releaseId, error });
    });
  }

  const mergedFromReleaseId = "mergedFromReleaseId" in approved ? approved.mergedFromReleaseId : null;
  return NextResponse.json(
    {
      ok: true,
      releaseId: approved.releaseId,
      mergedFromReleaseId,
      status: "approved",
      message: mergedFromReleaseId
        ? "Повторная модерация принята: изменения перенесены в исходный релиз."
        : "Релиз принят."
    },
    { status: 200 }
  );
}
