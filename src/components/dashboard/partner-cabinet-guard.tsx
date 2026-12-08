"use client";

import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { cn } from "@/lib/utils";
import { isPartnerHiddenPath, PARTNER_HOME_PATH } from "@/lib/partner-cabinet-scope";

/**
 * Partner cabinet only: sends links to hidden sections (plugins, tariffs, referrals) to the partner page,
 * and puts the partner's colour scheme on <html> so menus rendered into document.body follow it too.
 */
export function PartnerCabinetGuard({ theme }: { theme: "dark" | "light" }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const hidden = isPartnerHiddenPath(pathname);

  React.useEffect(() => {
    if (hidden) router.replace(PARTNER_HOME_PATH);
  }, [hidden, router]);

  React.useEffect(() => {
    const root = document.documentElement;
    root.dataset.partnerTheme = theme;
    return () => {
      delete root.dataset.partnerTheme;
    };
  }, [theme]);

  return null;
}

/**
 * The partner's picture behind the page header ("Добрый день", the page title): darkened and fading
 * out downwards so it never competes with the content. It scrolls away with the page.
 */
export function PartnerCover({ url, light }: { url: string; light: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] overflow-hidden">
      <div
        className={cn("absolute inset-0 bg-cover bg-center", light ? "opacity-[0.22]" : "opacity-[0.38]")}
        style={{
          backgroundImage: `url(${JSON.stringify(url)})`,
          maskImage: "linear-gradient(180deg, #000 0%, rgba(0,0,0,0.75) 45%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(180deg, #000 0%, rgba(0,0,0,0.75) 45%, transparent 100%)"
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background: light
            ? "linear-gradient(180deg, rgba(244,245,249,0.25) 0%, rgba(244,245,249,0.7) 70%, #f4f5f9 100%)"
            : "linear-gradient(180deg, rgba(9,11,22,0.55) 0%, rgba(11,14,26,0.8) 70%, rgba(12,16,32,1) 100%)"
        }}
      />
    </div>
  );
}
