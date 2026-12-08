import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { PartnerLoginBrandProvider } from "@/components/auth/partner-login-brand";
import { authOptions } from "@/lib/auth";
import { getActivePartnerBySlug, readPartnerSlugFromHost } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * On a partner subdomain the sign-in page carries the partner's name and logo. A subdomain with no
 * active partner behind it (a typo, a partner switched off) sends people to the main sign-in.
 */
export default async function LoginLayout({ children }: { children: ReactNode }) {
  const slug = readPartnerSlugFromHost(headers().get("host"));
  if (!slug) return children;

  const partner = await getActivePartnerBySlug(prisma, slug).catch((error) => {
    console.error("[login] partner unavailable", error);
    return null;
  });
  if (!partner) redirect("https://www.icecreammusic.net/login");
  // The session is shared with www: someone already signed in goes straight to the cabinet.
  if (await getServerSession(authOptions).catch(() => null)) redirect("/dashboard");

  return (
    <PartnerLoginBrandProvider
      brand={{ brandName: partner.brandName, logoUrl: partner.logoUrl, accentColor: partner.accentColor, tagline: partner.tagline }}
    >
      {children}
    </PartnerLoginBrandProvider>
  );
}
