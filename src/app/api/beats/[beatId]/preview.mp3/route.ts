import { beatPreviewResponse } from "@/lib/beat-store";
import { requirePartner } from "@/lib/partner-studio-auth";

export const dynamic = "force-dynamic";

/** The tagged preview of a beat on a published showcase, or in its partner's own preview. */
export async function GET(request: Request, { params }: { params: { beatId: string } }) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  // Only the cabinet preview sends cookies along; a visitor's player plays the published beat.
  const viewer = request.headers.get("cookie") ? await requirePartner() : null;
  return beatPreviewResponse(params.beatId, viewer && "partner" in viewer ? viewer.partner.id : null);
}
