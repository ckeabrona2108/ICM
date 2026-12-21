import type { Metadata } from "next";

import { IcmHeader } from "@/components/landing/icm-header";
import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { GlazePluginShowcase } from "@/components/plugins/glaze-plugin-showcase";
import { SectionTitle } from "@/components/landing-v2/sections-v2";
import { SiteFooter } from "@/components/landing-v2/site-footer";

const DESCRIPTION =
  "GLAZE Vocal и GLAZE Downloader — плагины для артистов и битмейкеров. VST3/AU для macOS и Windows.";

export const metadata: Metadata = {
  title: "Плагины GLAZE",
  description: DESCRIPTION,
  alternates: {
    canonical: "/plugins"
  },
  openGraph: {
    type: "website",
    url: "/plugins",
    title: "Плагины GLAZE",
    description: DESCRIPTION,
    images: [{ url: "/plugins/glaze-vocal.webp", width: 1536, height: 1024 }]
  }
};

export default function PluginsPage() {
  return (
    <main className="relative min-h-screen w-full max-w-full overflow-x-clip bg-[linear-gradient(180deg,#0a0b12_0%,#0a0b12_60%,#090a10_100%)] text-white">
      <LandingScrollUnlock />
      <IcmHeader />
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[min(1100px,100%)] -translate-x-1/2 rounded-full bg-[#7b61ff]/14 blur-[150px]" aria-hidden />

      <section className="relative mx-auto max-w-7xl px-6 pb-24 pt-[7rem] sm:px-8 sm:pt-36">
        <SectionTitle
          as="h1"
          size="hero"
          first="Плагины, которые"
          second="экономят часы в студии"
          text="Чистый вокал одной ручкой и любой бит с YouTube прямо в проекте. Работают в FL Studio, Ableton, Logic и других DAW."
        />
        <GlazePluginShowcase className="mt-14" />
      </section>
      <SiteFooter />
    </main>
  );
}
