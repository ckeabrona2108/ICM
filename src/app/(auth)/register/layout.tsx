import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { PartnerAuthBackdrop } from "@/components/auth/partner-auth-backdrop";
import { PartnerRegisterForm } from "@/components/auth/partner-register-form";
import { authOptions } from "@/lib/auth";
import { getActivePartnerBySlug, readPartnerSlugFromHost, refreshConnectedPartnerDomains } from "@/lib/partner-account";
import { readPartnerPlatformAccess, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * On a partner's address sign-up is the partner platform's: his logo, texts and background, and the
 * new account becomes his artist. A partner whose platform is not paid for has no sign-up.
 */
export default async function RegisterLayout({ children }: { children: ReactNode }) {
  await refreshConnectedPartnerDomains(prisma);
  const slug = readPartnerSlugFromHost(headers().get("host"));
  if (!slug) return children;
  const partner = await getActivePartnerBySlug(prisma, slug).catch(() => null);
  if (!partner) redirect("https://www.icecreammusic.net/register");
  if (await getServerSession(authOptions).catch(() => null)) redirect("/dashboard");
  const [access, settings] = await Promise.all([readPartnerPlatformAccess(prisma, partner.id), readPartnerPlatformSettings(prisma, partner.id)]);
  if (!access.open || !settings.liveContract) redirect("/login");
  return (
    <>
      <PartnerAuthBackdrop imageUrl={settings.look.backgroundUrl} videoUrl={settings.look.backgroundVideoUrl} theme={settings.look.theme} />
      <PartnerRegisterForm brandName={partner.brandName} logoUrl={partner.logoUrl} accentColor={partner.accentColor} title={settings.look.loginTitle} />
    </>
  );
}
