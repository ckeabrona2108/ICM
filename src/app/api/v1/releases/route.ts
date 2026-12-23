import { apiError, apiJson, apiReleases, withPartnerApi } from "@/lib/partner-api-v1";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withPartnerApi(request, async (context) => {
    const result = await apiReleases(context, request);
    return result ? apiJson(result) : apiError(400, "bad_status", "status: awaiting_payment, review, returned, moderation, approved, changes_required или rejected.");
  });
}
