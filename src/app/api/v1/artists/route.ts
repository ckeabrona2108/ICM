import { apiArtists, apiJson, readPaging, withPartnerApi } from "@/lib/partner-api-v1";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withPartnerApi(request, async (context) => apiJson(await apiArtists(context, readPaging(request))));
}
