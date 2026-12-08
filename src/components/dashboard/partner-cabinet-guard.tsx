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
  // One mask on the whole block: picture and shade fade out together, so there is no edge
  // where the picture ends and the page background begins.
  const fade = "linear-gradient(180deg, #000 0%, rgba(0,0,0,0.85) 35%, rgba(0,0,0,0.35) 70%, transparent 100%)";
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px] overflow-hidden"
      style={{ maskImage: fade, WebkitMaskImage: fade }}
    >
      <div
        className={cn("absolute inset-0 bg-cover bg-center", light ? "opacity-[0.22]" : "opacity-[0.5]")}
        style={{ backgroundImage: `url(${JSON.stringify(url)})` }}
      />
      <div
        className="absolute inset-0"
        style={{
          background: light
            ? "linear-gradient(180deg, rgba(244,245,249,0.35), rgba(244,245,249,0.6))"
            : "linear-gradient(180deg, rgba(9,11,22,0.55), rgba(9,11,22,0.75))"
        }}
      />
    </div>
  );
}
