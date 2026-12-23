"use client";

import Image from "next/image";
import Link from "next/link";

import { usePartnerLoginBrand } from "@/components/auth/partner-login-brand";

/** The logo on top of the auth pages: the label's on its address, ours on our site. */
export function AuthBrandLogo() {
  const partner = usePartnerLoginBrand();
  if (partner) {
    return (
      <div className="flex flex-col items-center gap-3">
        {partner.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- partner logos live on any https host
          <img src={partner.logoUrl} alt={partner.brandName} className="h-14 w-14 rounded-2xl object-contain" />
        ) : (
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl text-[24px] font-bold text-white" style={{ background: partner.accentColor }}>
            {partner.brandName.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="text-[15px] font-semibold tracking-wide text-white">{partner.brandName}</span>
      </div>
    );
  }
  return (
    <Link href="/" className="flex items-center">
      <Image src="/brand/logo.png" alt="ICECREAMMUSIC" width={317} height={400} priority className="h-12 w-auto object-contain" />
    </Link>
  );
}
