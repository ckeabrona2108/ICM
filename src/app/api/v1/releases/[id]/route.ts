import { apiReleaseErrorResponse, apiReleaseView, apiUpdateRelease, isApiDraft } from "@/lib/partner-api-releases";
import { apiError, apiJson, apiRelease, withPartnerApi } from "@/lib/partner-api-v1";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  return withPartnerApi(request, async (context) => {
    const release = await apiRelease(context, params.id);
    if (release) return apiJson(release);
    // A draft created through the API, not sent yet: its data and what still blocks sending.
    if (await isApiDraft(context, params.id)) return apiJson(await apiReleaseView(context, params.id));
    return apiError(404, "not_found", "Релиз не найден.");
  });
}

/** The whole release body again (as for POST /releases): replaces a draft or a release sent back. */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  return withPartnerApi(
    request,
    async (context) => {
      try {
        return apiJson(await apiUpdateRelease(context, params.id, await request.json().catch(() => null)));
      } catch (error) {
        const response = apiReleaseErrorResponse(error);
        if (response) return response;
        throw error;
      }
    },
    { write: true }
  );
}
