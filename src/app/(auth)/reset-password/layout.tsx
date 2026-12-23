import type { ReactNode } from "react";

import { PartnerAuthBrandLayout } from "@/components/auth/partner-auth-brand-layout";

export const dynamic = "force-dynamic";

export default function Layout({ children }: { children: ReactNode }) {
  return <PartnerAuthBrandLayout>{children}</PartnerAuthBrandLayout>;
}
