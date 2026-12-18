import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { parseShowcasePhotoPath, showcasePhotoPath } from "@/lib/partner-showcase-photo";
import { getShowcasePhoto } from "@/lib/partner-showcase-photo-storage";
import { readPublicShowcase } from "@/lib/partner-showcase";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function isPublishedPhoto(partnerId: string, exactPath: string) {
  const showcase = await prisma.partner_showcases.findUnique({
    where: { partner_id: partnerId }, select: { published_slug: true }
  });
  const visible = showcase?.published_slug ? await readPublicShowcase(showcase.published_slug) : null;
  if (!visible) return false;
  return visible.profile.coverUrl === exactPath || visible.profile.logoUrl === exactPath || visible.profile.backgroundUrl === exactPath ||
    visible.profile.studioDetails?.photos?.includes(exactPath) || visible.profile.photos.includes(exactPath) || visible.services.some((service) => service.imageUrl === exactPath) ||
    visible.portfolio.some((item) => item.coverUrl === exactPath || (item.kind === "image" && item.url === exactPath));
}

export async function GET(_request: Request, { params }: { params: { partnerId: string; fileName: string } }) {
  const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  if (process.env.PARTNERS_V2_ENABLED !== "true") return notFound();
  const exactPath = showcasePhotoPath(params.partnerId, params.fileName);
  const parsed = parseShowcasePhotoPath(exactPath);
  if (!parsed) return notFound();

  const isPublic = await isPublishedPhoto(parsed.partnerId, exactPath);
  if (!isPublic) {
    const session = await getServerSession(authOptions);
    if (!session) return notFound();
    if (session.user.role !== "ADMIN") {
      const partner = await getActivePartnerAccount(prisma, session.user.id);
      if (partner?.id !== parsed.partnerId) return notFound();
    }
  }
  const photo = await getShowcasePhoto(parsed.partnerId, parsed.fileName);
  if (!photo) return notFound();
  return new Response(photo.body, { headers: {
    "Content-Type": photo.contentType,
    "Cache-Control": isPublic ? "public, max-age=0, must-revalidate" : "private, no-store",
    "X-Content-Type-Options": "nosniff"
  } });
}
