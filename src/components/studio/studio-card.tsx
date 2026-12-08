import { BadgePercent, Clock, MapPin } from "lucide-react";

import { formatRubles, type PartnerStudioSettings } from "@/lib/partner-studio";
import { cn } from "@/lib/utils";

/**
 * The studio's card: background picture, name, tagline, price per hour and the best discount. Shown
 * as the preview in the cabinet and as the head of the booking page.
 */
export function StudioCard({
  settings,
  brandName,
  logoUrl,
  accent,
  fallbackCover,
  large = false,
  children
}: {
  settings: Pick<PartnerStudioSettings, "title" | "tagline" | "address" | "coverUrl" | "photos" | "brandColor" | "pricePerHour" | "priceNote" | "discounts">;
  brandName: string;
  logoUrl: string | null;
  accent: string;
  fallbackCover?: string | null;
  large?: boolean;
  children?: React.ReactNode;
}) {
  const cover = settings.coverUrl || fallbackCover || "";
  const images = [...new Set([cover, ...settings.photos].filter(Boolean))];
  // Several photos fade one into the next, 5 s each, with CSS only: the card renders on the server too.
  const slide = 5;
  const total = images.length * slide;
  const visible = (100 / Math.max(1, images.length)).toFixed(2);
  const bestDiscount = settings.discounts.reduce((best, item) => Math.max(best, item.percent), 0);

  return (
    <div
      className={cn(
        "relative isolate overflow-hidden border border-white/[0.09] text-white",
        large ? "rounded-[32px] px-6 pb-7 pt-24 sm:px-10 sm:pb-10 sm:pt-40" : "rounded-[26px] px-5 pb-5 pt-20"
      )}
      style={{ background: `linear-gradient(135deg, ${accent}55, #0b0e19 70%)` }}
    >
      {images.length > 1 ? (
        <style>{`@keyframes studio-fade { 0% { opacity: 0; } ${Math.min(4, Number(visible) / 4).toFixed(2)}% { opacity: 1; } ${visible}% { opacity: 1; } ${(Number(visible) + Math.min(4, Number(visible) / 4)).toFixed(2)}% { opacity: 0; } 100% { opacity: 0; } }`}</style>
      ) : null}
      {images.map((src, index) => (
        // eslint-disable-next-line @next/next/no-img-element -- studio background from our storage
        <img
          key={src}
          src={src}
          alt=""
          className="absolute inset-0 -z-20 h-full w-full object-cover"
          style={images.length > 1 ? { opacity: index === 0 ? 1 : 0, animation: `studio-fade ${total}s linear ${index * slide - slide * 0.2}s infinite` } : undefined}
        />
      ))}
      <div
        className="absolute inset-0 -z-10"
        style={{
          background: `linear-gradient(180deg, rgba(8,10,18,0.38) 0%, rgba(8,10,18,0.68) 45%, rgba(8,10,18,0.95) 100%), radial-gradient(70% 60% at 0% 100%, ${accent}33, transparent 70%)`
        }}
      />

      <div className="flex items-center gap-2.5">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- partner logo from our storage
          <img src={logoUrl} alt="" className={cn("rounded-xl border border-white/15 bg-black/40 object-contain p-0.5", large ? "h-11 w-11" : "h-8 w-8")} />
        ) : null}
        <span className="text-[11.5px] font-semibold uppercase tracking-[0.16em] [text-shadow:0_1px_8px_rgba(0,0,0,0.6)]" style={{ color: settings.brandColor || accent }}>
          {brandName}
        </span>
      </div>
      <h2 className={cn("mt-2 font-semibold leading-[1.05] tracking-tight", large ? "text-[34px] sm:text-[52px]" : "text-[24px]")}>
        {settings.title || "Название студии"}
      </h2>
      {settings.tagline ? <p className={cn("mt-2 max-w-[560px] text-white/75", large ? "text-[16px] sm:text-[18px]" : "text-[13.5px]")}>{settings.tagline}</p> : null}

      <div className={cn("flex flex-wrap gap-2", large ? "mt-6" : "mt-4")}>
        {settings.pricePerHour > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold text-white" style={{ background: accent }}>
            <Clock className="h-3.5 w-3.5" />
            {formatRubles(settings.pricePerHour)} / час
          </span>
        ) : settings.priceNote ? (
          <span className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold text-white" style={{ background: accent }}>
            {settings.priceNote}
          </span>
        ) : null}
        {settings.pricePerHour > 0 && settings.priceNote ? (
          <span className="inline-flex items-center rounded-full border border-white/15 bg-black/35 px-3 py-1.5 text-[13px] text-white/80 backdrop-blur">
            {settings.priceNote}
          </span>
        ) : null}
        {bestDiscount > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/30 bg-emerald-400/15 px-3 py-1.5 text-[13px] font-semibold text-emerald-200 backdrop-blur">
            <BadgePercent className="h-3.5 w-3.5" />
            Скидки до −{bestDiscount}%
          </span>
        ) : null}
        {settings.address ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 py-1.5 text-[13px] text-white/80 backdrop-blur">
            <MapPin className="h-3.5 w-3.5 text-white/55" />
            {settings.address}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}
