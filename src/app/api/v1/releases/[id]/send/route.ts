import { apiReleaseErrorResponse, apiSendRelease } from "@/lib/partner-api-releases";
import { apiJson, withPartnerApi } from "@/lib/partner-api-v1";

export const dynamic = "force-dynamic";

/** Sends an API draft to moderation. A repeated call with the same Idempotency-Key is safe. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  return withPartnerApi(
    request,
    async (context) => {
      try {
        return apiJson(await apiSendRelease(context, params.id, request.headers.get("idempotency-key")));
      } catch (error) {
        const response = apiReleaseErrorResponse(error);
        if (response) return response;
        throw error;
      }
    },
    { write: true }
  );
}
