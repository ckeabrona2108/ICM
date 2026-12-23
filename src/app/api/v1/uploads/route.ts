import { apiCreateUpload, apiReleaseErrorResponse } from "@/lib/partner-api-releases";
import { apiJson, withPartnerApi } from "@/lib/partner-api-v1";

export const dynamic = "force-dynamic";

/** { kind: "audio" | "cover", fileName, contentType }: a one-time PUT address for one file. */
export async function POST(request: Request) {
  return withPartnerApi(
    request,
    async (context) => {
      try {
        return apiJson(await apiCreateUpload(context, await request.json().catch(() => null)), 201);
      } catch (error) {
        const response = apiReleaseErrorResponse(error);
        if (response) return response;
        throw error;
      }
    },
    { write: true }
  );
}
