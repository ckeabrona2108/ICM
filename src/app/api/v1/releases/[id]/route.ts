import { apiError, apiJson, apiRelease, withPartnerApi } from "@/lib/partner-api-v1";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  return withPartnerApi(request, async (context) => {
    const release = await apiRelease(context, params.id);
    return release ? apiJson(release) : apiError(404, "not_found", "Релиз не найден.");
  });
}
