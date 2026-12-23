"use client";

import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { isPlatformArtistHiddenPath, PLATFORM_ARTIST_HOME_PATH } from "@/lib/partner-platform-scope";

/**
 * Artist of a partner platform: links to our products and money go to the label's home page, and
 * the label's light theme goes on <html> so menus rendered into document.body follow it too.
 */
export function PlatformArtistGuard({ theme = "dark" }: { theme?: "dark" | "light" }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const hidden = isPlatformArtistHiddenPath(pathname);
  React.useEffect(() => {
    if (hidden) router.replace(PLATFORM_ARTIST_HOME_PATH);
  }, [hidden, router]);
  React.useEffect(() => {
    if (theme !== "light") return;
    const root = document.documentElement;
    root.dataset.partnerTheme = "light";
    return () => {
      delete root.dataset.partnerTheme;
    };
  }, [theme]);
  return null;
}
