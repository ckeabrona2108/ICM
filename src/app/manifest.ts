import type { MetadataRoute } from "next";

import { hostBrand, letterIcon } from "@/lib/host-brand";

export const dynamic = "force-dynamic";

/** On a label's address the app saved to the home screen is the label's: its name and icon. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const brand = await hostBrand().catch(() => null);
  if (brand) {
    const icon = brand.logoUrl ?? letterIcon(brand);
    return {
      name: brand.brandName,
      short_name: brand.brandName.slice(0, 12),
      description: `Кабинет артиста ${brand.brandName}`,
      start_url: "/dashboard",
      scope: "/",
      display: "standalone",
      orientation: "portrait",
      background_color: "#0b0f1a",
      theme_color: "#0b0f1a",
      icons: [{ src: icon, sizes: "any" }]
    };
  }
  return {
    name: "ICECREAMMUSIC",
    short_name: "ICM",
    description: "Премиум-экосистема для артистов: дистрибуция, продвижение, аналитика и AI-инструменты.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b0f1a",
    theme_color: "#0b0f1a",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable"
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable"
      }
    ]
  };
}
