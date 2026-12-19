import { beatDownloadResponse } from "@/lib/beat-store";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** A file of a delivered licence: counted, and only while the link is valid. */
export async function GET(request: Request, { params }: { params: { token: string; kind: string } }) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const rate = enforceRateLimit({ key: `beat-download:${getRequestIp(request)}`, limit: 40, windowMs: 60 * 60_000 });
  if (rate) return rate;
  return beatDownloadResponse(params.token, params.kind);
}
