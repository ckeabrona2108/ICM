"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowDownRight, ArrowUpRight, Award, BookOpen, Check, ChevronRight, Clock3, Share2, Gauge, Layers3, LoaderCircle, LockKeyhole, Settings2, Star, X } from "lucide-react";

import { RARITY_STYLES, rarityRank } from "@/lib/legacy/rarity";
import { passportThemesFor } from "@/lib/legacy/rewards";
import type { ResolvedOwner } from "@/lib/legacy/service";
import type { LegacyPreferences } from "@/lib/legacy/store";
import { RARITIES, type OwnerType } from "@/lib/legacy/types";
import type { AchievementCard, LegacyView } from "@/lib/legacy/view";

import { LegacyCelebration, type LegacyNotification } from "./celebration";
import { LegacyEmblem, LevelEmblem } from "./emblem";
import { LegacyPassportPanel } from "./passport-panel";
import styles from "./career-page.module.css";

type CareerResponse = { owner: ResolvedOwner; view: LegacyView; notifications: LegacyNotification[] };

const NAV = [
  ["overview", "Обзор"], ["achievements", "Достижения"], ["collections", "Коллекции"],
  ["history", "История"], ["records", "Рекорды"], ["passport", "Паспорт"],
  ["rewards", "Награды"], ["preferences", "Настройки"]
] as const;
type Tab = (typeof NAV)[number][0];

const STATUS: Record<AchievementCard["status"], string> = {
  unlocked: "Получено", in_progress: "В процессе", locked: "Заблокировано", secret: "Секретное", unavailable: "Временно недоступно"
};
const fmt = new Intl.NumberFormat("ru-RU");
const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "UTC" });
const action = "inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.045] px-4 py-2 text-sm font-medium hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
const muted = "text-[#bbb6ca]";
const cardClass = "rounded-[20px] border border-white/10 bg-[#15131c] p-4 sm:p-5";
const selectClass = "min-h-11 w-full rounded-xl border border-white/15 bg-[#1d1928] px-3 text-sm text-white";

function day(value: string) { return date.format(new Date(value)); }
function progressText(card: AchievementCard) {
  if (card.target === null || card.current === null || card.target <= 1 || card.status === "unlocked") return null;
  return `${fmt.format(card.current)} / ${fmt.format(card.target)}${card.unit ? ` ${card.unit}` : ""}`;
}

