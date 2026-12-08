import type { Metadata } from "next";

import { buildSmartLinkMetadata, SmartLinkPublicView } from "@/components/smart-link/smart-link-public-view";
import { decodeSmartLinkSlug } from "@/lib/smart-link-urls";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  return buildSmartLinkMetadata(decodeSmartLinkSlug(params.slug));
}

export default async function SmartLinkPublicPage({
  params,
  searchParams
}: {
  params: { slug: string };
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  return <SmartLinkPublicView slug={decodeSmartLinkSlug(params.slug)} searchParams={searchParams} />;
}
