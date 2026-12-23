import { apiCreateApplication, apiError, apiJson, listPartnerSiteApplications, readPaging, withPartnerApi } from "@/lib/partner-api-v1";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withPartnerApi(request, async (context) => {
    const paging = readPaging(request);
    const items = await listPartnerSiteApplications(prisma, context.partner.id);
    return apiJson({ total: items.length, items: items.slice(paging.offset, paging.offset + paging.limit) });
  });
}

/** { name, contact, message?, source? }: an application left on the partner's site. */
export async function POST(request: Request) {
  return withPartnerApi(
    request,
    async (context) => {
      const result = await apiCreateApplication(context, await request.json().catch(() => null));
      if (typeof result === "string") return apiError(400, "invalid", result);
      return apiJson({ ...result, test: context.test }, 201);
    },
    { write: true }
  );
}