function Meter({ value, label }: { value: number; label: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className={styles.meter}>
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}

function Avatar({ owner }: { owner: ResolvedOwner }) {
  const initial = owner.name.trim().slice(0, 1).toUpperCase();
  const [errored, setErrored] = useState(false);
  return <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-white/15 bg-white/10 text-xs font-semibold" aria-hidden>
    {/* eslint-disable-next-line @next/next/no-img-element -- legacy avatars are stored on different configured hosts. */}
    {owner.avatar && !errored ? <img src={owner.avatar} alt="" className="size-full object-cover" onError={() => setErrored(true)} /> : initial}
  </div>;
}

function BadgeCard({ card, open, compact = false }: { card: AchievementCard; open: (card: AchievementCard) => void; compact?: boolean }) {
  const color = RARITY_STYLES[card.rarity].colors[0];
  const earned = card.status === "unlocked";
  const connect = card.category === "partner_connect";
  const progress = connect && card.status !== "unavailable"
    ? earned ? "100%" : progressText(card) ?? `${Math.round(card.progress * 100)}%`
    : progressText(card);
  return (
    <button
      type="button" onClick={() => open(card)}
      className={`${styles.badge} ${compact ? styles.badgeCompact : ""}`}
      style={{ "--rarity": color } as CSSProperties}
    >
      <div className={styles.badgeArt}>
        <LegacyEmblem size={compact ? 50 : 90} rarity={card.rarity} icon={card.icon} locked={!earned && !compact} still />
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[.08em] text-[var(--rarity)]">{card.rarityLabel}</p>
        <p className="w-full break-words text-sm font-semibold leading-snug text-white sm:text-base">{card.title}</p>
        <p className={`mt-1 text-[11px] leading-relaxed ${muted}`}>{STATUS[card.status]} · {fmt.format(card.xp)} XP</p>
        {earned && card.achievedAt ? <time className={`mt-1 text-[11px] ${muted}`} dateTime={card.achievedAt}>{day(card.achievedAt)}</time> : null}
        {connect && earned && !card.achievedAt && card.discoveredAt ? (
          <time className={`mt-1 text-[11px] ${muted}`} dateTime={card.discoveredAt}>Обнаружено {day(card.discoveredAt)}</time>
        ) : null}
        {progress ? <div className="mt-auto w-full space-y-1.5 pt-3">
          <Meter value={card.progress} label={card.title} />
          <p className={`text-[11px] leading-snug ${muted}`}>{progress}</p>
        </div> : null}
      </div>
    </button>
  );
}

function AchievementDetails({ card, close }: { card: AchievementCard; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [sharing, setSharing] = useState(false);
  const [shareNotice, setShareNotice] = useState("");
  useEffect(() => { ref.current?.showModal(); }, []);
  const progress = progressText(card);
  const shareable = card.status === "unlocked" && !card.private;

  async function shareCard() {
    const preview = ref.current;
    if (!preview) return;
    setSharing(true);
    setShareNotice("");
    try {
      const { shareAchievement } = await import("./passport-export");
      setShareNotice(await shareAchievement(card, preview) ?? "");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setShareNotice("Не удалось поделиться карточкой в этом браузере.");
    }
    finally { setSharing(false); }
  }
  return (
    <dialog
      ref={ref} aria-labelledby="legacy-achievement-title" onClose={close}
      onClick={(event) => { if (event.currentTarget === event.target) ref.current?.close(); }}
      className={styles.dialog}
    >
      <div className="relative p-6 text-center sm:p-9">
        <button type="button" aria-label="Закрыть" onClick={() => ref.current?.close()} className="absolute right-3 top-3 grid size-10 place-items-center rounded-full hover:bg-white/10 focus-visible:outline"><X size={20} /></button>
        <div className="mb-4 grid place-items-center" data-achievement-export-emblem><LegacyEmblem icon={card.icon} rarity={card.rarity} size={138} locked={card.status !== "unlocked"} still /></div>
        <p className="text-xs font-semibold uppercase tracking-[.13em]" style={{ color: RARITY_STYLES[card.rarity].colors[0] }}>{card.rarityLabel}</p>
        <h2 id="legacy-achievement-title" className="mt-2 text-2xl font-semibold">{card.title}</h2>
        <p className={`mt-2 text-sm leading-6 ${muted}`}>{card.description}</p>
        <p className="mt-4 text-sm font-semibold">{STATUS[card.status]} · {fmt.format(card.xp)} XP</p>
        {card.achievedAt ? <p className={`mt-1 text-xs ${muted}`}>Получено {day(card.achievedAt)}</p> : card.discoveredAt ? <p className={`mt-1 text-xs ${muted}`}>Обнаружено {day(card.discoveredAt)} · дата получения неизвестна</p> : null}
        {card.holdersPercent === null ? null : <p className={`mt-1 text-xs ${muted}`}>Получили {fmt.format(card.holdersPercent)}% участников Legacy</p>}
        {progress ? <div className="mx-auto mt-5 max-w-xs space-y-2"><Meter value={card.progress} label={card.title} /><p className={`text-xs ${muted}`}>{progress}</p></div> : null}
        {shareable ? <button type="button" className={`${action} mt-5`} disabled={sharing} onClick={() => void shareCard()}><Share2 size={15} aria-hidden />{sharing ? "Готовим карточку…" : "Поделиться"}</button> : null}
        {shareNotice ? <p role="status" className="mt-2 text-sm text-white/80">{shareNotice}</p> : null}
      </div>
    </dialog>
  );
}

function AchievementGrid({ cards, open }: { cards: AchievementCard[]; open: (card: AchievementCard) => void }) {
  const [status, setStatus] = useState("all");
  const [rarity, setRarity] = useState("all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState("catalog");
  const [limit, setLimit] = useState(24);
  const categories = useMemo(() => [...new Map(cards.map((card) => [card.category, card.categoryLabel]))], [cards]);
  const filtered = useMemo(() => {
    const matches = cards.filter((card) => {
      const match = status === "all" || (status === "locked" ? card.status !== "unlocked" : status === "near"
        ? card.status === "in_progress" && (card.target ?? 0) > 1 : status === "secret" ? card.secret : status === card.status);
      return match && (rarity === "all" || rarity === card.rarity) && (category === "all" || category === card.category);
    });
    if (sort === "rare") matches.sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity));
    if (sort === "xp") matches.sort((a, b) => b.xp - a.xp);
    if (sort === "progress") matches.sort((a, b) => b.progress - a.progress);
    if (sort === "date") matches.sort((a, b) => (b.achievedAt ?? b.discoveredAt ?? "").localeCompare(a.achievedAt ?? a.discoveredAt ?? ""));
    if (sort === "category") matches.sort((a, b) => a.categoryLabel.localeCompare(b.categoryLabel, "ru"));
    return matches;
  }, [cards, status, rarity, category, sort]);

  return <>
    <Heading title="Все достижения" description="Узнайте, за что присуждают каждую награду, и посмотрите свой прогресс." />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <label className="grid gap-1 text-xs text-white/70">Статус
        <select aria-label="Статус" className={selectClass} value={status} onChange={(event) => { setStatus(event.target.value); setLimit(24); }}>
          <option value="all">Все</option><option value="unlocked">Полученные</option><option value="locked">Не полученные</option>
          <option value="near">Ближайшие</option><option value="secret">Секретные</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs text-white/70">Редкость
        <select aria-label="Редкость" className={selectClass} value={rarity} onChange={(event) => { setRarity(event.target.value); setLimit(24); }}>
          <option value="all">Любая</option>{RARITIES.map((item) => <option key={item} value={item}>{RARITY_STYLES[item].label}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-white/70">Категория
        <select aria-label="Категория" className={selectClass} value={category} onChange={(event) => { setCategory(event.target.value); setLimit(24); }}>
          <option value="all">Все категории</option>{categories.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-white/70">Сортировка
        <select aria-label="Сортировка" className={selectClass} value={sort} onChange={(event) => { setSort(event.target.value); setLimit(24); }}>
          <option value="catalog">По каталогу</option><option value="rare">По редкости</option><option value="date">По дате</option>
          <option value="progress">По прогрессу</option><option value="xp">По XP</option><option value="category">По категории</option>
        </select>
      </label>
    </div>
    <p className={`text-xs ${muted}`} aria-live="polite">Показано {Math.min(limit, filtered.length)} из {filtered.length}</p>
    {filtered.length ? <div className={styles.badgeGrid}>{filtered.slice(0, limit).map((card) => <BadgeCard key={card.id} card={card} open={open} />)}</div> : <Empty text="В этой подборке пока нет достижений." />}
    {filtered.length > limit ? <button type="button" className={action} onClick={() => setLimit((value) => value + 24)}>Показать ещё <ArrowDownRight size={16} aria-hidden /></button> : null}
  </>;
}

function Heading({ title, description }: { title: string; description?: string }) {
  return <div><h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>{description ? <p className={`mt-1 max-w-prose text-sm leading-6 ${muted}`}>{description}</p> : null}</div>;
}

function Empty({ text }: { text: string }) {
  return <p className={`${cardClass} text-sm ${muted}`}>{text}</p>;
}

function Overview({ view, open, navigate }: { view: LegacyView; open: (card: AchievementCard) => void; navigate: (tab: Tab) => void }) {
  return <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading title="Последние достижения" />
        <button type="button" className={`inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:text-white ${muted}`} onClick={() => navigate("achievements")}>Все достижения <ArrowUpRight size={16} aria-hidden /></button>
      </div>
      {view.recent.length ? <div className={styles.badgeGrid}>{view.recent.map((card) => <BadgeCard key={card.id} card={card} open={open} />)}</div> : <Empty text="Здесь появятся первые награды за вашу работу." />}
    </section>
    <div className="space-y-6">
      <section className="space-y-3">
        <Heading title="Ты почти у цели!" />
        {view.near.length ? <div className="grid gap-2">{view.near.map((card) => <BadgeCard key={card.id} compact card={card} open={open} />)}</div> : <Empty text="Ближайшие награды появятся, когда будет измеримый прогресс." />}
      </section>
      {view.rarest ? <section className="space-y-3"><Heading title="Самая редкая награда" /><BadgeCard card={view.rarest} compact open={open} /></section> : null}
    </div>
  </div>;
}

function ConnectCollection({ view, open, preferences }: {
  view: LegacyView;
  open: (card: AchievementCard) => void;
  preferences: () => void;
}) {
  const collection = view.collections.find(set => set.key === "partner-connect");
  if (!collection || view.ownerType !== "PARTNER") return null;
  const cards = collection.items.map(id => view.achievements.find(card => card.id === id))
    .filter((card): card is AchievementCard => Boolean(card));
  return (
    <section className="min-w-0 space-y-3" aria-labelledby="connect-collection-title">
      <header className={styles.connectCover}>
        <div className={styles.connectArt}>
          <LegacyEmblem size={110} icon={collection.cover} rarity={collection.complete ? "LEGENDARY" : "EPIC"} still />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <h3 id="connect-collection-title" className="text-2xl font-semibold tracking-tight">{collection.title}</h3>
          <p className="max-w-2xl text-sm leading-5 text-white/75">{collection.description}</p>
          <div className="flex flex-wrap justify-between gap-2 pt-2 text-sm font-medium tabular-nums">
            <span>{collection.unlocked} из {collection.total} наград · {collection.percent}%</span>
            <span className="text-[#d7c6ff]">Получено {fmt.format(collection.earnedXp)} из {fmt.format(collection.totalXp)} XP</span>
          </div>
          <Meter value={collection.percent / 100} label={collection.title} />
        </div>
      </header>
      <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 2xl:grid-cols-6">
        {cards.map(card => <BadgeCard key={card.id} card={card} open={open} />)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
        <p className={`max-w-xl text-xs leading-5 ${muted}`}>Прогресс виден только вам. В настройках можно выбрать полученные награды для паспорта и публичной витрины.</p>
        <button type="button" className={action} onClick={preferences}><Settings2 size={16} aria-hidden />Выбрать награды</button>
      </div>
    </section>
  );
}

function Collections({ view, children }: { view: LegacyView; children: React.ReactNode }) {
  return <>
    <Heading title="Коллекции" description="Собирайте награды, связанные с одной частью вашей карьеры." />
    {children}
    {view.collections.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {view.collections.filter(set => set.key !== "partner-connect").map((set) => <article key={set.key} className={`${cardClass} min-w-0 space-y-3`}>
        <div className={styles.collectionArt}><LegacyEmblem size={86} icon={set.cover} rarity={set.complete ? "LEGENDARY" : "RARE"} still /></div>
        <h3 className="text-lg font-semibold">{set.title}</h3>
        <p className={`text-sm leading-5 ${muted}`}>{set.description}</p>
        <Meter value={set.percent / 100} label={set.title} />
        <div className={`flex flex-wrap items-center justify-between gap-1 text-xs ${muted}`}>
          <span>{set.unlocked} из {set.total} наград</span>
          <span>{set.complete ? "Коллекция собрана" : `${set.percent}%`}</span>
        </div>
      </article>)}
    </div> : <Empty text="Доступные коллекции появятся здесь." />}
  </>;
}

function History({ view }: { view: LegacyView }) {
  return <>
    <Heading title="Карьерная история" />
    {view.history.length ? <ol className={`${cardClass} ${styles.timeline}`}>
      {view.history.map((item, index) => <li key={`${item.at}-${index}`} className="flex items-start gap-3">
        <div className="relative grid size-11 shrink-0 place-items-center rounded-full border border-white/10 bg-[#211b30]">
          {item.icon ? <LegacyEmblem size={34} icon={item.icon} rarity={item.rarity ?? "COMMON"} still /> : <Clock3 size={17} aria-hidden />}
        </div>
        <div className="min-w-0 py-0.5">
          <time className={`text-xs ${muted}`} dateTime={item.at}>{item.dateKnown ? day(item.at) : `Обнаружено ${day(item.at)}`}</time>
          <p className="mt-0.5 font-semibold">{item.title}</p><p className={`text-sm leading-6 ${muted}`}>{item.detail}</p>
        </div>
      </li>)}
    </ol> : <Empty text="Значимые события будут появляться здесь по мере развития карьеры." />}
  </>;
}

function Records({ view, open }: { view: LegacyView; open: (card: AchievementCard) => void }) {
  const records = view.records.filter((record) => (record.privacy !== "streams" || view.preferences.showStreams) && (record.privacy !== "geography" || view.preferences.showGeography));
  return <>
    <Heading title="Мои рекорды" />
    {records.length || view.rarest ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {records.map((record) => <article key={record.key} className={`${cardClass} break-words`}>
        <p className={`text-sm ${muted}`}>{record.label}</p>
        <h3 className="mt-2 text-xl font-semibold">{record.value}</h3>
        {record.detail ? <p className={`mt-1 text-sm ${muted}`}>{record.detail}</p> : null}
      </article>)}
      {view.rarest ? <article className={cardClass}><p className={`mb-2 text-sm ${muted}`}>Самая редкая награда</p><BadgeCard card={view.rarest} compact open={open} /></article> : null}
    </div> : <Empty text="Здесь появятся рекорды, которые подтверждены данными платформы." />}
  </>;
}

function Rewards({ view }: { view: LegacyView }) {
  const rewards = view.rewards.filter((reward) => reward.available);
  return <>
    <Heading title="Награды за уровни" />
    {rewards.length ? <div className="grid gap-3 md:grid-cols-2">
      {rewards.map((reward) => <article key={reward.key} className={`${cardClass} flex items-center gap-4`}>
        <LevelEmblem level={reward.level} ownerType={view.ownerType} size={48} locked={!reward.unlocked} still className="shrink-0" />
        <div className="min-w-0"><p className={`text-xs ${muted}`}>Уровень {reward.level} · {reward.unlocked ? "Открыто" : "Впереди"}</p><h3 className="mt-0.5 text-base font-semibold">{reward.title}</h3><p className={`mt-1 text-sm ${muted}`}>{reward.description}</p></div>
      </article>)}
    </div> : <Empty text="Активные награды за уровни появятся здесь." />}
  </>;
}

const PREFERENCES = [
  ["animations", "Анимации получения наград"], ["sounds", "Звук при получении наград"],
  ["telegram", "Уведомления в Telegram"], ["showFinance", "Финансовые достижения в ближайших целях"],
  ["showStreams", "Прослушивания в рекордах и паспорте"], ["showGeography", "География в рекордах и паспорте"]
] as const;
const THEME_LABELS: Record<string, string> = {
  classic: "Классическая", aurora: "Аврора", portfolio: "Портфолио",
  gold: "Золото", legacy: "Legacy Edition", black: "Black Edition"
};

function Preferences({ view, save }: { view: LegacyView; save: (prefs: LegacyPreferences) => Promise<void> }) {
  const themes = passportThemesFor(view.ownerType, view.level.level);
  const [draft, setDraft] = useState({
    ...view.preferences,
    theme: themes.includes(view.preferences.theme) ? view.preferences.theme : "classic"
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const earned = view.achievements.filter((card) => card.status === "unlocked" && !card.private);
  const toggles = view.ownerType === "ARTIST" ? PREFERENCES : PREFERENCES.slice(0, 3);

  function toggle(key: "featured" | "showcase", id: string, limit: number) {
    setDraft((current) => ({ ...current, [key]: current[key].includes(id)
      ? current[key].filter((value) => value !== id)
      : [...current[key], id].slice(0, limit) }));
  }

  return <>
    <Heading title="Настройки Legacy" />
    <form className="space-y-4" onSubmit={async (event) => {
      event.preventDefault();
      setSaving(true);
      setMessage("");
      setError(false);
      try { await save(draft); setMessage("Настройки сохранены."); }
      catch { setError(true); setMessage("Не удалось сохранить настройки. Попробуйте ещё раз."); }
      finally { setSaving(false); }
    }}>
      <fieldset disabled={saving} className={`${cardClass} grid gap-2`}>
        <legend className="px-1 text-sm font-semibold">Видимость и уведомления</legend>
        {toggles.map(([key, label]) => <label key={key} className="flex min-h-10 items-center gap-3 text-sm">
          <input type="checkbox" className="size-4 accent-[#d9c5ff]" checked={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.checked })} />
          {label}
        </label>)}
      </fieldset>
      <label className={`${cardClass} grid gap-2 text-sm font-medium`}>Тема паспорта
        <select aria-label="Тема паспорта" className={`${selectClass} sm:max-w-xs`} disabled={saving} value={draft.theme} onChange={(event) => setDraft({ ...draft, theme: event.target.value })}>
          {themes.map((theme) => <option key={theme} value={theme}>{THEME_LABELS[theme] ?? theme}</option>)}
        </select>
      </label>
      {earned.length ? <fieldset disabled={saving} className={`${cardClass} space-y-4`}>
        <legend className="px-1 text-sm font-semibold">Выбранные достижения</legend>
        {(["featured", ...(view.ownerType === "PARTNER" ? ["showcase"] : [])] as const).map((field) => {
          const key = field as "featured" | "showcase";
          const limit = key === "featured" ? 5 : 12;
          return <div key={key}>
            <p className={`mb-2 text-sm ${muted}`}>{key === "featured" ? "Избранное в паспорте" : "На публичной витрине"} · {draft[key].length} из {limit}</p>
            <div className="flex flex-wrap gap-2">{earned.map((card) => <label key={card.id} className="flex min-h-10 items-center gap-2 rounded-lg border border-white/10 px-2.5 text-xs">
              <input type="checkbox" className="size-4 accent-[#d9c5ff]" checked={draft[key].includes(card.id)} disabled={draft[key].length >= limit && !draft[key].includes(card.id)} onChange={() => toggle(key, card.id, limit)} />
              {card.title}
            </label>)}</div>
          </div>;
        })}
      </fieldset> : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={action} disabled={saving}>{saving ? "Сохраняем…" : "Сохранить настройки"} <Check size={16} aria-hidden /></button>
        {message ? <span role={error ? "alert" : "status"} className={error ? "text-sm text-rose-200" : "text-sm text-emerald-200"}>{message}</span> : null}
      </div>
    </form>
  </>;
}

export function LegacyCareerPage({ ownerType }: { ownerType: OwnerType }) {
  const [data, setData] = useState<CareerResponse | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>("overview");
  const [detail, setDetail] = useState<AchievementCard | null>(null);
  const [finding, setFinding] = useState(false);
  const title = ownerType === "ARTIST" ? "Моя карьера" : "Моё наследие";
  const query = `?owner=${ownerType}`;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/legacy${query}`, { signal: controller.signal, cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Карьерный раздел сейчас недоступен.");
        if (controller.signal.aborted) return;
        setData(payload);
        const params = new URLSearchParams(window.location.search);
        if (params.get("collection") === "partner-connect" && payload.view.ownerType === "PARTNER") setTab("collections");
        const id = params.get("achievement");
        const card = (payload as CareerResponse).view.achievements.find((item) => item.id === id);
        if (card) {
          setTab("achievements");
          setDetail(card);
        }
      } catch (issue) {
        if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : "Не удалось загрузить карьеру.");
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, query]);

  const seen = useCallback((ids: string[]) => {
    setData((current) => current && { ...current, notifications: current.notifications.filter((item) => !ids.includes(item.id)) });
    void fetch(`/api/legacy/notifications${query}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }), keepalive: true
    }).catch(() => undefined);
  }, [query]);

  async function savePreferences(preferences: LegacyPreferences) {
    const response = await fetch(`/api/legacy/preferences${query}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(preferences)
    });
    if (!response.ok) throw new Error("Не удалось сохранить настройки.");
    const { preferences: updated } = await response.json() as { preferences: LegacyPreferences };
    setData((current) => {
      if (!current) return current;
      const view = current.view;
      const preferences = { ...view.preferences, ...updated };
      const featured = updated.featured?.length
        ? updated.featured.map((id) => view.achievements.find((card) => card.id === id)).filter((card): card is AchievementCard => Boolean(card))
        : view.achievements.filter((card) => card.status === "unlocked" && !card.private).sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || b.xp - a.xp).slice(0, 5);
      const near = view.achievements.filter((card) => card.status === "in_progress" && (card.target ?? 0) > 1
        && card.progress < 1 && (!card.private || preferences.showFinance)).sort((a, b) => b.progress - a.progress).slice(0, 5);
      return { ...current, view: { ...view, preferences, featured, near } };
    });
  }

  async function reveal() {
    if (finding) return;
    setFinding(true);
    try {
      const response = await fetch("/api/legacy/secret", { method: "POST" });
      if (response.ok) setAttempt((value) => value + 1);
    } finally { setFinding(false); }
  }

  if (!data) return <div className={`${styles.page} min-h-48 p-4 sm:p-6`}>
    <h1 className="text-3xl font-semibold">{title}</h1>
    {error ? <div className="mt-4 space-y-3"><p role="alert" className="text-sm text-rose-200">{error}</p><button type="button" className={action} onClick={() => { setError(""); setAttempt((value) => value + 1); }}>Повторить</button></div>
      : <p role="status" className={`mt-4 flex items-center gap-2 text-sm ${muted}`}><LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden />Загружаем карьеру…</p>}
  </div>;

  const { owner, view, notifications } = data;
  const connect = <ConnectCollection view={view} open={setDetail} preferences={() => setTab("preferences")} />;
  return (
    <div className={styles.page} data-owner={ownerType}>
      <header className={styles.hero}>
        <div className={styles.heroGrid}>
          <div className="relative min-w-0">
            <div className="mb-5 flex max-w-[70%] items-center gap-2.5 text-sm font-medium text-white/80 sm:max-w-full"><Avatar owner={owner} /><span className="min-w-0 break-words">{owner.name}</span></div>
            <h1 className="text-[clamp(2rem,4.2vw,4.7rem)] font-semibold leading-[1.02] tracking-[-.058em]">{title}</h1>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm tracking-tight text-white/75 sm:text-lg">
              <span className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-semibold text-[var(--legacy-accent)]">Уровень {view.level.level}</span>
              {view.level.title}
            </p>
            <div className="mt-7 max-w-[30rem] space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-1">
                <p className="text-2xl font-semibold tabular-nums sm:text-3xl">{fmt.format(view.level.xp)} <span className="text-base text-[var(--legacy-accent)]">XP</span></p>
                <p className={`text-xs sm:text-sm ${muted}`}>{view.level.remaining === null ? "Максимальный уровень" : `До уровня ${view.level.level + 1} · ${fmt.format(view.level.remaining)} XP`}</p>
              </div>
              <Meter value={view.level.progress} label="Прогресс карьерного уровня" />
            </div>
            <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs text-white/80 sm:text-sm">
              <button type="button" onClick={() => setTab("achievements")} className="flex min-h-9 items-center gap-2 hover:text-white"><Award size={16} className="text-[var(--legacy-accent)]" aria-hidden /> {view.unlockedCount} из {view.totalCount} достижений <ChevronRight size={13} aria-hidden /></button>
              {view.nextReward ? <button type="button" onClick={() => setTab("rewards")} className="flex min-h-9 items-center gap-2 hover:text-white"><LockKeyhole size={15} className="text-[var(--legacy-accent)]" aria-hidden /> {view.nextReward.title} <ChevronRight size={13} aria-hidden /></button> : null}
            </div>
          </div>
          <div className={styles.heroEmblem}>
            <LevelEmblem level={view.level.level} ownerType={ownerType} size={204} still={!view.preferences.animations} className="relative h-auto w-full max-w-[12.75rem]" />
          </div>
        </div>
        {ownerType === "ARTIST" && !view.achievements.some((card) => card.id === "A120" && card.status === "unlocked") ? (
          <button type="button" className={styles.signature} onClick={() => void reveal().catch(() => undefined)} disabled={finding} aria-label="ICECREAMMUSIC">
            <LegacyEmblem icon="cone" rarity="COMMON" size={18} still />
          </button>
        ) : null}
      </header>
      <nav className={styles.nav} aria-label="Разделы Legacy">
        {NAV.map(([key, label]) => {
          const Icon = ({ overview: Gauge, collections: Layers3, history: Clock3, records: Star, passport: BookOpen, rewards: Award, preferences: Settings2 })[key as Exclude<Tab, "achievements">];
          return <button key={key} type="button" aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>
            {Icon ? <Icon size={15} aria-hidden /> : <Award size={15} aria-hidden />}{label}
          </button>;
        })}
      </nav>
      <div className="min-w-0 space-y-4">
        {tab === "overview" ? <Overview view={view} open={setDetail} navigate={setTab} /> : null}
        {tab === "achievements" ? <AchievementGrid cards={view.achievements} open={setDetail} /> : null}
        {tab === "collections" ? <Collections view={view}>{connect}</Collections> : null}
        {tab === "history" ? <History view={view} /> : null}
        {tab === "records" ? <Records view={view} open={setDetail} /> : null}
        {tab === "passport" ? <>{connect}<LegacyPassportPanel owner={owner} view={view} /></> : null}
        {tab === "rewards" ? <Rewards view={view} /> : null}
        {tab === "preferences" ? <Preferences view={view} save={savePreferences} /> : null}
      </div>
      {detail ? <AchievementDetails card={detail} close={() => setDetail(null)} /> : null}
      <LegacyCelebration notifications={notifications} ownerType={ownerType} view={view} onSeen={seen} />
    </div>
  );
}
