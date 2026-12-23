import { headers } from "next/headers";
import type { ReactNode } from "react";

import { PartnerAuthBackdrop } from "@/components/auth/partner-auth-backdrop";
import { PartnerLoginBrandProvider } from "@/components/auth/partner-login-brand";
import { getActivePartnerBySlug, readPartnerSlugFromHost } from "@/lib/partner-account";
import { readPartnerPlatformAccess, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";

/** Password recovery on a label's address: the label's logo, name and background, none of ours. */
export async function PartnerAuthBrandLayout({ children }: { children: ReactNode }) {
  const slug = readPartnerSlugFromHost(headers().get("host"));
  const partner = slug ? await getActivePartnerBySlug(prisma, slug).catch(() => null) : null;
  if (!partner) return <>{children}</>;
  const [access, settings] = await Promise.all([readPartnerPlatformAccess(prisma, partner.id).catch(() => null), readPartnerPlatformSettings(prisma, partner.id).catch(() => null)]);
  const look = access?.open ? settings?.look ?? null : null;
  return (
    <PartnerLoginBrandProvider brand={{ brandName: partner.brandName, logoUrl: partner.logoUrl, accentColor: partner.accentColor, tagline: partner.tagline }}>
      {look ? <PartnerAuthBackdrop imageUrl={look.backgroundUrl} videoUrl={look.backgroundVideoUrl} theme={look.theme} /> : null}
      {children}
    </PartnerLoginBrandProvider>
  );
}
