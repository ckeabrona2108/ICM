import { getServerSession } from "next-auth";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import { partnerWorkspaceEnabled } from "@/lib/partner-project-schema";
import { PartnerProjectStorageError } from "@/lib/partner-project-storage";
import { readProjectFile } from "@/lib/partner-projects";
import { ShowcaseError } from "@/lib/partner-showcase";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const paramsSchema = z.object({ id: z.string().uuid(), fileId: z.string().uuid() });

export async function GET(request: Request, { params }: { params: { id: string; fileId: string } }) {
  if (!partnerWorkspaceEnabled()) return new Response(null, { status: 404 });
  const session = await getServerSession(authOptions);
  if (!session) return new Response(null, { status: 401, headers });
  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) return new Response(null, { status: 404, headers });
  try {
    const inline = new URL(request.url).searchParams.get("inline") === "1";
    const file = await readProjectFile(params.id, session.user.id, params.fileId, inline);
    return new Response(null, { status: 307, headers: { ...headers, Location: file.url } });
  } catch (error) {
    if (error instanceof ShowcaseError || error instanceof PartnerProjectStorageError) {
      return new Response(null, { status: error.status, headers });
    }
    console.error("[partner-projects] file download failed", error instanceof Error ? error.name : "UnknownError");
    return new Response(null, { status: 500, headers });
  }
}
