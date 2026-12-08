"use client";

import * as React from "react";

/** The partner whose subdomain the sign-in page is open on; null on the main site. */
export interface PartnerLoginBrand {
  brandName: string;
  logoUrl: string | null;
  accentColor: string;
  tagline: string | null;
}

const PartnerLoginBrandContext = React.createContext<PartnerLoginBrand | null>(null);

export function PartnerLoginBrandProvider({
  brand,
  children
}: {
  brand: PartnerLoginBrand | null;
  children: React.ReactNode;
}) {
  return <PartnerLoginBrandContext.Provider value={brand}>{children}</PartnerLoginBrandContext.Provider>;
}

export function usePartnerLoginBrand(): PartnerLoginBrand | null {
  return React.useContext(PartnerLoginBrandContext);
}
