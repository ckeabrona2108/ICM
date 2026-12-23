import { apiCheckCodes, apiReleaseErrorResponse } from "@/lib/partner-api-releases";
import { apiJson, withPartnerApi } from "@/lib/partner-api-v1";

export const dynamic = "force-dynamic";

/** ?upc=…&isrc=…: format check and whether the code is already in our catalogue. */
export async function GET(request: Request) {
  return withPartnerApi(request, async (context) => {
    try {
      return apiJson(await apiCheckCodes(context, new URL(request.url).searchParams));
    } catch (error) {
      const response = apiReleaseErrorResponse(error);
      if (response) return response;
      throw error;
    }
  });
}
