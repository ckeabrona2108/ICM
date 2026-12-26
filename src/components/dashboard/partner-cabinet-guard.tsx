"use client";

import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import styles from "./partner-cover.module.css";
import type { CabinetAppearance } from "@/lib/partner-appearance";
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
export function PartnerCover({ url, light, shade, blur, position, preview }: {
  url: string;
  light: boolean;
  preview?: boolean;
} & Pick<CabinetAppearance, "shade" | "blur" | "position">) {
  // One mask on the whole block: picture and shade fade out together, so there is no edge
  // where the picture ends and the page background begins.
  const fade = "linear-gradient(180deg, #000 0%, rgba(0,0,0,0.85) 35%, rgba(0,0,0,0.35) 70%, transparent 100%)";
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-x-0 top-0 -z-10 overflow-hidden ${preview ? "h-full" : "h-[560px]"}`}
      style={{ maskImage: fade, WebkitMaskImage: fade }}
    >
      <div
        key={url}
        className={`absolute inset-0 bg-cover ${styles.photo}`}
        style={{
          backgroundImage: `url(${JSON.stringify(url)})`,
          backgroundPosition: position,
          filter: `blur(${blur}px)`,
          opacity: light ? 0.22 : 0.5
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background: light
            ? `linear-gradient(180deg, rgba(244,245,249,${(shade - 20) / 100}), rgba(244,245,249,${(shade + 5) / 100}))`
            : `linear-gradient(180deg, rgba(12,12,13,${shade / 100}), rgba(12,12,13,${Math.min(1, (shade + 20) / 100)}))`
        }}
      />
    </div>
  );
}
