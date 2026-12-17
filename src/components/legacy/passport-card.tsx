import type { PassportBadge, PassportData } from "@/lib/legacy/passport";
import { RARITY_STYLES } from "@/lib/legacy/rarity";
import { LegacyEmblem, LevelEmblem } from "./emblem";

export const PASSPORT_THEMES: Record<string, { accent: string; peak: string; base: string }> = {
  classic: { accent: "#d8c6ff", peak: "#382b57", base: "#151123" },
  aurora: { accent: "#a7f4e8", peak: "#16444a", base: "#10242e" },
  portfolio: { accent: "#daf5ad", peak: "#36482b", base: "#171e17" },
  gold: { accent: "#ffe1a0", peak: "#59402d", base: "#2b1915" },
  legacy: { accent: "#f7baff", peak: "#513658", base: "#271633" },
  black: { accent: "#edca8d", peak: "#2b2926", base: "#111111" }
};

const formatter = new Intl.NumberFormat("ru-RU");
const dateFormatter = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function passportInitials(name: string) {
  return name.trim().split(/\s+/u).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase() || "IC";
}

export function passportAvatarUrl(url: string | null) {
  if (!url || url.includes("\\")) return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.href : null;
  } catch {
    return null;
  }
}

export function passportMetrics(data: PassportData) {
  const values: Array<{ label: string; value: string }> = [];
  if (data.xp !== undefined) values.push({ label: "Карьерный опыт", value: `${formatter.format(data.xp)} XP` });
  if (data.joined) {
    const date = new Date(data.joined);
    if (!Number.isNaN(date.getTime())) values.push({ label: "В ICECREAMMUSIC с", value: dateFormatter.format(date) });
  }
  if (data.releases !== undefined) values.push({ label: "Выпущено релизов", value: data.releases });
  if (data.streams !== undefined) values.push({ label: "Прослушивания", value: data.streams });
  if (data.countries !== undefined) values.push({ label: "Страны слушателей", value: data.countries });
  if (data.achievements) values.push({ label: "Достижения", value: `${data.achievements.unlocked} / ${data.achievements.total}` });
  return [...values, ...(data.partnerStats ?? [])];
}

export function LegacyPassportBadge({ badge, caption = false }: { badge: PassportBadge; caption?: boolean }) {
  return (
    <div className="flex shrink-0 flex-col items-center gap-1" data-passport-badge={badge.id}>
      <LegacyEmblem size={58} icon={badge.icon} rarity={badge.rarity} title={badge.title} still />
      {caption ? (
        <span className="max-w-28 text-center text-xs font-medium leading-tight" style={{ color: RARITY_STYLES[badge.rarity].colors[0] }}>{badge.title}</span>
      ) : null}
    </div>
  );
}

export function LegacyPassportCard({ data }: { data: PassportData }) {
  const theme = PASSPORT_THEMES[data.theme] ?? PASSPORT_THEMES.classic;
  const metrics = passportMetrics(data);
  const avatar = passportAvatarUrl(data.avatar);
  return (
    <article
      className="relative isolate overflow-hidden rounded-[26px] border border-white/15 p-5 text-[#fbf8ff] sm:p-8"
      style={{ background: `radial-gradient(ellipse at 82% 0%, ${theme.peak} 0%, transparent 65%), ${theme.base}` }}
    >
      <div aria-hidden className="pointer-events-none absolute -right-36 -top-36 -z-10 size-[520px] rounded-full opacity-25"
        style={{ background: "repeating-radial-gradient(circle, transparent 0 21px, #ffffff35 22px 23px, transparent 24px 31px)" }} />
      <p className="text-xs font-bold tracking-[0.16em]" style={{ color: theme.accent }}>ICECREAMMUSIC LEGACY</p>
      <div className="mt-7 flex flex-wrap items-center gap-4 sm:gap-5">
        <div className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-white/10 text-lg font-bold ring-1 ring-white/25 sm:size-[76px]">
          <span aria-hidden>{passportInitials(data.name)}</span>
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element -- from the account avatar; can use an arbitrary HTTPS host
            <img src={avatar} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" />
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-[clamp(1.75rem,4vw,3rem)] font-bold leading-[1.05] tracking-[-0.045em]">{data.name}</h2>
          {data.levelTitle ? <p className="mt-2 text-sm font-medium" style={{ color: theme.accent }}>Уровень {data.level} · {data.levelTitle}</p> : null}
        </div>
        {data.level ? <div data-passport-level=""><LevelEmblem size={58} level={data.level} ownerType={data.ownerType} still /></div> : null}
      </div>
      {data.specialties?.length ? <p className="mt-4 text-sm text-white/75">{data.specialties.join(" · ")}</p> : null}
      {metrics.length ? (
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {metrics.map(({ label, value }) => (
            <div key={label} className="min-w-0 rounded-xl border border-white/10 bg-black/15 p-3">
              <dt className="text-xs text-white/65">{label}</dt>
              <dd className="mt-1 break-words text-sm font-semibold sm:text-base">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {data.featured?.length ? (
        <section className="mt-6 space-y-3">
          <h3 className="text-xs font-semibold text-white/70">Избранные достижения</h3>
          <div className="flex flex-wrap gap-3 sm:gap-4">{data.featured.map((badge) => <LegacyPassportBadge key={badge.id} badge={badge} caption />)}</div>
        </section>
      ) : null}
      {data.rarest ? (
        <section className="mt-6 flex items-center gap-3">
          <LegacyPassportBadge badge={data.rarest} />
          <div>
            <h3 className="text-xs text-white/65">Самая редкая награда</h3>
            <p className="mt-0.5 text-sm font-semibold">{data.rarest.title}</p>
          </div>
        </section>
      ) : null}
      {data.progress ? (
        <div className="mt-6 space-y-2.5">
          <p className="text-xs text-white/75">{data.progress.remaining != null ? `До нового уровня · ${formatter.format(data.progress.remaining)} XP` : "Максимальный уровень"}</p>
          <div className="h-1 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-label="Прогресс до нового уровня" aria-valuenow={data.progress.percent}>
            <div className="h-full rounded-full" style={{ width: `${data.progress.percent}%`, background: theme.accent }} />
          </div>
        </div>
      ) : null}
      <p className="mt-7 border-t border-white/15 pt-4 text-[10px] font-semibold tracking-[0.15em] text-white/75">{data.slogan}</p>
    </article>
  );
}
