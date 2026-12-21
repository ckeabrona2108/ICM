import Image from "next/image";

import type { GuideCategory } from "@/lib/guide-types";

type Shot = { src: string; phone?: boolean };

/** Colour per section and a few cabinet screens per section, so neighbouring cards differ. */
const BY_CATEGORY: Record<GuideCategory, { tone: string; alt: string; shots: Shot[] }> = {
  release: {
    alt: "from-[#9a7bff] to-[#3b1f8f]",
    tone: "from-[#7b61ff] to-[#2a1f7a]",
    shots: [{ src: "/landing/cabinet-v2/releases.webp" }, { src: "/landing/cabinet-v2/smartlinks.webp" }, { src: "/landing/cabinet-v2/publiclink.webp", phone: true }]
  },
  prep: {
    alt: "from-[#f2b45c] to-[#a8335a]",
    tone: "from-[#f08a5d] to-[#8a2a6b]",
    shots: [{ src: "/landing/cabinet-v2/design.webp" }, { src: "/landing/cabinet-v2/aistudio.webp" }]
  },
  promo: {
    alt: "from-[#ff7eb6] to-[#7a2bb5]",
    tone: "from-[#e66aa8] to-[#5b2bb5]",
    shots: [{ src: "/landing/cabinet-v2/promo.webp" }, { src: "/landing/cabinet-v2/playlists.webp" }, { src: "/landing/cabinet-v2/publiclink.webp", phone: true }, { src: "/landing/cabinet-v2/statistics.webp" }]
  },
  money: {
    alt: "from-[#5ee0c8] to-[#1f5fd6]",
    tone: "from-[#52d0ff] to-[#1f4fd6]",
    shots: [{ src: "/landing/cabinet-v2/finance.webp" }, { src: "/landing/cabinet-v2/statistics.webp" }]
  }
};

/** Hand-picked covers for the guides shown on the main page. */
const BY_SLUG: Record<string, Shot> = {
  "pitching-reliza": { src: "/landing/cabinet-v2/promo.webp" },
  "smart-ssylka-dlya-muzyki": { src: "/landing/cabinet-v2/publiclink.webp", phone: true },
  "skolko-platit-yandex-muzyka-za-proslushivanie": { src: "/landing/cabinet-v2/finance.webp" }
};

function hash(value: string) {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function guideCover(slug: string, category: GuideCategory) {
  const set = BY_CATEGORY[category] ?? BY_CATEGORY.release;
  const h = hash(slug);
  return { tone: (h >> 3) % 2 ? set.alt : set.tone, shot: BY_SLUG[slug] ?? set.shots[h % set.shots.length] };
}

/**
 * The gradient cover with a tilted cabinet screen, as on the main page.
 * The parent should carry `group` so the screen lifts on hover (mouse only).
 */
export function GuideCover({
  slug,
  category,
  className = "h-48",
  priority = false
}: {
  slug: string;
  category: GuideCategory;
  className?: string;
  priority?: boolean;
}) {
  const { tone, shot } = guideCover(slug, category);
  const move = "transition-transform duration-700 ease-[cubic-bezier(0.23,1,0.32,1)]";
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br ${tone} ${className}`}>
      <div className="absolute inset-0 [background:radial-gradient(70%_80%_at_80%_100%,rgba(255,255,255,0.25),transparent_70%)]" />
      {shot.phone ? (
        <div
          className={`absolute bottom-[-40%] right-8 h-[260px] w-[120px] rotate-[8deg] overflow-hidden rounded-[22px] border-[3px] border-black/40 shadow-[0_20px_40px_-10px_rgba(0,0,0,0.6)] ${move} [@media(hover:hover)]:group-hover:-translate-y-2 [@media(hover:hover)]:group-hover:rotate-[4deg]`}
        >
          <Image src={shot.src} alt="" fill sizes="120px" priority={priority} className="object-cover object-top" />
        </div>
      ) : (
        <div
          className={`absolute bottom-[-30%] left-[22%] h-[200px] w-[340px] rotate-[-6deg] overflow-hidden rounded-xl border border-white/20 shadow-[0_20px_40px_-10px_rgba(0,0,0,0.6)] ${move} [@media(hover:hover)]:group-hover:-translate-y-2 [@media(hover:hover)]:group-hover:rotate-[-3deg]`}
        >
          <Image src={shot.src} alt="" fill sizes="340px" priority={priority} className="object-cover object-left-top" />
        </div>
      )}
    </div>
  );
}
