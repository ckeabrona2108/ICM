import { renderBeatLicense } from "@/lib/beat-license-pdf";
import { beatLicenseData } from "@/lib/beat-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The licence agreement as a PDF, once the files are delivered. */
export async function GET(_request: Request, { params }: { params: { token: string } }) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const data = await beatLicenseData(params.token);
  if (!data) return new Response("Лицензия появится, когда партнёр подтвердит оплату.", { status: 404 });
  const pdf = await renderBeatLicense(data);
  const name = `Лицензия ${data.number} — ${data.beatTitle}.pdf`.replace(/[\p{C}\\/:*?"<>|]/gu, "");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store"
    }
  });
}
