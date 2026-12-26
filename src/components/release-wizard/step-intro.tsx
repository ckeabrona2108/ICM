"use client";

import * as React from "react";
import Image from "next/image";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

import { useReleaseCoverSrc } from "./release-art";
import { TransferBlock } from "./step-transfer";
import { usePartnerUpload } from "./use-extras-included";
import { useWizard, type ReleaseKind, type ReleaseType } from "./wizard-context";

const TYPE_OPTIONS: Array<{ value: ReleaseType; label: string; short: string; covers: string[] }> = [
  { value: "single", label: "Single", short: "1–3 трека", covers: ["moths"] },
  { value: "ep", label: "EP", short: "4–6 треков", covers: ["road", "car", "mask"] },
  { value: "album", label: "Album", short: "От 7 треков", covers: ["sheep", "car", "road", "mask"] }
];

const PLATFORMS = [
  { name: "Яндекс Музыка", src: "/landing/platforms/yandex-music.png" },
  { name: "VK Музыка", src: "/landing/platforms/vk-music.png" },
  { name: "Spotify", src: "/landing/platforms/spotify-icon.svg" },
  { name: "Apple Music", src: "/landing/platforms/apple-music.png" },
  { name: "Звук", src: "/landing/platforms/zvuk-smart-link.jpg" },
  { name: "YouTube Music", src: "/landing/platforms/youtube-music.png" }
];

/**
 * Example covers of the format: a tight stack that fans out once the format is chosen (or pointed at).
 * The artist's own cover takes the front place as soon as it is there.
 */
function Sleeves({ covers, own, active }: { covers: string[]; own: ReturnType<typeof useReleaseCoverSrc>; active: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative block h-[84px] [--closed:7px] [--open:12px] sm:[--open:30px] lg:[--open:34px]",
        active ? "[--step:var(--open)] [--turn:2deg]" : "[--step:var(--closed)] [--turn:0deg] [@media(hover:hover)]:group-hover:[--step:calc((var(--closed)+var(--open))/2)]"
      )}
    >
      {covers.map((name, depth) => (
        <span
          key={name}
          className="absolute left-0 top-0 size-[84px] overflow-hidden rounded-[10px] border border-white/[0.14] bg-[#222225] shadow-[0_6px_16px_-8px_rgba(0,0,0,0.9)] transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
          style={{
            zIndex: covers.length - depth,
            transform: `translateX(calc(var(--step) * ${depth})) rotate(calc(var(--turn) * ${depth})) scale(${1 - depth * 0.05})`,
            transitionDelay: active ? `${depth * 25}ms` : "0ms"
          }}
        >
          {depth === 0 && own.src ? (
            // eslint-disable-next-line @next/next/no-img-element -- blob: and data: previews of the artist's cover
            <img ref={own.ref} src={own.src} onError={own.onError} alt="" width={84} height={84} className="h-full w-full object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- a small ready-made picture
            <img src={`/wizard/covers/${name}.webp`} alt="" width={84} height={84} className="h-full w-full object-cover" />
          )}
        </span>
      ))}
    </span>
  );
}

export function StepIntro() {
  const { data, set } = useWizard();
  const partnerUpload = usePartnerUpload();
  const labelBrand = partnerUpload?.label ? partnerUpload.brandName : null;
  const cover = useReleaseCoverSrc(data.cover);

  React.useEffect(() => {
    if (data.releaseKind === "single_maxi") {
      set("releaseKind", "standard" as ReleaseKind);
    }
  }, [data.releaseKind, set]);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Формат релиза">
        {TYPE_OPTIONS.map((option) => {
          const active = data.type === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                set("type", option.value);
                set("releaseKind", "standard" as ReleaseKind);
              }}
              className={cn(
                "group relative flex items-center gap-4 rounded-2xl border bg-[#151516] p-5 text-left transition-[transform,border-color,background-color] duration-150 active:scale-[0.985] sm:flex-col sm:items-start",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b8a8ff]",
                active ? "border-[#7b61ff]" : "border-white/[0.09] hover:border-white/25"
              )}
            >
              <span className="w-[132px] shrink-0 sm:w-full">
                <Sleeves covers={option.covers} own={cover} active={active} />
              </span>
              <span className="min-w-0">
                <span className="block text-[18px] font-semibold tracking-[-0.02em] text-white">{option.label}</span>
                <span className="mt-0.5 block text-[14px] text-white/80">{option.short}</span>
              </span>
              <span
                aria-hidden
                className={cn(
                  "absolute right-4 top-4 grid size-6 place-items-center rounded-full bg-[#7b61ff] text-white transition-[opacity,transform] duration-150",
                  active ? "scale-100 opacity-100" : "scale-90 opacity-0"
                )}
              >
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-x-8 gap-y-6 rounded-2xl border border-white/[0.09] bg-[#151516] p-5 sm:p-6 md:grid-cols-3">
        <div>
          <h3 className="text-[15px] font-semibold text-white">Куда загружается релиз</h3>
          <div className="mt-3 flex gap-1.5">
            {PLATFORMS.map((platform) => (
              <Image key={platform.name} src={platform.src} alt={platform.name} title={platform.name} width={28} height={28} className="size-7 rounded-[8px] object-cover" />
            ))}
          </div>
          <p className="mt-3 text-[13px] leading-5 text-white/60">150+ площадок, среди них TikTok, Deezer, Shazam и Content ID.</p>
        </div>
        <div>
          <h3 className="text-[15px] font-semibold text-white">Какая будет статистика</h3>
          <p className="mt-3 text-[13px] leading-5 text-white/60">
            Ежедневные прослушивания по самым популярным площадкам и подробности об аудитории — прямо в кабинете.
          </p>
        </div>
        <div>
          <h3 className="text-[15px] font-semibold text-white">Какие условия</h3>
          <p className="mt-3 text-[13px] leading-5 text-white/60">
            {labelBrand
              ? `Ваша доля и выплаты — по договору с лейблом «${labelBrand}». Начисления видны в разделе с доходами.`
              : "Ваша доля: 100% на ENTERPRISE, 95% на PRO, 90% на STANDARD и разовых релизах. Вывод — от 2000 рублей."}
          </p>
        </div>
      </div>

      <TransferBlock />
    </div>
  );
}
