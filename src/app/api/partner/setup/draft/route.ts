import { requirePartner } from "@/lib/partner-studio-auth";
import { experienceDraft } from "@/lib/partner-experience";
import { storeExperience } from "@/lib/partner-experience-server";
export async function PUT(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true")
    return new Response(null, { status: 404 });
  const auth = await requirePartner("Нет доступа к настройке");
  if ("error" in auth) return auth.error;
  const body = await request.text();
  if (body.length > 200000) return new Response(null, { status: 413 });
  const parsed = experienceDraft.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(body))
      .catch(() => null),
  );
  if (!parsed.success)
    return Response.json(
      { error: parsed.error.issues[0]?.message },
      { status: 400 },
    );
  await storeExperience(auth.partner.id, parsed.data);
  return Response.json({ ok: true });
}
