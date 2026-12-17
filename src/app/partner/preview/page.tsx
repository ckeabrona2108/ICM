import { redirect } from "next/navigation";

/** The preview moved into the cabinet, so it also works on the partner's own address. */
export default function LegacyShowcasePreviewPage({ searchParams }: { searchParams?: { service?: string } }) {
  const service = searchParams?.service;
  redirect(`/dashboard/partner/showcase/preview${service ? `?service=${encodeURIComponent(service)}` : ""}`);
}
