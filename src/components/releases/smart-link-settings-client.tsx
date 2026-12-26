"use client";

import * as React from "react";
import { Reorder, useDragControls } from "framer-motion";
import Link from "next/link";
import {
  AtSign,
  BellRing,
  BarChart3,
  Check,
  ChevronDown,
  ChevronLeft,
  Copy,
  ExternalLink,
  GripVertical,
  LayoutList,
  Link2,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Rss,
  Sun,
  Trash2,
  Users,
  Video,
  X
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type {
  SmartLinkAccent,
  SmartLinkBackground,
  SmartLinkPageStyle,
  SmartLinkButtonShape,
  SmartLinkContactEntry,
  SmartLinkCreditSection,
  SmartLinkFollowLinks,
  SmartLinkNewsFeedLinks,
  SmartLinkOwnerView,
  SmartLinkPixelEntry,
  SmartLinkPlatformConfig,
  SmartLinkSectionVisibility,
  SmartLinkTheme,
  SmartLinkVideoEntry
} from "@/lib/smart-link-service";
import { detectSmartLinkPlatform, getSmartLinkPlatformLabel } from "@/lib/smart-link-platforms";
import {
  getSmartLinkAccentColors,
  getSmartLinkShapeRadius,
  SMART_LINK_ACCENT_OPTIONS,
  SMART_LINK_SHAPE_OPTIONS
} from "@/lib/smart-link-appearance";
import { normalizeSmartLinkHref, safeSmartLinkHref } from "@/lib/smart-link-urls";
import { formatSmartLinkReleaseDate, isSmartLinkPrerelease } from "@/lib/smart-link-release-date";
import { CoverThumb } from "@/components/ui/cover-thumb";
import { SmartLinkPlatformIcon } from "@/components/smart-link/platform-icon";
import { uploadBrowserBlobToStorage } from "@/lib/browser-storage-upload";
import {
  checkHeaderVideoFile,
  checkHeaderVideoMetadata,
  type SmartLinkHeaderVideoSlot
} from "@/lib/smart-link-header-video";

interface SmartLinkSettingsClientProps {
  releaseId: string;
  initialData: SmartLinkOwnerView;
  /** A partner's short address (<slug>.icecreammusic.net/<code>): copied and opened instead of /l/<slug>. */
  shortUrl?: string | null;
  /** The label whose page this is (shown at the foot of the preview instead of our name). */
  brandName?: string | null;
}

interface SmartLinkDraft {
  slug: string;
  theme: SmartLinkTheme;
  background: SmartLinkBackground;
  pageStyle: SmartLinkPageStyle;
  accent: SmartLinkAccent;
  buttonShape: SmartLinkButtonShape;
  allowWaveDownload: boolean;
  seasonalDecor: boolean;
  platforms: SmartLinkPlatformConfig[];
  followLinks: SmartLinkFollowLinks;
  newsFeedLinks: SmartLinkNewsFeedLinks;
  sectionVisibility: SmartLinkSectionVisibility;
  coverVideoUrl: string;
  snippetVideoUrl: string;
  snippetVideoWideUrl: string;
  inlineVideos: SmartLinkVideoEntry[];
  creditSections: SmartLinkCreditSection[];
  contacts: SmartLinkContactEntry[];
  pixels: SmartLinkPixelEntry[];
  presaveUrl: string;
}

type TabKey = "platforms" | "content" | "design" | "analytics";
type BlockKey = "presave" | "videos" | "credits" | "socials" | "news";

const TABS: Array<{ key: TabKey; label: string; icon: LucideIcon }> = [
  { key: "platforms", label: "Площадки", icon: Link2 },
  { key: "content", label: "Блоки страницы", icon: LayoutList },
  { key: "design", label: "Оформление", icon: Palette },
  { key: "analytics", label: "Аналитика", icon: BarChart3 }
];

const BLOCKS: Array<{ key: BlockKey; label: string; hint: string; icon: LucideIcon }> = [
  { key: "presave", label: "Пре-сейв", hint: "Кнопка до выхода релиза", icon: BellRing },
  { key: "videos", label: "Видео", hint: "Клип, тизер или видео вместо обложки", icon: Video },
  { key: "socials", label: "Соцсети и контакты", hint: "Где подписаться и как связаться", icon: AtSign },
  { key: "credits", label: "Авторы", hint: "Кто работал над релизом", icon: Users },
  { key: "news", label: "Новости из VK", hint: "Последние посты сообщества", icon: Rss }
];

/** Always offered in the list, with an empty field while there is no link. */
const MAIN_PLATFORMS = ["yandex_music", "vk_music", "zvuk_wink_music", "spotify", "apple_music", "youtube_music", "mts_music", "deezer"];

const PAGE_STYLES: Array<{ value: SmartLinkPageStyle; label: string; hint: string; thumb: string }> = [
  { value: "auto", label: "Живой", hint: "Фон переливается цветами обложки", thumb: "radial-gradient(circle at 30% 30%, #ff6fb5, transparent 55%), radial-gradient(circle at 70% 70%, #22d3ee, transparent 55%), #1a1240" },
  { value: "neon", label: "Неон", hint: "Ленты света и свечение кнопок", thumb: "linear-gradient(160deg, transparent 30%, #22d3ee 45%, #7b61ff 55%, transparent 70%), #070a1c" },
  { value: "film", label: "Плёнка", hint: "Тёплое зерно и мягкий свет", thumb: "radial-gradient(circle at 50% 40%, #8a6a4a, #1a1612 70%)" },
  { value: "gloss", label: "Глянец", hint: "Стеклянные кнопки на mesh-фоне", thumb: "radial-gradient(circle at 0% 0%, #7b61ff, transparent 60%), radial-gradient(circle at 100% 100%, #ff6fb5, transparent 60%), #14112e" },
  { value: "minimal", label: "Минимал", hint: "Строго, без анимации фона", thumb: "#0c0c0d" }
];

const THEME_PRESETS: Array<{
  key: string;
  label: string;
  hint: string;
  theme: SmartLinkTheme;
  background: SmartLinkBackground;
  thumbClass: string;
  barClass: string;
}> = [
  { key: "cover", label: "Из обложки", hint: "Размытая обложка на фоне", theme: "dark", background: "cover", thumbClass: "bg-[radial-gradient(circle_at_40%_20%,#7c2d4f,#140c22_70%)]", barClass: "bg-white/20" },
  { key: "dark", label: "Тёмная", hint: "Строго, без цвета", theme: "dark", background: "plain", thumbClass: "bg-[#0c0c0d]", barClass: "bg-white/[0.12]" },
  { key: "light", label: "Светлая", hint: "Светлый фон", theme: "light", background: "cover", thumbClass: "bg-[#f4f4f6]", barClass: "bg-black/10" },
  { key: "auto", label: "Авто", hint: "Как в системе слушателя", theme: "auto", background: "cover", thumbClass: "bg-[linear-gradient(90deg,#0c0c0d_50%,#f4f4f6_50%)]", barClass: "bg-zinc-500/40" }
];

const FOLLOW_LINK_META: Array<{ key: keyof SmartLinkFollowLinks; label: string; placeholder: string }> = [
  { key: "telegram", label: "Telegram", placeholder: "t.me/artist" },
  { key: "vk", label: "VK", placeholder: "vk.com/artist" },
  { key: "instagram", label: "Instagram", placeholder: "instagram.com/artist" },
  { key: "tiktok", label: "TikTok", placeholder: "tiktok.com/@artist" },
  { key: "youtube", label: "YouTube", placeholder: "youtube.com/@artist" },
  { key: "discord", label: "Discord", placeholder: "discord.gg/artist" },
  { key: "website", label: "Сайт", placeholder: "artist.com" }
];

const INPUT_CLASS =
  "h-10 w-full min-w-0 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3.5 text-[14px] text-white outline-none transition-colors placeholder:text-white/45 focus:border-[#7b61ff]";
const LABEL_CLASS = "mb-1.5 block text-[12.5px] text-white/55";
const ADD_BUTTON_CLASS =
  "inline-flex h-9 items-center gap-2 rounded-[10px] border border-dashed border-white/10 px-3 text-[13px] text-white/70 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40";

function cleanLinkValue(value: unknown): string {
  return typeof value === "string" && !["null", "undefined"].includes(value.trim().toLowerCase()) ? value : "";
}

function draftFromView(view: SmartLinkOwnerView): SmartLinkDraft {
  const followLinks = { ...view.followLinks };
  for (const item of FOLLOW_LINK_META) followLinks[item.key] = cleanLinkValue(followLinks[item.key]);
  return {
    slug: view.publicSlug,
    theme: view.theme,
    background: view.background,
    pageStyle: view.pageStyle,
    accent: view.accent,
    buttonShape: view.buttonShape,
    allowWaveDownload: view.allowWaveDownload,
    seasonalDecor: view.seasonalDecor,
    platforms: view.platforms.slice().sort((left, right) => left.order - right.order),
    followLinks,
    newsFeedLinks: { vk: cleanLinkValue(view.newsFeedLinks.vk) },
    sectionVisibility: view.sectionVisibility,
    coverVideoUrl: view.coverVideoUrl,
    snippetVideoUrl: view.snippetVideoUrl,
    snippetVideoWideUrl: view.snippetVideoWideUrl,
    inlineVideos: view.inlineVideos,
    creditSections: view.creditSections,
    contacts: view.contacts,
    pixels: view.pixels,
    presaveUrl: view.presaveUrl
  };
}

function countChangedFields(draft: SmartLinkDraft, saved: SmartLinkDraft): number {
  return (Object.keys(draft) as Array<keyof SmartLinkDraft>).filter(
    (key) => JSON.stringify(draft[key]) !== JSON.stringify(saved[key])
  ).length;
}

function createId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

function pluralize(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function isBlockFilled(key: BlockKey, draft: SmartLinkDraft): boolean {
  switch (key) {
    case "presave":
      return Boolean(draft.presaveUrl.trim());
    case "videos":
      return Boolean(draft.coverVideoUrl || draft.snippetVideoUrl || draft.snippetVideoWideUrl || draft.inlineVideos.some((row) => row.url.trim()));
    case "credits":
      return draft.creditSections.some((section) => section.rows.some((row) => row.name.trim()));
    case "socials":
      return Object.values(draft.followLinks).some((value) => value.trim()) || draft.contacts.some((row) => row.value.trim());
    case "news":
      return Boolean(draft.newsFeedLinks.vk.trim());
  }
}

function isBlockShown(key: BlockKey, visibility: SmartLinkSectionVisibility): boolean {
  switch (key) {
    case "presave":
      return true;
    case "videos":
      return visibility.videos;
    case "credits":
      return visibility.credits;
    case "socials":
      return visibility.socials || visibility.contacts;
    case "news":
      return visibility.newsFeed;
  }
}

export function SmartLinkSettingsClient({ releaseId, initialData, shortUrl = null, brandName = null }: SmartLinkSettingsClientProps) {
  const [view, setView] = React.useState(initialData);
  const [saved, setSaved] = React.useState(() => draftFromView(initialData));
  const [draft, setDraft] = React.useState(() => draftFromView(initialData));
  const [section, setSection] = React.useState<TabKey>("platforms");
  const [saving, setSaving] = React.useState(false);
  const [notice, setNotice] = React.useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [previewOpen, setPreviewOpen] = React.useState(false);

  const changedCount = React.useMemo(() => countChangedFields(draft, saved), [draft, saved]);

  React.useEffect(() => {
    if (changedCount === 0) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [changedCount]);

  const patch = React.useCallback((next: Partial<SmartLinkDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
    setNotice(null);
  }, []);

  const setVisibility = React.useCallback((key: keyof SmartLinkSectionVisibility, value: boolean) => {
    setDraft((current) => ({ ...current, sectionVisibility: { ...current.sectionVisibility, [key]: value } }));
    setNotice(null);
  }, []);

  const save = React.useCallback(async () => {
    setSaving(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/releases/${encodeURIComponent(releaseId)}/smart-link`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...draft,
          platforms: draft.platforms.map((item, index) => ({
            code: item.code,
            order: index,
            status: item.status,
            url: item.url
          }))
        })
      });
      const payload = (await response.json().catch(() => null)) as SmartLinkOwnerView | { error?: string } | null;
      if (!response.ok || !payload || !("publicUrl" in payload)) {
        setNotice({ kind: "error", text: (payload && "error" in payload && payload.error) || "Не удалось сохранить." });
        return;
      }
      const next = draftFromView(payload);
      setView(payload);
      setSaved(next);
      setDraft(next);
      setNotice({ kind: "success", text: "Сохранено" });
    } catch {
      setNotice({ kind: "error", text: "Не удалось сохранить." });
    } finally {
      setSaving(false);
    }
  }, [draft, releaseId]);

  const copyUrl = React.useCallback(() => {
    void navigator.clipboard
      .writeText(shortUrl ?? view.publicUrl)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => null);
  }, [shortUrl, view.publicUrl]);

  const liveCount = draft.platforms.filter((item) => item.status === "live" && item.url).length;
  const prerelease = isSmartLinkPrerelease(view.releaseDate);
  const shownUrl = shortUrl ?? view.publicUrl;

  return (
    <div className="space-y-5 text-white/90">
      <Link
        href="/dashboard/smart-links"
        className="inline-flex h-9 items-center gap-1 text-[14px] text-white/60 transition-colors hover:text-white"
      >
        <ChevronLeft className="h-4 w-4" />
        Смарт-ссылки
      </Link>

      <header className="flex flex-col gap-4 rounded-2xl border border-white/[0.09] bg-[#151516] p-4 sm:flex-row sm:items-center sm:p-5">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <CoverThumb src={view.coverUrl} className="size-[72px] rounded-xl" />
          <div className="min-w-0">
            <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em] text-white">{view.title}</h1>
            <p className="mt-0.5 truncate text-[14px] text-white/60">{view.artist}</p>
            <p className="mt-1.5 flex items-center gap-2 text-[13px] text-white/75">
              <span className={`h-1.5 w-1.5 rounded-full ${liveCount > 0 ? "bg-emerald-400" : "bg-white/40"}`} />
              {liveCount > 0
                ? `На странице ${liveCount} ${pluralize(liveCount, "площадка", "площадки", "площадок")}`
                : prerelease
                  ? `Выйдет ${formatSmartLinkReleaseDate(view.releaseDate)}`
                  : "Площадок пока нет"}
            </p>
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={copyUrl}
            title={shownUrl}
            className="inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-white/[0.12] px-4 text-[14px] font-medium text-white/85 transition-colors hover:border-white/25 hover:text-white sm:flex-none"
          >
            {copied ? <Check className="h-4 w-4 shrink-0 text-emerald-300" /> : <Copy className="h-4 w-4 shrink-0" />}
            {copied ? "Скопировано" : "Копировать"}
          </button>
          <a
            href={shownUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/[0.12] px-4 text-[14px] font-medium text-white/85 transition-colors hover:border-white/25 hover:text-white sm:flex-none"
          >
            <ExternalLink className="h-4 w-4 shrink-0" />
            Открыть
          </a>
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_342px]">
        <div className="min-w-0">
          <nav aria-label="Разделы смарт-ссылки" className="flex gap-5 overflow-x-auto border-b border-white/[0.09] [scrollbar-width:none]">
            {TABS.map((item) => {
              const Icon = item.icon;
              const active = section === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSection(item.key)}
                  aria-current={active ? "page" : undefined}
                  className={`-mb-px inline-flex h-11 shrink-0 items-center gap-2 border-b-2 text-[14px] font-medium transition-colors ${
                    active ? "border-[#7b61ff] text-white" : "border-transparent text-white/60 hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <main className="mt-5 space-y-4">
            {section === "platforms" ? (
              <PlatformsSection
                draft={draft}
                patch={patch}
                setVisibility={setVisibility}
                platformClicks={view.analytics.platformClicks}
                releaseId={releaseId}
                view={view}
              />
            ) : null}
            {section === "content" ? <BlocksSection draft={draft} patch={patch} setVisibility={setVisibility} view={view} prerelease={prerelease} /> : null}
            {section === "design" ? <DesignSection draft={draft} patch={patch} view={view} /> : null}
            {section === "analytics" ? (
              <>
                <AnalyticsSection view={view} />
                <div className="space-y-4 pt-3">
                  <PixelsSection draft={draft} patch={patch} setVisibility={setVisibility} />
                </div>
              </>
            ) : null}
          </main>

          {/* Saving is always in the same place, near the hands, and only when there is something to save. */}
          {changedCount > 0 || notice ? (
            <div className="sticky bottom-4 z-20 mt-5 max-xl:mr-16 sm:max-xl:mr-[124px]">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.14] bg-[#1f1f20] p-3 pl-4 shadow-[0_18px_50px_-18px_rgba(0,0,0,0.9)]">
                <span role="status" className={`text-[14px] ${notice ? "" : "max-sm:sr-only"} ${notice?.kind === "error" ? "text-rose-300" : notice ? "text-emerald-300" : "text-white/80"}`}>
                  {notice?.text ?? "Изменения не сохранены"}
                </span>
                {changedCount > 0 ? (
                  <span className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(saved);
                        setNotice(null);
                      }}
                      disabled={saving}
                      className="h-10 rounded-xl px-3 text-[14px] font-medium text-white/65 transition-colors hover:text-white"
                    >
                      Отменить
                    </button>
                    <button
                      type="button"
                      onClick={() => void save()}
                      disabled={saving}
                      className="h-10 rounded-xl bg-[#7b61ff] px-5 text-[14px] font-semibold text-white transition-colors hover:bg-[#8a73ff] disabled:opacity-60"
                    >
                      {saving ? "Сохраняем…" : "Сохранить"}
                    </button>
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <aside aria-label="Предпросмотр" className="min-w-0 xl:sticky xl:top-[104px]">
          <button
            type="button"
            onClick={() => setPreviewOpen((value) => !value)}
            aria-expanded={previewOpen}
            className="h-11 w-full rounded-xl border border-white/[0.12] text-[14px] font-medium text-white/85 xl:hidden"
          >
            {previewOpen ? "Скрыть предпросмотр" : "Показать предпросмотр"}
          </button>
          <div className={`${previewOpen ? "mt-4 flex" : "hidden"} flex-col items-center gap-3 rounded-2xl border border-white/[0.09] bg-[#151516] p-4 xl:mt-0 xl:flex`}>
            <PhonePreview draft={draft} view={view} brandName={brandName} />
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ---------- Page blocks ---------- */

/** Inside a block card the title is already there, so the section shows only its hint and switch. */
const InsideBlock = React.createContext(false);

function BlocksSection({ draft, patch, setVisibility, view, prerelease }: SectionProps & { view: SmartLinkOwnerView; prerelease: boolean }) {
  const [open, setOpen] = React.useState<BlockKey | null>(null);
  // Filling an empty block also shows it: a link nobody sees looks like a lost one.
  const fill = (next: Partial<SmartLinkDraft>) => {
    const after = { ...draft, ...next };
    patch(next);
    const hasLinks = (value: SmartLinkDraft) => Object.values(value.followLinks).some((link) => link.trim());
    const hasContacts = (value: SmartLinkDraft) => value.contacts.some((row) => row.value.trim());
    if (!hasLinks(draft) && hasLinks(after)) setVisibility("socials", true);
    if (!hasContacts(draft) && hasContacts(after)) setVisibility("contacts", true);
    if (!isBlockFilled("videos", draft) && isBlockFilled("videos", after)) setVisibility("videos", true);
    if (!isBlockFilled("credits", draft) && isBlockFilled("credits", after)) setVisibility("credits", true);
    if (!isBlockFilled("news", draft) && isBlockFilled("news", after)) setVisibility("newsFeed", true);
  };
  const blocks = BLOCKS.filter((block) => block.key !== "presave" || prerelease || draft.presaveUrl.trim());
  return (
    <InsideBlock.Provider value={true}>
      <p className="text-[14px] leading-6 text-white/60">Необязательные блоки под кнопками площадок. Откройте нужный и заполните.</p>
      <div className="divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/[0.09] bg-[#151516]">
        {blocks.map((block) => {
          const Icon = block.icon;
          const expanded = open === block.key;
          const filled = isBlockFilled(block.key, draft);
          const shown = isBlockShown(block.key, draft.sectionVisibility);
          return (
            <section key={block.key}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : block.key)}
                className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.02]"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-white/75">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-white">{block.label}</span>
                  <span className="block truncate text-[13px] text-white/60">{block.hint}</span>
                </span>
                <span className={`shrink-0 text-[13px] ${filled && shown ? "text-emerald-300" : "text-white/55"}`}>
                  {filled ? (shown ? "На странице" : "Скрыт") : "Пусто"}
                </span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-white/50 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
              </button>
              {expanded ? (
                <div className="space-y-4 border-t border-white/[0.07] p-4">
                  {block.key === "presave" ? <PresaveSection draft={draft} patch={fill} view={view} /> : null}
                  {block.key === "videos" ? <VideosSection draft={draft} patch={fill} setVisibility={setVisibility} /> : null}
                  {block.key === "credits" ? <CreditsSection draft={draft} patch={fill} setVisibility={setVisibility} /> : null}
                  {block.key === "socials" ? <SocialsSection draft={draft} patch={fill} setVisibility={setVisibility} /> : null}
                  {block.key === "news" ? <NewsSection draft={draft} patch={fill} setVisibility={setVisibility} /> : null}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    </InsideBlock.Provider>
  );
}

/* ---------- Shared bits ---------- */

interface SectionProps {
  draft: SmartLinkDraft;
  patch: (next: Partial<SmartLinkDraft>) => void;
  setVisibility: (key: keyof SmartLinkSectionVisibility, value: boolean) => void;
}

function SectionHeader({
  title,
  description,
  children
}: {
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const inside = React.useContext(InsideBlock);
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
      <div className="min-w-[220px] flex-1">
        {inside ? null : <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-white">{title}</h2>}
        {description ? <p className={`${inside ? "" : "mt-1 "}max-w-2xl text-[14px] leading-6 text-white/60`}>{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-10 shrink-0 rounded-full transition ${checked ? "bg-[#7b61ff]" : "bg-white/[0.14]"}`}
    >
      <span
        className={`absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow transition-all ${
          checked ? "left-[19px]" : "left-[3px]"
        }`}
      />
    </button>
  );
}

function VisibilityToggle({ checked, onChange, label = "Показывать на странице" }: { checked: boolean; onChange: (value: boolean) => void; label?: string }) {
  return (
    <label className="inline-flex h-9 cursor-pointer items-center gap-2.5 text-[13.5px] text-white/70">
      {label}
      <Switch checked={checked} onChange={onChange} label={label} />
    </label>
  );
}

function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const inside = React.useContext(InsideBlock);
  return <div className={`rounded-2xl border border-white/[0.09] ${inside ? "bg-white/[0.02]" : "bg-[#151516]"} ${className}`}>{children}</div>;
}

function EditableRow({
  enabled,
  onToggle,
  onDelete,
  children
}: {
  enabled: boolean;
  onToggle: () => void;
  onDelete: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className={`flex flex-col gap-3 p-4 transition sm:flex-row sm:items-center ${enabled ? "" : "opacity-55"}`}>
      <div className="min-w-0 flex-1">{children}</div>
      <div className="flex items-center gap-2">
        <Switch checked={enabled} onChange={onToggle} label="Показывать строку" />
        <button
          type="button"
          onClick={onDelete}
          aria-label="Удалить"
          className="grid h-9 w-9 place-items-center rounded-[9px] border border-white/10 text-white/55 transition hover:border-white/10 hover:text-white"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/* ---------- Platforms ---------- */

/** Sets a platform's link and moves a newly linked platform right after the already linked ones. */
function withPlatformLink(platforms: SmartLinkPlatformConfig[], code: string, url: string): SmartLinkPlatformConfig[] {
  const existing = platforms.find((item) => item.code === code);
  const next: SmartLinkPlatformConfig = existing
    ? { ...existing, url, status: "live" }
    : { code, label: getSmartLinkPlatformLabel(code), url, status: "live", order: 0 };
  const rest = platforms.filter((item) => item.code !== code);
  const ordered = existing?.url
    ? platforms.map((item) => (item.code === code ? next : item))
    : [...rest.filter((item) => item.url), next, ...rest.filter((item) => !item.url)];
  return ordered.map((item, index) => ({ ...item, order: index }));
}

function PlatformsSection({
  draft,
  patch,
  setVisibility,
  platformClicks,
  releaseId,
  view
}: SectionProps & { platformClicks: Record<string, number>; releaseId: string; view: SmartLinkOwnerView }) {
  const [pasted, setPasted] = React.useState("");
  const [message, setMessage] = React.useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [searching, setSearching] = React.useState(false);
  const added = draft.platforms.filter((item) => item.url);
  const missing = MAIN_PLATFORMS.filter((code) => !added.some((item) => item.code === code));
  const prerelease = isSmartLinkPrerelease(view.releaseDate);

  const searchByUpc = async () => {
    setSearching(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/releases/${encodeURIComponent(releaseId)}/smart-link/autofill`, { method: "POST" });
      const payload = (await response.json().catch(() => null)) as { found?: Record<string, string>; review?: string[]; error?: string } | null;
      if (!response.ok || !payload?.found) {
        setMessage({ kind: "error", text: payload?.error || "Не удалось выполнить поиск. Попробуйте позже." });
        return;
      }
      // Links the artist set or platforms they removed are left alone.
      const fresh = Object.entries(payload.found).filter(([code]) => {
        const existing = draft.platforms.find((item) => item.code === code);
        return !existing?.url && existing?.status !== "hidden";
      });
      const review = (payload.review ?? []).map(getSmartLinkPlatformLabel);
      const reviewNote = review.length > 0
        ? ` Ещё нашли похожие релизы (${review.join(", ")}) — подтвердите их в разделе «Смарт-ссылки», отмечены «Это он?».`
        : "";
      if (fresh.length === 0) {
        setMessage({
          kind: Object.keys(payload.found).length > 0 || review.length > 0 ? "success" : "error",
          text:
            (Object.keys(payload.found).length > 0
              ? "Новых ссылок нет — всё найденное уже добавлено."
              : "Пока ничего не нашли. Обычно ссылки появляются в течение 1–3 дней после выхода — проверяем каждый день.") + reviewNote
        });
        return;
      }
      let platforms = draft.platforms;
      for (const [code, url] of fresh) platforms = withPlatformLink(platforms, code, url);
      patch({ platforms });
      setMessage({
        kind: "success",
        text: `Нашли ${fresh.length}: ${fresh.map(([code]) => getSmartLinkPlatformLabel(code)).join(", ")}. Уже на смарт-ссылке.${reviewNote}`
      });
    } catch {
      setMessage({ kind: "error", text: "Не удалось выполнить поиск. Попробуйте позже." });
    } finally {
      setSearching(false);
    }
  };

  const updatePlatform = (code: string, next: Partial<SmartLinkPlatformConfig>) => {
    patch({ platforms: draft.platforms.map((item) => (item.code === code ? { ...item, ...next } : item)) });
  };

  const reorder = (codes: string[]) => {
    const byCode = new Map(draft.platforms.map((item) => [item.code, item]));
    const ordered = [
      ...codes.map((code) => byCode.get(code)).filter((item): item is SmartLinkPlatformConfig => Boolean(item)),
      ...draft.platforms.filter((item) => !codes.includes(item.code))
    ];
    patch({ platforms: ordered.map((item, index) => ({ ...item, order: index })) });
  };

  const addFromLink = (event: React.FormEvent) => {
    event.preventDefault();
    const code = detectSmartLinkPlatform(pasted);
    const url = normalizeSmartLinkHref(pasted);
    if (!pasted.trim()) {
      setMessage({ kind: "error", text: "Сначала вставьте ссылку на релиз." });
      return;
    }
    if (!code || !url) {
      setMessage({ kind: "error", text: "Не узнали площадку по этой ссылке — проверьте адрес." });
      return;
    }
    const label = getSmartLinkPlatformLabel(code);
    const hadLink = Boolean(draft.platforms.find((item) => item.code === code)?.url);
    patch({ platforms: withPlatformLink(draft.platforms, code, url) });
    setMessage({ kind: "success", text: hadLink ? `${label}: ссылка обновлена` : `${label} добавлена` });
    setPasted("");
  };

  return (
    <>
      <SectionHeader
        title="Кнопки «Слушать»"
        description={
          !view.upc
            ? "Вставьте ссылки на релиз, и на странице появятся кнопки."
            : prerelease
              ? `После выхода, ${formatSmartLinkReleaseDate(view.releaseDate)}, ссылки найдём сами. VK Музыку и Звук добавьте вручную.`
              : "Ссылки ищем сами каждый день. VK Музыку и Звук добавьте вручную."
        }
      >
        {view.upc && !prerelease ? (
          <button
            type="button"
            onClick={() => void searchByUpc()}
            disabled={searching}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] px-3.5 text-[14px] font-medium text-white/85 transition-colors hover:border-white/25 hover:text-white disabled:cursor-wait disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${searching ? "animate-spin" : ""}`} />
            {searching ? "Ищем…" : "Найти сейчас"}
          </button>
        ) : null}
      </SectionHeader>

      <form onSubmit={addFromLink} className="flex items-center gap-2">
        <label htmlFor="platform-paste" className="sr-only">
          Ссылка на релиз
        </label>
        <input
          id="platform-paste"
          value={pasted}
          onChange={(event) => {
            setPasted(event.target.value);
            setMessage(null);
          }}
          placeholder="Вставьте ссылку, площадку узнаем сами"
          className={`${INPUT_CLASS} !h-11`}
        />
        <button
          type="submit"
          className="h-11 shrink-0 rounded-xl bg-[#7b61ff] px-5 text-[14px] font-semibold text-white transition-colors hover:bg-[#8a73ff]"
        >
          Добавить
        </button>
      </form>
      {message ? (
        <p role="status" className={`-mt-1.5 text-[13px] ${message.kind === "error" ? "text-rose-300" : "text-emerald-300"}`}>
          {message.text}
        </p>
      ) : null}
      {!draft.sectionVisibility.links ? (
        <Panel className="flex items-center gap-4 px-4 py-3">
          <p className="min-w-0 flex-1 text-[14px] text-white/80">Кнопки сейчас скрыты, слушатели их не видят.</p>
          <button type="button" onClick={() => setVisibility("links", true)} className="shrink-0 text-[14px] font-medium text-[#b7aaff] hover:text-white">
            Показать
          </button>
        </Panel>
      ) : null}

      <Panel className="overflow-hidden">
        {added.length > 0 ? (
          <Reorder.Group axis="y" values={added.map((item) => item.code)} onReorder={reorder} className="divide-y divide-white/[0.07]">
            {added.map((item) => (
              <PlatformRow
                key={item.code}
                item={item}
                clicks={platformClicks[item.code] ?? 0}
                onChange={(next) => updatePlatform(item.code, next)}
                onRemove={() => {
                  // "hidden" without a link also tells the UPC autofill not to bring the platform back.
                  updatePlatform(item.code, { url: null, status: "hidden" });
                  setMessage({ kind: "success", text: `${item.label} убрана` });
                }}
              />
            ))}
          </Reorder.Group>
        ) : null}
        {missing.length > 0 ? (
          <ul className={`divide-y divide-white/[0.07] ${added.length > 0 ? "border-t border-white/[0.07]" : ""}`}>
            {missing.map((code) => (
              <MissingPlatformRow key={code} code={code} onAdd={(url) => patch({ platforms: withPlatformLink(draft.platforms, code, url) })} />
            ))}
          </ul>
        ) : null}
      </Panel>
      {added.length > 1 ? <p className="text-[13px] text-white/55">Чтобы поменять порядок кнопок, потяните строку за точки слева.</p> : null}
    </>
  );
}

function MissingPlatformRow({ code, onAdd }: { code: string; onAdd: (url: string) => void }) {
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState(false);
  const label = getSmartLinkPlatformLabel(code);
  const commit = (text: string): boolean => {
    const url = normalizeSmartLinkHref(text);
    if (!url || detectSmartLinkPlatform(text) !== code) return false;
    onAdd(url);
    return true;
  };
  return (
    <li className="grid grid-cols-[36px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 md:grid-cols-[36px_150px_minmax(0,1fr)]">
      <SmartLinkPlatformIcon code={code} size={36} />
      <span className="truncate text-[14px] font-medium text-white/75">{label}</span>
      <span className="col-span-2 min-w-0 md:col-span-1">
        <input
          aria-label={`Ссылка ${label}`}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setError(false);
          }}
          onPaste={(event) => {
            if (commit(event.clipboardData.getData("text"))) event.preventDefault();
          }}
          onBlur={() => {
            if (value.trim()) setError(!commit(value));
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && value.trim()) setError(!commit(value));
          }}
          placeholder="Вставить ссылку"
          className={`${INPUT_CLASS} ${error ? "border-rose-400/50" : ""}`}
        />
        {error ? <span className="mt-1 block text-[12.5px] text-rose-300">Это не ссылка на {label}.</span> : null}
      </span>
    </li>
  );
}

function PlatformRow({
  item,
  clicks,
  onChange,
  onRemove
}: {
  item: SmartLinkPlatformConfig;
  clicks: number;
  onChange: (next: Partial<SmartLinkPlatformConfig>) => void;
  onRemove: () => void;
}) {
  const controls = useDragControls();
  const url = item.url ?? "";
  const valid = Boolean(safeSmartLinkHref(url)) && detectSmartLinkPlatform(url) === item.code;
  const shown = item.status === "live";

  return (
    <Reorder.Item value={item.code} dragListener={false} dragControls={controls} className="bg-[#151516] px-4 py-3">
      <div className="flex flex-wrap items-center gap-3 md:flex-nowrap">
        <button
          type="button"
          aria-label={`Перетащить ${item.label}`}
          onPointerDown={(event) => controls.start(event)}
          className="-ml-1.5 cursor-grab touch-none text-white/45 transition-colors hover:text-white/80 active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <span className={`flex min-w-0 flex-1 items-center gap-3 md:w-[172px] md:flex-none ${shown ? "" : "opacity-50"}`}>
          <SmartLinkPlatformIcon code={item.code} size={36} />
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-medium text-white">{item.label}</span>
            {clicks > 0 ? (
              <span className="block text-[12.5px] text-white/60">
                {clicks} {pluralize(clicks, "переход", "перехода", "переходов")}
              </span>
            ) : null}
          </span>
        </span>
        <span className="order-last w-full min-w-0 md:order-none md:w-auto md:flex-1">
          <input
            aria-label={`Ссылка ${item.label}`}
            value={url}
            onChange={(event) => onChange({ url: event.target.value })}
            className={`${INPUT_CLASS} ${valid ? "" : "border-rose-400/50"}`}
          />
          {!valid ? <span className="mt-1 block text-[12.5px] text-rose-300">Это не ссылка на {item.label}. Исправьте или уберите площадку.</span> : null}
        </span>
        <Switch checked={shown} onChange={(value) => onChange({ status: value ? "live" : "hidden" })} label={`Показывать ${item.label}`} />
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Убрать ${item.label}`}
          title="Убрать"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white/55 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </Reorder.Item>
  );
}

/* ---------- Pre-save ---------- */

function PresaveSection({ draft, patch, view }: Omit<SectionProps, "setVisibility"> & { view: SmartLinkOwnerView }) {
  const prerelease = isSmartLinkPrerelease(view.releaseDate);
  const releaseDateLabel = formatSmartLinkReleaseDate(view.releaseDate);
  const valid = !draft.presaveUrl.trim() || Boolean(safeSmartLinkHref(draft.presaveUrl));

  return (
    <>
      <SectionHeader
        title="Пре-сейв"
        description="До выхода релиза страница показывает таймер и кнопку «Пре-сейв». В день релиза она сама переключится на кнопки площадок."
      />

      <Panel className="flex items-start gap-3 px-4 py-3.5">
        <span
          className={`mt-1 h-2 w-2 shrink-0 rounded-full ${prerelease ? "bg-violet-400 shadow-[0_0_8px_#a78bfa]" : "bg-zinc-600"}`}
        />
        <div className="text-sm leading-6">
          {prerelease ? (
            <>
              <span className="font-medium">Релиз выйдет {releaseDateLabel}.</span>{" "}
              <span className="text-white/55">До этого дня слушатели видят обратный отсчёт и кнопку пре-сейва.</span>
            </>
          ) : (
            <>
              <span className="font-medium">Релиз уже вышел ({releaseDateLabel}).</span>{" "}
              <span className="text-white/55">Пре-сейв больше не показывается — на странице кнопки площадок.</span>
            </>
          )}
        </div>
      </Panel>

      <Panel className="p-4">
        <label htmlFor="presave-url" className={LABEL_CLASS}>
          Ссылка на пре-сейв
        </label>
        <input
          id="presave-url"
          value={draft.presaveUrl}
          onChange={(event) => patch({ presaveUrl: event.target.value })}
          placeholder="https://…"
          className={`${INPUT_CLASS} ${valid ? "" : "border-rose-400/50"}`}
        />
        <p className={`mt-1.5 text-xs ${valid ? "text-white/50" : "text-rose-300"}`}>
          {valid
            ? "Кнопка ведёт на эту страницу, переходы считаются в аналитике как «Пре-сейв». Без ссылки останется только таймер."
            : "Это не похоже на ссылку — проверьте адрес."}
        </p>
      </Panel>
    </>
  );
}

/* ---------- Videos ---------- */

function VideosSection({ draft, patch, setVisibility }: SectionProps) {
  const updateRow = (id: string, next: Partial<SmartLinkVideoEntry>) =>
    patch({ inlineVideos: draft.inlineVideos.map((row) => (row.id === id ? { ...row, ...next } : row)) });
  const removeRow = (id: string) => {
    const rows = draft.inlineVideos.filter((row) => row.id !== id);
    patch({ inlineVideos: rows.length > 0 ? rows : [{ id: createId(), title: "", url: "", enabled: true }] });
  };

  return (
    <>
      <SectionHeader title="Видео" description="Клип или тизер прямо на странице релиза. YouTube встраивается, остальные ссылки открываются в новой вкладке.">
        <VisibilityToggle checked={draft.sectionVisibility.videos} onChange={(value) => setVisibility("videos", value)} />
      </SectionHeader>
      <Panel className="flex flex-col gap-3 p-4">
        <div className="flex flex-col gap-1">
          <span className="text-[14px] font-semibold">Видео вместо обложки</span>
          <span className="text-[12px] text-white/55">
            Соберите сниппет в «Видео-сниппетах» или загрузите своё видео: MP4 до 50 МБ, 3–60 секунд. 9:16 — на весь экран телефона, 16:9 — для компьютера. Без видео остаётся обычная обложка.
          </span>
          <span className="text-[12px] text-white/50">Видео сразу видно всем на странице релиза — загружайте только свой контент.</span>
        </div>
        {(
          [
            ["snippetVideoUrl", "Телефон · 9:16", "h-24 w-14"],
            ["snippetVideoWideUrl", "Компьютер · 16:9", "h-14 w-24"]
          ] as const
        ).map(([field, label, size]) => (
          <div key={field} className="flex items-center gap-3 rounded-xl border border-white/10 p-2.5">
            {draft[field] ? (
              <video src={draft[field]} muted loop autoPlay playsInline className={`${size} shrink-0 rounded-lg object-cover`} aria-label={label} />
            ) : (
              <span className={`${size} grid shrink-0 place-items-center rounded-lg bg-white/[0.07] text-[10px] text-white/50`}>обложка</span>
            )}
            <span className="min-w-0 flex-1 text-[13px] font-medium">{label}</span>
            {draft[field] ? (
              <button type="button" onClick={() => patch({ [field]: "" })} className="shrink-0 text-[13px] font-semibold text-rose-300 hover:text-rose-200">
                Убрать
              </button>
            ) : (
              <div className="flex shrink-0 items-center gap-3">
                <a href="/dashboard/video-snippets" className="text-[13px] font-medium text-violet-300 hover:text-violet-200">
                  Собрать →
                </a>
                <HeaderVideoUploadButton slot={field} onUploaded={(url) => patch({ [field]: url })} />
              </div>
            )}
          </div>
        ))}
      </Panel>
      <Panel className="p-4">
        <label htmlFor="cover-video" className={LABEL_CLASS}>
          Главное видео (показывается первым)
        </label>
        <input
          id="cover-video"
          value={draft.coverVideoUrl}
          onChange={(event) => patch({ coverVideoUrl: event.target.value })}
          placeholder="youtube.com/watch?v=…"
          className={INPUT_CLASS}
        />
      </Panel>
      <div>
        <h2 className="mb-3 text-[15px] font-semibold">Ещё видео · до 10</h2>
        <Panel className="divide-y divide-white/[0.07]">
          {draft.inlineVideos.map((row) => (
            <EditableRow
              key={row.id}
              enabled={row.enabled}
              onToggle={() => updateRow(row.id, { enabled: !row.enabled })}
              onDelete={() => removeRow(row.id)}
            >
              <div className="grid gap-2 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)]">
                <input
                  aria-label="Название видео"
                  value={row.title}
                  onChange={(event) => updateRow(row.id, { title: event.target.value })}
                  placeholder="Название"
                  className={INPUT_CLASS}
                />
                <input
                  aria-label="Ссылка на видео"
                  value={row.url}
                  onChange={(event) => updateRow(row.id, { url: event.target.value })}
                  placeholder="youtube.com/watch?v=…"
                  className={`${INPUT_CLASS}`}
                />
              </div>
            </EditableRow>
          ))}
        </Panel>
        <button
          type="button"
          disabled={draft.inlineVideos.length >= 10}
          onClick={() => patch({ inlineVideos: [...draft.inlineVideos, { id: createId(), title: "", url: "", enabled: true }] })}
          className={`${ADD_BUTTON_CLASS} mt-3`}
        >
          <Plus className="h-4 w-4" />
          Добавить видео
        </button>
      </div>
    </>
  );
}

/* ---------- Credits ---------- */

function readVideoMetadata(file: File): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const finish = (meta: { duration: number; width: number; height: number }) => {
      URL.revokeObjectURL(url);
      resolve(meta);
    };
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => finish({ duration: video.duration, width: video.videoWidth, height: video.videoHeight });
    // A codec the browser can't play (e.g. HEVC) ends up here and fails the check.
    video.onerror = () => finish({ duration: Number.NaN, width: 0, height: 0 });
    video.src = url;
  });
}

function HeaderVideoUploadButton({ slot, onUploaded }: { slot: SmartLinkHeaderVideoSlot; onUploaded: (url: string) => void }) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handleFile = async (file: File) => {
    setError(null);
    const problem = checkHeaderVideoFile(file) ?? checkHeaderVideoMetadata(slot, await readVideoMetadata(file));
    if (problem) {
      setError(problem);
      return;
    }
    setProgress(0);
    try {
      const uploaded = await uploadBrowserBlobToStorage({
        fileName: file.name,
        contentType: "video/mp4",
        kind: "audio",
        blob: file,
        onProgress: (loaded, total) => setProgress(Math.round((loaded / Math.max(1, total)) * 100))
      });
      onUploaded(`/api/uploads/object/${uploaded.key.split("/").map((segment) => encodeURIComponent(segment)).join("/")}`);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Не удалось загрузить видео.");
    } finally {
      setProgress(null);
    }
  };

  return (
    <span className="flex flex-col items-end gap-1">
      <input
        ref={inputRef}
        type="file"
        accept="video/mp4,.mp4"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleFile(file);
        }}
      />
      <button
        type="button"
        disabled={progress !== null}
        onClick={() => inputRef.current?.click()}
        className="text-[13px] font-medium text-violet-300 hover:text-violet-200 disabled:text-white/50"
      >
        {progress !== null ? `Загрузка ${progress}%` : "Загрузить своё"}
      </button>
      {error ? <span className="max-w-[220px] text-right text-[11px] text-rose-300">{error}</span> : null}
    </span>
  );
}

function CreditsSection({ draft, patch, setVisibility }: SectionProps) {
  const updateSection = (key: string, rows: SmartLinkCreditSection["rows"]) =>
    patch({ creditSections: draft.creditSections.map((section) => (section.key === key ? { ...section, rows } : section)) });

  return (
    <>
      <SectionHeader title="Авторы" description="Кто работал над релизом: продюсер, звук, обложка, исполнители.">
        <VisibilityToggle checked={draft.sectionVisibility.credits} onChange={(value) => setVisibility("credits", value)} />
      </SectionHeader>
      {draft.creditSections.map((section) => (
        <div key={section.key}>
          <h2 className="text-[15px] font-semibold">{section.title}</h2>
          <p className="mb-3 mt-1 text-[13px] text-white/55">{section.description}</p>
          <Panel className="divide-y divide-white/[0.07]">
            {section.rows.map((row) => (
              <EditableRow
                key={row.id}
                enabled={row.enabled}
                onToggle={() =>
                  updateSection(section.key, section.rows.map((item) => (item.id === row.id ? { ...item, enabled: !item.enabled } : item)))
                }
                onDelete={() => {
                  const rows = section.rows.filter((item) => item.id !== row.id);
                  updateSection(section.key, rows.length > 0 ? rows : [{ id: createId(), name: "", role: "", link: "", enabled: true }]);
                }}
              >
                <div className="grid gap-2 md:grid-cols-3">
                  {(["name", "role", "link"] as const).map((field) => (
                    <input
                      key={field}
                      aria-label={field === "name" ? "Имя" : field === "role" ? "Роль" : "Ссылка"}
                      value={row[field]}
                      onChange={(event) =>
                        updateSection(
                          section.key,
                          section.rows.map((item) => (item.id === row.id ? { ...item, [field]: event.target.value } : item))
                        )
                      }
                      placeholder={field === "name" ? "Имя" : field === "role" ? "Роль" : "Ссылка (необязательно)"}
                      className={INPUT_CLASS}
                    />
                  ))}
                </div>
              </EditableRow>
            ))}
          </Panel>
          <button
            type="button"
            onClick={() => updateSection(section.key, [...section.rows, { id: createId(), name: "", role: "", link: "", enabled: true }])}
            className={`${ADD_BUTTON_CLASS} mt-3`}
          >
            <Plus className="h-4 w-4" />
            Добавить
          </button>
        </div>
      ))}
    </>
  );
}

/* ---------- Socials & contacts ---------- */

function SocialsSection({ draft, patch, setVisibility }: SectionProps) {
  const updateContact = (id: string, next: Partial<SmartLinkContactEntry>) =>
    patch({ contacts: draft.contacts.map((row) => (row.id === id ? { ...row, ...next } : row)) });

  return (
    <>
      <SectionHeader title="Соцсети и контакты" description="Куда подписаться и как связаться. Можно вставлять ссылку целиком или просто домен.">
        <VisibilityToggle checked={draft.sectionVisibility.socials} onChange={(value) => setVisibility("socials", value)} label="Соцсети" />
      </SectionHeader>
      <Panel className="grid gap-4 p-4 md:grid-cols-2">
        {FOLLOW_LINK_META.map((item) => (
          <div key={item.key}>
            <label htmlFor={`follow-${item.key}`} className={LABEL_CLASS}>
              {item.label}
            </label>
            <input
              id={`follow-${item.key}`}
              value={draft.followLinks[item.key]}
              onChange={(event) => patch({ followLinks: { ...draft.followLinks, [item.key]: event.target.value } })}
              placeholder={item.placeholder}
              className={INPUT_CLASS}
            />
          </div>
        ))}
      </Panel>

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <h2 className="flex-1 text-[15px] font-semibold">Контакты</h2>
        <VisibilityToggle checked={draft.sectionVisibility.contacts} onChange={(value) => setVisibility("contacts", value)} label="Контакты" />
      </div>
      <Panel className="divide-y divide-white/[0.07]">
        {draft.contacts.map((row) => (
          <EditableRow
            key={row.id}
            enabled={row.enabled}
            onToggle={() => updateContact(row.id, { enabled: !row.enabled })}
            onDelete={() => {
              const rows = draft.contacts.filter((item) => item.id !== row.id);
              patch({ contacts: rows.length > 0 ? rows : [{ id: createId(), label: "", value: "", enabled: true }] });
            }}
          >
            <div className="grid gap-2 md:grid-cols-2">
              <input
                aria-label="Заголовок"
                value={row.label}
                onChange={(event) => updateContact(row.id, { label: event.target.value })}
                placeholder="Например, Букинг"
                className={INPUT_CLASS}
              />
              <input
                aria-label="E-mail или ссылка"
                value={row.value}
                onChange={(event) => updateContact(row.id, { value: event.target.value })}
                placeholder="E-mail или ссылка"
                className={INPUT_CLASS}
              />
            </div>
          </EditableRow>
        ))}
      </Panel>
      <button
        type="button"
        onClick={() => patch({ contacts: [...draft.contacts, { id: createId(), label: "", value: "", enabled: true }] })}
        className={ADD_BUTTON_CLASS}
      >
        <Plus className="h-4 w-4" />
        Добавить контакт
      </button>
    </>
  );
}

/* ---------- News feed ---------- */

function NewsSection({ draft, patch, setVisibility }: SectionProps) {
  return (
    <>
      <SectionHeader
        title="Лента новостей"
        description="Последние посты из сообщества ВКонтакте — отдельной вкладкой «Новости» на странице релиза."
      >
        <VisibilityToggle checked={draft.sectionVisibility.newsFeed} onChange={(value) => setVisibility("newsFeed", value)} />
      </SectionHeader>
      <Panel className="p-4">
        <label htmlFor="news-vk" className={LABEL_CLASS}>
          Сообщество ВКонтакте
        </label>
        <input
          id="news-vk"
          value={draft.newsFeedLinks.vk}
          onChange={(event) => patch({ newsFeedLinks: { ...draft.newsFeedLinks, vk: event.target.value } })}
          placeholder="vk.com/artist"
          className={INPUT_CLASS}
        />
      </Panel>
    </>
  );
}

/* ---------- Design ---------- */

function DesignSection({ draft, patch, view }: Omit<SectionProps, "setVisibility"> & { view: SmartLinkOwnerView }) {
  const activePreset =
    THEME_PRESETS.find((preset) => preset.theme === draft.theme && preset.background === draft.background) ??
    THEME_PRESETS.find((preset) => preset.theme === draft.theme) ??
    THEME_PRESETS[0];
  const livePlatforms = draft.platforms.filter((item) => item.status === "live" && item.url).map((item) => item.label);
  const publicPrefix = view.publicUrl.replace(/^https?:\/\//, "").replace(/[^/]+$/, "");

  return (
    <>
      <SectionHeader title="Оформление" description="Изменения сразу видны в предпросмотре." />

      <section>
        <h2 className="mb-3 text-sm font-semibold">Фон и тема</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {THEME_PRESETS.map((preset) => {
            const active = preset.key === activePreset.key;
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={active}
                onClick={() => patch({ theme: preset.theme, background: preset.background })}
                className={`flex flex-col rounded-[14px] border bg-white/[0.03] p-2 text-left transition ${
                  active ? "border-[#7b61ff]" : "border-white/10 hover:border-white/10"
                }`}
              >
                <div className={`relative h-[84px] overflow-hidden rounded-[9px] ${preset.thumbClass}`}>
                  <div className="absolute left-1/2 top-3 h-8 w-8 -translate-x-1/2 overflow-hidden rounded-md bg-white/[0.1]">
                    {view.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={view.coverUrl} alt="" className="h-full w-full object-cover" />
                    ) : null}
                  </div>
                  <div className={`absolute inset-x-4 top-[52px] h-2 rounded ${preset.barClass}`} />
                  <div className={`absolute inset-x-4 top-[66px] h-2 rounded ${preset.barClass}`} />
                </div>
                <div className="px-1 pt-2.5 text-[13.5px] font-medium">{preset.label}</div>
                <div className="px-1 pb-1 text-xs text-white/55">{preset.hint}</div>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h2 className="mb-1 text-sm font-semibold">Стиль страницы</h2>
        <p className="mb-3 text-[13px] text-white/60">Работает с тёмной темой и фоном из обложки.</p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {PAGE_STYLES.map((style) => {
            const active = draft.pageStyle === style.value;
            return (
              <button
                key={style.value}
                type="button"
                aria-pressed={active}
                onClick={() => patch({ pageStyle: style.value })}
                className={`flex flex-col rounded-[14px] border bg-white/[0.03] p-2 text-left transition ${
                  active ? "border-[#7b61ff]" : "border-white/10 hover:border-white/10"
                }`}
              >
                <div className="h-[64px] rounded-[9px]" style={{ background: style.thumb }} />
                <div className="px-1 pt-2.5 text-[13.5px] font-medium">{style.label}</div>
                <div className="px-1 pb-1 text-xs text-white/55">{style.hint}</div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section>
          <h2 className="mb-3 text-sm font-semibold">Цвет кнопок</h2>
          <div className="flex items-center gap-2.5">
            {SMART_LINK_ACCENT_OPTIONS.map((option) => {
              const active = draft.accent === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-label={option.label}
                  aria-pressed={active}
                  onClick={() => patch({ accent: option.value })}
                  className={`h-9 w-9 rounded-full border-2 border-[#09090b] transition ${active ? "ring-2 ring-white" : "ring-2 ring-white/10 hover:ring-white/40"}`}
                  style={{ backgroundColor: option.swatch }}
                />
              );
            })}
            <span className="ml-1 text-[12.5px] text-white/55">
              {SMART_LINK_ACCENT_OPTIONS.find((option) => option.value === draft.accent)?.label}
            </span>
          </div>
        </section>
        <section>
          <h2 className="mb-3 text-sm font-semibold">Форма кнопок</h2>
          <div role="group" aria-label="Форма кнопок" className="grid grid-cols-3 rounded-[10px] border border-white/10 bg-white/[0.04] p-[3px]">
            {SMART_LINK_SHAPE_OPTIONS.map((option) => {
              const active = draft.buttonShape === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => patch({ buttonShape: option.value })}
                  className={`h-8 rounded-[7px] text-[13px] transition ${active ? "bg-white/[0.07] font-semibold text-white shadow" : "text-white/55 hover:text-white/90"}`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold">Короткая ссылка</h2>
        <div className="flex h-10 max-w-xl items-center overflow-hidden rounded-[10px] border border-white/10 bg-white/[0.03] focus-within:border-violet-400/60">
          <span className="hidden shrink-0 pl-3 text-[14px] text-white/50 sm:block">{publicPrefix}</span>
          <label htmlFor="smart-link-slug" className="sr-only">
            Короткая ссылка
          </label>
          <input
            id="smart-link-slug"
            value={draft.slug}
            onChange={(event) => patch({ slug: event.target.value })}
            className="h-full min-w-0 flex-1 bg-transparent px-3 text-[14px] text-white/90 outline-none sm:pl-0.5"
          />
        </div>
        <p className="mt-1.5 text-xs text-white/50">Буквы, цифры и дефис. После смены старая короткая ссылка перестанет открываться.</p>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold">Превью при отправке ссылки</h2>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex w-full max-w-[380px] overflow-hidden rounded-[12px] border border-white/10 bg-white/[0.03]">
            <div className="h-24 w-24 shrink-0 bg-white/[0.07]">
              {view.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={view.coverUrl} alt="" className="h-full w-full object-cover" />
              ) : null}
            </div>
            <div className="min-w-0 px-3.5 py-3">
              <div className="truncate text-xs text-white/50">{publicPrefix.split("/")[0]}</div>
              <div className="mt-1 truncate text-sm font-semibold">
                {view.artist} — {view.title}
              </div>
              <div className="mt-1 line-clamp-2 text-[12.5px] leading-[1.4] text-white/55">
                {livePlatforms.length > 0
                  ? `Слушайте на ${livePlatforms.slice(0, 3).join(", ")}${livePlatforms.length > 3 ? " и других площадках" : ""}`
                  : "Слушайте на стриминговых площадках"}
              </div>
            </div>
          </div>
          <p className="max-w-[280px] text-[13px] leading-5 text-white/55">Так ссылка выглядит в Telegram и VK. Обложка и название берутся из релиза.</p>
        </div>
      </section>

      <Panel className="flex items-center gap-4 px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Кнопка «Скачать WAV»</div>
          <div className="mt-0.5 text-[13px] text-white/55">Для промо-рассылок и диджеев: отдаёт аудио первого трека.</div>
        </div>
        <Switch
          checked={draft.allowWaveDownload}
          onChange={(value) => patch({ allowWaveDownload: value })}
          label="Кнопка «Скачать WAV»"
        />
      </Panel>

      <Panel className="flex items-center gap-4 px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Праздничное оформление</div>
          <div className="mt-0.5 text-[13px] text-white/55">
            Снег и гирлянда на странице, пока идёт новогодняя тема.
          </div>
        </div>
        <Switch
          checked={draft.seasonalDecor}
          onChange={(value) => patch({ seasonalDecor: value })}
          label="Праздничное оформление"
        />
      </Panel>
    </>
  );
}

/* ---------- Pixels ---------- */

function PixelsSection({ draft, patch, setVisibility }: SectionProps) {
  const updateRow = (id: string, next: Partial<SmartLinkPixelEntry>) =>
    patch({ pixels: draft.pixels.map((row) => (row.id === id ? { ...row, ...next } : row)) });

  return (
    <>
      <SectionHeader
        title="Пиксели"
        description={
          <>
            Счётчики рекламных кабинетов для ретаргетинга. Meta Pixel — числовой ID, VK Реклама — ID счётчика Top.Mail.Ru
            (числом) или код вида VK-RTRG-123456-AbCdE.
          </>
        }
      >
        <VisibilityToggle checked={draft.sectionVisibility.pixels} onChange={(value) => setVisibility("pixels", value)} label="Включить пиксели" />
      </SectionHeader>
      <Panel className="divide-y divide-white/[0.07]">
        {draft.pixels.map((row) => (
          <EditableRow
            key={row.id}
            enabled={row.enabled}
            onToggle={() => updateRow(row.id, { enabled: !row.enabled })}
            onDelete={() => {
              const rows = draft.pixels.filter((item) => item.id !== row.id);
              patch({ pixels: rows.length > 0 ? rows : [{ id: createId(), label: "VK Pixel", value: "", enabled: true }] });
            }}
          >
            <div className="grid gap-2 md:grid-cols-2">
              <input
                aria-label="Название пикселя"
                value={row.label}
                onChange={(event) => updateRow(row.id, { label: event.target.value })}
                placeholder="VK Pixel или Meta Pixel"
                className={INPUT_CLASS}
              />
              <input
                aria-label="ID пикселя"
                value={row.value}
                onChange={(event) => updateRow(row.id, { value: event.target.value })}
                placeholder="ID пикселя"
                className={`${INPUT_CLASS}`}
              />
            </div>
          </EditableRow>
        ))}
      </Panel>
      <button
        type="button"
        onClick={() => patch({ pixels: [...draft.pixels, { id: createId(), label: "", value: "", enabled: true }] })}
        className={ADD_BUTTON_CLASS}
      >
        <Plus className="h-4 w-4" />
        Добавить пиксель
      </button>
    </>
  );
}

/* ---------- Analytics ---------- */

function AnalyticsSection({ view }: { view: SmartLinkOwnerView }) {
  const { analytics } = view;
  const ctr = analytics.totalViews > 0 ? Math.round((analytics.totalClicks / analytics.totalViews) * 100) : 0;
  const days = Array.from({ length: 14 }, (_, index) => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - (13 - index));
    const key = date.toISOString().slice(0, 10);
    return { key, ...(analytics.daily[key] ?? { views: 0, clicks: 0 }) };
  });
  const maxDay = Math.max(1, ...days.map((day) => day.views));
  const topPlatforms = Object.entries(analytics.platformClicks)
    .sort((left, right) => right[1] - left[1])
    .slice(0, 6);
  const maxPlatform = Math.max(1, ...topPlatforms.map(([, value]) => value));
  const topSources = Object.entries(analytics.sourceViews)
    .sort((left, right) => right[1] - left[1])
    .slice(0, 5);

  return (
    <>
      <SectionHeader title="Аналитика" description="Просмотры страницы и переходы на площадки за всё время." />
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: "Просмотры", value: analytics.totalViews.toLocaleString("ru-RU") },
          { label: "Переходы", value: analytics.totalClicks.toLocaleString("ru-RU") },
          { label: "Конверсия в переход", value: `${ctr}%` }
        ].map((tile) => (
          <Panel key={tile.label} className="px-4 py-3.5">
            <div className="text-[12.5px] text-white/55">{tile.label}</div>
            <div className="mt-1.5 text-2xl font-semibold tracking-[-0.03em]">{tile.value}</div>
          </Panel>
        ))}
      </div>
      <Panel className="p-4">
        <div className="mb-3 text-sm font-semibold">Просмотры за 14 дней</div>
        <div className="flex h-28 items-end gap-1.5">
          {days.map((day) => (
            <div
              key={day.key}
              title={`${day.key}: ${day.views} просмотров, ${day.clicks} переходов`}
              className="flex-1 rounded-t bg-[#7b61ff]"
              style={{ height: `${Math.max(3, (day.views / maxDay) * 100)}%` }}
            />
          ))}
        </div>
      </Panel>
      <div className="grid gap-3 md:grid-cols-2">
        <Panel className="p-4">
          <div className="mb-3 text-sm font-semibold">Площадки</div>
          {topPlatforms.length === 0 ? <p className="text-[13px] text-white/50">Переходов пока нет.</p> : null}
          <div className="space-y-2.5">
            {topPlatforms.map(([code, value]) => (
              <div key={code} className="flex items-center gap-3">
                <SmartLinkPlatformIcon code={code} size={22} />
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between text-[13px]">
                    <span className="truncate">{getSmartLinkPlatformLabel(code)}</span>
                    <span className="tabular-nums text-white/55">{value}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-white/[0.07]">
                    <div className="h-full rounded-full bg-zinc-300" style={{ width: `${(value / maxPlatform) * 100}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
        <Panel className="p-4">
          <div className="mb-3 text-sm font-semibold">Источники</div>
          {topSources.length === 0 ? <p className="text-[13px] text-white/50">Данных пока нет.</p> : null}
          <div className="space-y-2">
            {topSources.map(([source, value]) => (
              <div key={source} className="flex justify-between text-[13px]">
                <span className="truncate">{source}</span>
                <span className="tabular-nums text-white/55">{value}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 border-t border-white/10 pt-3 text-[13px] text-white/55">
            Визиты: телефон {analytics.deviceViews.mobile} · компьютер {analytics.deviceViews.desktop}
          </div>
        </Panel>
      </div>
    </>
  );
}

/* ---------- Phone preview ---------- */

function PhonePreview({ draft, view, brandName }: { draft: SmartLinkDraft; view: SmartLinkOwnerView; brandName: string | null }) {
  const [autoMode, setAutoMode] = React.useState<"dark" | "light">("dark");
  const isLight = draft.theme === "light" || (draft.theme === "auto" && autoMode === "light");
  const prerelease = isSmartLinkPrerelease(view.releaseDate);
  const accent = getSmartLinkAccentColors(draft.accent, isLight);
  const radius = getSmartLinkShapeRadius(draft.buttonShape);
  const showCover = draft.background === "cover" && Boolean(view.coverUrl);
  const rows = draft.sectionVisibility.links
    ? draft.platforms.filter((item) => item.status === "live" && safeSmartLinkHref(item.url))
    : [];

  return (
    <>
      <div className="flex w-full items-center gap-2">
        <span className="flex-1 text-[13px] text-white/55">Так видит слушатель</span>
        {draft.theme === "auto" ? (
          <div role="group" aria-label="Тема устройства" className="flex rounded-[9px] border border-white/10 bg-white/[0.04] p-[3px]">
            {(["dark", "light"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-label={mode === "dark" ? "Тёмная тема устройства" : "Светлая тема устройства"}
                aria-pressed={autoMode === mode}
                onClick={() => setAutoMode(mode)}
                className={`grid h-[26px] w-[30px] place-items-center rounded-[6px] ${autoMode === mode ? "bg-white/[0.07] text-white" : "text-white/55"}`}
              >
                {mode === "dark" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="h-[min(640px,calc(100dvh-210px))] min-h-[480px] w-full max-w-[310px] shrink-0 rounded-[44px] bg-[#1a1a1b] p-[9px] shadow-[0_0_0_1px_#272728,0_40px_80px_-30px_rgba(0,0,0,0.8)]">
        <div className={`relative h-full w-full overflow-hidden rounded-[35px] ${isLight ? "bg-[#f6f5fb]" : "bg-[#0c0c0d]"}`}>
          {showCover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={view.coverUrl ?? undefined}
              alt=""
              aria-hidden="true"
              className={`absolute left-1/2 top-1/3 h-[150%] w-[150%] max-w-none -translate-x-1/2 -translate-y-1/2 object-cover blur-[50px] ${isLight ? "opacity-30" : "opacity-55"}`}
            />
          ) : null}
          <div className="relative flex h-full flex-col items-center overflow-y-auto px-[18px] pb-[18px] pt-[26px]">
            <div className="h-[150px] w-[150px] shrink-0 overflow-hidden rounded-[14px] bg-white/[0.07] shadow-[0_20px_40px_-16px_rgba(0,0,0,0.6)]">
              {view.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={view.coverUrl} alt="" className="h-full w-full object-cover" />
              ) : null}
            </div>
            <div className={`mt-3.5 text-center text-xl font-bold tracking-[-0.02em] ${isLight ? "text-[#101011]" : "text-white"}`}>{view.title}</div>
            <div className={`mt-0.5 text-[13px] ${isLight ? "text-[#55555f]" : "text-white/70"}`}>{view.artist}</div>
            {prerelease ? (
              <div className="mt-4 w-full space-y-2">
                <div className={`text-center text-xs ${isLight ? "text-[#55555f]" : "text-white/70"}`}>
                  Релиз выйдет {formatSmartLinkReleaseDate(view.releaseDate)}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {["дн", "ч", "мин", "сек"].map((label) => (
                    <div
                      key={label}
                      className={`rounded-[10px] border py-1.5 text-center ${isLight ? "border-black/[0.08] bg-white" : "border-white/10 bg-white/[0.07]"}`}
                    >
                      <div className={`text-base font-semibold tabular-nums ${isLight ? "text-[#101011]" : "text-white"}`}>00</div>
                      <div className={`text-[10px] ${isLight ? "text-[#55555f]" : "text-white/55"}`}>{label}</div>
                    </div>
                  ))}
                </div>
                {safeSmartLinkHref(draft.presaveUrl) ? (
                  <div
                    className="flex h-11 items-center justify-center text-[13.5px] font-semibold"
                    style={{ background: accent.background, color: accent.color, borderRadius: radius.button }}
                  >
                    Пре-сейв
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="mt-4 flex w-full flex-col gap-[7px]">
              {rows.map((item) => (
                <div
                  key={item.code}
                  className={`flex h-[46px] items-center gap-2.5 border pl-2.5 pr-1.5 ${
                    isLight ? "border-black/[0.08] bg-white" : "border-white/10 bg-white/[0.07]"
                  }`}
                  style={{ borderRadius: radius.card }}
                >
                  <SmartLinkPlatformIcon code={item.code} size={26} />
                  <span className={`flex-1 truncate text-[13.5px] font-medium ${isLight ? "text-[#101011]" : "text-white"}`}>{item.label}</span>
                  <span
                      className="flex h-8 items-center px-3.5 text-[12.5px] font-semibold"
                      style={{ background: accent.background, color: accent.color, borderRadius: radius.button }}
                    >
                      Слушать
                    </span>
                </div>
              ))}
              {rows.length === 0 && !prerelease ? (
                <div className={`rounded-xl border border-dashed px-3 py-4 text-center text-xs ${isLight ? "border-black/15 text-[#55555f]" : "border-white/20 text-white/55"}`}>
                  Кнопок площадок нет
                </div>
              ) : null}
            </div>
            <div className="flex-1" />
            <div className={`pt-4 text-[10.5px] uppercase tracking-[0.18em] ${isLight ? "text-[#55555f]" : "text-white/55"}`}>{brandName ?? "by ICECREAMMUSIC"}</div>
          </div>
        </div>
      </div>
    </>
  );
}
