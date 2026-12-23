import type { PartnerPlatformTheme } from "@/lib/partner-platform";
import { PLATFORM_THEME_SPECS } from "@/lib/partner-platform-themes";

/**
 * The partner platform's own background behind sign-in and sign-up: its theme, and a picture or a
 * looping muted video on top, darkened so the form stays readable. (The form itself stays dark:
 * the light theme lightens the cabinet, not the sign-in page.)
 */
export function PartnerAuthBackdrop({ imageUrl, videoUrl, theme = "night" }: { imageUrl: string | null; videoUrl: string | null; theme?: PartnerPlatformTheme }) {
  const spec = PLATFORM_THEME_SPECS[theme];
  const background = spec.light ? PLATFORM_THEME_SPECS.night.background : spec.background;
  if (!imageUrl && !videoUrl && theme === "night") return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-[5] overflow-hidden" style={{ background }}>
      {videoUrl ? (
        <video autoPlay muted loop playsInline preload="auto" poster={imageUrl ?? undefined} className="absolute inset-0 h-full w-full object-cover">
          <source src={videoUrl} />
        </video>
      ) : imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- partner pictures live on our storage or any https host
        <img src={imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : null}
      {imageUrl || videoUrl ? (
        <>
          <div className="absolute inset-0 bg-[#05050a]/60" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#05050a]/70 via-[#05050a]/35 to-[#05050a]/90" />
        </>
      ) : null}
    </div>
  );
}
