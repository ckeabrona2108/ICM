import { apiError, apiJson, apiStats, withPartnerApi } from "@/lib/partner-api-v1";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withPartnerApi(request, async (context) => {
    const stats = await apiStats(context, request);
    return stats ? apiJson(stats) : apiError(400, "bad_period", "from и to — даты YYYY-MM-DD, не больше года; releaseId — id релиза.");
  });
}
