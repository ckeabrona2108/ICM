import { apiCreateRelease, apiReleaseErrorResponse, listApiDrafts } from "@/lib/partner-api-releases";
import { apiError, apiJson, apiReleases, readPaging, withPartnerApi } from "@/lib/partner-api-v1";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withPartnerApi(request, async (context) => {
    // Drafts made through the API are listed only on request: ?status=draft.
    if (new URL(request.url).searchParams.get("status") === "draft") {
      const paging = readPaging(request);
      const drafts = await listApiDrafts(context.partner.id, context.partner.userId);
      return apiJson({ total: drafts.length, items: drafts.slice(paging.offset, paging.offset + paging.limit) });
    }
    const result = await apiReleases(context, request);
    return result ? apiJson(result) : apiError(400, "bad_status", "status: draft, awaiting_payment, review, returned, moderation, approved, changes_required или rejected.");
  });
}

/** Creates a draft from JSON (files from POST /uploads). Send it with POST /releases/:id/send. */
export async function POST(request: Request) {
  return withPartnerApi(
    request,
    async (context) => {
      try {
        const result = await apiCreateRelease(context, await request.json().catch(() => null));
        return apiJson({ ...result, test: context.test }, 201);
      } catch (error) {
        const response = apiReleaseErrorResponse(error);
        if (response) return response;
        throw error;
      }
    },
    { write: true }
  );
}
