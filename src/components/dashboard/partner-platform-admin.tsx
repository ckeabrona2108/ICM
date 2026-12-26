"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, Check, Download, KeyRound, Loader2, Music2, Plus, Send, Trash2, Undo2, Wallet, X } from "lucide-react";

import { PlatformLook, type LookView } from "@/components/dashboard/partner-platform-look";
import { PayoutBreakdownView, SplitEditor, type BreakdownLine, type SplitView } from "@/components/dashboard/partner-platform-splits";
import { PlatformChats, type ChatSummaryView } from "@/components/dashboard/partner-platform-chats";
import { LabelPayoutRequests, type PayoutRequestRow } from "@/components/dashboard/partner-platform-payout-requests-ui";
import { PlatformSettings, type CashierView, type ContractView, type DomainView, type LabelBotView, type MailView } from "@/components/dashboard/partner-platform-settings";
import { call, cardClass, CopyField, errorText, formatDate, ghostButton, inputClass, Notice, primaryButton, rub, uploadPlatformFile } from "@/components/dashboard/partner-platform-ui";
import { fitReleaseDate, parseMskDay } from "@/lib/moderation-schedule";

type Tab = "home" | "review" | "artists" | "chats" | "payouts" | "look" | "settings" | "api";
type ReleaseState = "awaiting_payment" | "review" | "returned" | "sent";

export interface ReleaseRow {
  id: string;
  title: string;
  performer: string | null;
  type: string;
  date: string;
  coverUrl: string | null;
  upc: string | null;
  lifecycle: string | null;
  state: ReleaseState;
  priceRub: number;
  paid: boolean;
  manualClaimAt: string | null;
  returnedReason: string | null;
  submittedAt: string;
  artistUserId: string;
  artistName: string;
  artistEmail: string;
  viaApi?: boolean;
}

export interface ArtistRow {
  userId: string;
  name: string;
  email: string;
  createdAt: string;
  signed: boolean;
  signedAt: string | null;
  releases: number;
  share: number | null;
  /** The label's proposal the artist has not answered: nothing changes until he accepts. */
  shareOffer: { share: number | null; offeredAt: string } | null;
}

interface KeyRow {
  id: string;
  name: string;
  mode: "live" | "test";
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

interface ApplicationRow {
  id: string;
  name: string;
  contact: string;
  message: string | null;
  source: string | null;
  createdAt: string;
}

export interface PayoutQuarter {
  reportId: string;
  quarterLabel: string;
  income: number;
  artistsTotal: number;
  labelKeeps: number;
  lines: Array<{
    partyKey: string;
    artistUserId: string | null;
    artistName: string;
    artistEmail: string;
    role: "owner" | "participant";
    share: number;
    income: number;
    gross: number;
    recouped: number;
    amount: number;
    paidAt: string | null;
    mailedAt: string | null;
    releases: Array<{ title: string; income: number; amount: number; percent: number }>;
    breakdown: BreakdownLine["breakdown"];
    recoupedItems: BreakdownLine["recoupedItems"];
  }>;
}

export interface PayoutsView {
  quarters: PayoutQuarter[];
  contractShare: number | null;
  expenses: Array<{ id: string; artistUserId: string; title: string; amount: number; createdAt: string; status: "pending" | "confirmed" | "declined"; decidedAt: string | null; declineReason: string | null; receiptUrl: string | null }>;
  balances: Array<{ artistUserId: string; total: number; recouped: number; left: number }>;
  splits: Record<string, SplitView[]>;
}

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "home", label: "Главная" },
  { id: "review", label: "Проверка" },
  { id: "artists", label: "Артисты" },
  { id: "chats", label: "Чаты" },
  { id: "payouts", label: "Выплаты артистам" },
  { id: "look", label: "Оформление" },
  { id: "settings", label: "Настройки" },
  { id: "api", label: "API и сайт" }
];

const TYPE: Record<string, string> = { single: "Сингл", ep: "EP", album: "Альбом" };
const LIVE = new Set(["approved", "distributed", "dsp_confirmed"]);

/** Ready reasons for sending a release back: one click instead of typing the same thing again. */
const RETURN_REASONS = [
  "Обложка: на ней ссылки, логотипы площадок или текст, которого нет в названии",
  "Обложка: низкое качество — нужно не меньше 3000×3000",
  "Автор музыки и текста: впишите ФИО полностью",
  "Название: лишние слова, эмодзи или КАПС",
  "Звук: тихо, обрезано или есть щелчки — пришлите мастер",
  "Ненормативная лексика: отметьте «18+»",
  "Дата: до выхода меньше двух рабочих дней — перенесите"
];

function statusLabel(row: ReleaseRow): string {
  if (row.state === "awaiting_payment") return row.manualClaimAt ? "Артист отметил оплату" : "Ждёт оплаты";
  if (row.state === "review") return "Ждёт вашей проверки";
  if (row.state === "returned") return "Возвращён артисту";
  if (LIVE.has(row.lifecycle ?? "")) return "На площадках";
  if (row.lifecycle === "changes_required" || row.lifecycle === "rejected") return "Модерация вернула";
  return "На модерации";
}

export function PartnerPlatformAdmin(props: {
  initialTab: Tab;
  brandName: string;
  logoUrl: string | null;
  accentColor: string;
  address: string;
  canSend: boolean;
  /** The free week: everything works but delivery. */
  trialUntil: string | null;
  contract: ContractView | null;
  liveVersion: string | null;
  /** The label's approved imprint: its artists' releases go out under it. Null: under the default one. */
  imprintName: string | null;
  prices: { single: number; ep: number; album: number };
  cashier: CashierView | null;
  webhookUrl: string;
  look: LookView;
  mail: MailView;
  partnerEmail: string;
  domain: DomainView | null;
  domainTarget: string;
  artists: ArtistRow[];
  releases: ReleaseRow[];
  payouts: PayoutsView;
  payoutRequests: PayoutRequestRow[];
  chatThreads: ChatSummaryView[];
  bot: LabelBotView | null;
  initialChatArtist: string | null;
  apiKeys: KeyRow[];
  apiBaseUrl: string;
  webhook: { url: string; createdAt: string } | null;
  applications: ApplicationRow[];
  slug: string;
}) {
  const [tab, setTab] = React.useState<Tab>(props.initialTab);
  const toReview = props.releases.filter((row) => row.state === "review" || (row.state === "awaiting_payment" && row.manualClaimAt)).length;
  const unpaidPayouts = props.payouts.quarters.reduce((sum, quarter) => sum + quarter.lines.filter((line) => !line.paidAt).length, 0);
  const askedPayouts = props.payoutRequests.filter((request) => request.status === "pending").length;
  const unreadChats = props.chatThreads.reduce((sum, thread) => sum + thread.unreadForLabel, 0);

  function pick(next: Tab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="mx-auto grid w-full max-w-[1120px] gap-5 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-white sm:text-[32px]">Моя платформа</h1>
          <p className="mt-1 text-[14px] text-white/55">
            Кабинет ваших артистов: <a href={`https://${props.address}`} target="_blank" rel="noreferrer" className="text-white/85 underline-offset-4 hover:underline">{props.address}</a>
          </p>
        </div>
      </header>
      {props.trialUntil ? (
        <Notice tone="info">Пробная неделя до {formatDate(props.trialUntil)}: настраивайте платформу, приглашайте артистов и проверяйте релизы. Выпуск на площадки включится после оплаты тарифа — принятые релизы подождут.</Notice>
      ) : !props.canSend ? (
        <Notice tone="warn">Доступ не оплачен: новые релизы отправить нельзя, новые артисты не регистрируются. Каталог, отчёты и статистика на месте. Продлите тариф в разделе «API и White Label».</Notice>
      ) : null}

      <nav className="flex gap-1.5 overflow-x-auto rounded-2xl border border-white/[0.07] bg-white/[0.025] p-1.5" aria-label="Разделы платформы">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => pick(item.id)}
            aria-current={tab === item.id ? "page" : undefined}
            className={`h-10 shrink-0 rounded-xl px-4 text-[13.5px] font-medium transition-colors ${tab === item.id ? "bg-white/[0.1] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]" : "text-white/70 hover:bg-white/[0.06]"}`}
          >
            {item.label}
            {item.id === "chats" && unreadChats ? <span className="ml-1.5 rounded-full bg-[var(--ux-accent)] px-1.5 text-[11px] font-semibold text-white">{unreadChats}</span> : null}
            {item.id === "review" && toReview ? <span className="ml-1.5 rounded-full bg-[var(--ux-accent)] px-1.5 text-[11px] font-semibold text-white">{toReview}</span> : null}
            {item.id === "payouts" && askedPayouts ? <span className="ml-1.5 rounded-full bg-[var(--ux-accent)] px-1.5 text-[11px] font-semibold text-white">{askedPayouts}</span> : item.id === "payouts" && unpaidPayouts ? <span className="ml-1.5 text-[11px] text-white/60">{unpaidPayouts}</span> : null}
          </button>
        ))}
      </nav>

      {tab === "home" ? <HomeTab {...props} toReview={toReview} onPick={pick} /> : null}
      {tab === "review" ? <ReviewTab releases={props.releases} canSend={props.canSend} /> : null}
      {tab === "chats" ? <PlatformChats artists={props.artists.map((artist) => ({ userId: artist.userId, name: artist.name, email: artist.email }))} threads={props.chatThreads} initialArtist={props.initialChatArtist} /> : null}
      {tab === "artists" ? <ArtistsTab artists={props.artists} releases={props.releases} payouts={props.payouts} applications={props.applications} address={props.address} contractShare={props.payouts.contractShare} /> : null}
      {tab === "payouts" ? <PayoutsTab payouts={props.payouts} requests={props.payoutRequests} /> : null}
      {tab === "look" ? <PlatformLook look={props.look} brandName={props.brandName} logoUrl={props.logoUrl} accentColor={props.accentColor} address={props.address} /> : null}
      {tab === "settings" ? (
        <PlatformSettings
          brandName={props.brandName}
          contract={props.contract}
          liveVersion={props.liveVersion}
          cashier={props.cashier}
          prices={props.prices}
          webhookUrl={props.webhookUrl}
          mail={props.mail}
          partnerEmail={props.partnerEmail}
          domain={props.domain}
          address={props.address}
          domainTarget={props.domainTarget}
          bot={props.bot}
        />
      ) : null}
      {tab === "api" ? <ApiTab apiKeys={props.apiKeys} apiBaseUrl={props.apiBaseUrl} webhook={props.webhook} slug={props.slug} /> : null}
    </div>
  );
}

// ---------- home ----------

function HomeTab(props: Parameters<typeof PartnerPlatformAdmin>[0] & { toReview: number; onPick: (tab: Tab) => void }) {
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const newArtists = props.artists.filter((artist) => new Date(artist.createdAt).getTime() > since).length;
  const paidByArtists = props.releases.filter((row) => row.paid).reduce((sum, row) => sum + row.priceRub, 0);
  const live = props.releases.filter((row) => LIVE.has(row.lifecycle ?? "")).length;
  const owed = props.payouts.quarters.reduce((sum, quarter) => sum + quarter.lines.filter((line) => !line.paidAt).reduce((acc, line) => acc + line.amount, 0), 0);
  const checklist: Array<{ done: boolean; title: string; text: string; tab: Tab; href?: string }> = [
    { done: props.liveVersion !== null, title: "Договор с артистами", text: props.contract?.review.status === "pending" ? "На проверке у нас — обычно до рабочего дня" : props.contract?.review.status === "rejected" ? "Нужно поправить — откройте комментарий" : "Без согласованного договора регистрация закрыта", tab: "settings" },
    { done: props.cashier !== null, title: "Приём оплаты", text: "ЮKassa, Т-Касса, Robokassa или по реквизитам. Можно выпускать бесплатно", tab: "settings" },
    { done: props.look.backgroundUrl !== null || props.look.backgroundVideoUrl !== null || props.look.theme !== "night", title: "Оформление", text: "Тема и фон страницы входа", tab: "look" },
    { done: props.domain?.status === "active", title: "Свой домен", text: "music.vashlabel.ru вместо нашего адреса", tab: "settings" },
    { done: props.mail.replyTo !== null || props.mail.smtp !== null, title: "Почта", text: "Ответы артистов на вашу почту, письма с вашего адреса", tab: "settings" },
    { done: props.imprintName !== null, title: "Свой импринт", text: props.imprintName ? `Релизы выходят как «${props.imprintName}»` : "Название лейбла на площадках (℗). Подайте его в «Мой импринт» — проверим и одобрим", tab: "settings", href: "/dashboard/profile#imprint" }
  ];
  const pendingSetup = checklist.filter((item) => !item.done);
  const queue = props.releases.filter((row) => row.state === "review" || (row.state === "awaiting_payment" && row.manualClaimAt)).slice(0, 4);

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Ждут проверки", value: String(props.toReview), tab: "review" as Tab, accent: props.toReview > 0 },
          { label: "Новых артистов за 30 дней", value: String(newArtists), tab: "artists" as Tab, accent: false },
          { label: "Оплачено артистами", value: rub(paidByArtists), tab: "review" as Tab, accent: false },
          { label: "К выплате артистам", value: rub(owed), tab: "payouts" as Tab, accent: owed > 0 }
        ].map((tile) => (
          <button key={tile.label} type="button" onClick={() => props.onPick(tile.tab)} className={`rounded-2xl border p-4 text-left transition hover:bg-white/[0.05] ${tile.accent ? "border-[color-mix(in_srgb,var(--ux-accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--ux-accent)_10%,transparent)]" : "border-white/[0.07] bg-white/[0.03]"}`}>
            <div className="text-[12px] uppercase tracking-[0.12em] text-white/60">{tile.label}</div>
            <div className="mt-1 text-[24px] font-semibold text-white">{tile.value}</div>
          </button>
        ))}
      </div>

      {pendingSetup.length ? (
        <section className={cardClass}>
          <h2 className="text-[18px] font-semibold text-white">Запуск платформы</h2>
          <p className="mt-1 text-[13px] text-white/60">Готово {checklist.length - pendingSetup.length} из {checklist.length}. Ссылка для артистов заработает, как только согласуем договор.</p>
          <ul className="mt-4 grid gap-2">
            {checklist.map((item) => (
              <li key={item.title}>
                <button type="button" onClick={() => (item.href ? window.open(item.href, "_blank") : props.onPick(item.tab))} className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.06] bg-black/15 p-3 text-left hover:bg-white/[0.04]">
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${item.done ? "bg-emerald-400 text-black" : "bg-white/[0.08] text-white/50"}`}>
                    {item.done ? <Check className="h-4 w-4" strokeWidth={3} /> : <span className="h-1.5 w-1.5 rounded-full bg-white/50" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[14px] font-semibold ${item.done ? "text-white/55" : "text-white"}`}>{item.title}</span>
                    <span className="block text-[12.5px] text-white/60">{item.text}</span>
                  </span>
                  {item.done ? null : <ArrowRight className="h-4 w-4 text-white/50" />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <section className={cardClass}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-semibold text-white">Ждут вас</h2>
            <button type="button" onClick={() => props.onPick("review")} className="text-[13px] text-white/60 hover:text-white">Все релизы →</button>
          </div>
          {queue.length === 0 ? (
            <p className="mt-4 text-[14px] text-white/60">Новых релизов на проверку нет. На площадках: {live}.</p>
          ) : (
            <ul className="mt-4 grid gap-2">
              {queue.map((row) => (
                <li key={row.id}>
                  <Link href={`/dashboard/partner/platform/release/${row.id}`} className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-black/15 p-2.5 hover:bg-white/[0.04]">
                    {row.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- covers come from our storage
                      <img src={row.coverUrl} alt="" className="h-11 w-11 rounded-lg object-cover" />
                    ) : (
                      <span className="grid h-11 w-11 place-items-center rounded-lg bg-white/[0.05]"><Music2 className="h-4 w-4 text-white/50" /></span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-white">{row.title}</span>
                      <span className="block truncate text-[12px] text-white/60">{row.artistName || row.artistEmail} · {statusLabel(row)}</span>
                    </span>
                    <ArrowRight className="h-4 w-4 text-white/50" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={cardClass}>
          <h2 className="text-[18px] font-semibold text-white">Ссылка для ваших артистов</h2>
          <p className="mt-1 text-[13px] text-white/60">По ней артист создаёт аккаунт на вашей платформе. Вставьте её в соцсети, на сайт или отправьте в личку.</p>
          <div className="mt-3"><CopyField value={`https://${props.address}/register`} /></div>
          <p className="mt-4 text-[12.5px] text-white/50">Всего артистов: {props.artists.length} · релизов на площадках: {live}</p>
        </section>
      </div>
    </div>
  );
}

// ---------- review ----------

function ReviewTab({ releases, canSend }: { releases: ReleaseRow[]; canSend: boolean }) {
  const router = useRouter();
  const needsYou = (row: ReleaseRow) => row.state === "review" || (row.state === "awaiting_payment" && Boolean(row.manualClaimAt));
  const [filter, setFilter] = React.useState<"mine" | "all">(releases.some(needsYou) ? "mine" : "all");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [returning, setReturning] = React.useState<string | null>(null);
  const [reasons, setReasons] = React.useState<string[]>([]);
  const [comment, setComment] = React.useState("");
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const shown = filter === "mine" ? releases.filter(needsYou) : releases;

  async function decide(releaseId: string, action: "send" | "return" | "confirm_paid") {
    const reason = [...reasons, comment.trim()].filter(Boolean).join(". ");
    setBusy(releaseId);
    setMessage(null);
    const result = await call("/api/partner/platform/releases", "POST", { releaseId, action, reason: action === "return" ? reason : undefined });
    setBusy(null);
    if (!result.ok) return setMessage({ tone: "error", text: errorText(result.data, "Не удалось сохранить решение.") });
    setReturning(null);
    setReasons([]);
    setComment("");
    setMessage({
      tone: "ok",
      text: action === "send" ? "Принято: релиз ушёл на выпуск. Артист видит статус в кабинете." : action === "confirm_paid" ? "Оплата отмечена — релиз ждёт вашей проверки." : "Релиз возвращён артисту с вашим комментарием."
    });
    router.refresh();
  }

  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[18px] font-semibold text-white">Проверка релизов</h2>
        <div className="flex gap-1.5">
          {(["mine", "all"] as const).map((value) => (
            <button key={value} type="button" onClick={() => setFilter(value)} className={`h-9 rounded-xl px-3 text-[13px] ${filter === value ? "bg-white/[0.12] text-white" : "text-white/55 hover:text-white"}`}>
              {value === "mine" ? "Ждут вас" : "Все"}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-white/60">
        Откройте релиз: обложка, плеер, авторы. Всё в порядке — «Принять», и мы выпустим его. Есть ошибка — «Вернуть»: артист исправит сам, повторно не платит.
      </p>
      {message ? <div className="mt-4"><Notice tone={message.tone}>{message.text}</Notice></div> : null}
      {shown.length === 0 ? (
        <p className="mt-5 text-[14px] text-white/55">{filter === "mine" ? "Сейчас ничего не ждёт вашей проверки." : "Артисты ещё не присылали релизы."}</p>
      ) : (
        <ul className="mt-5 grid gap-3">
          {shown.map((row) => {
            const day = parseMskDay(row.date.slice(0, 10));
            const fit = row.state === "review" && day ? fitReleaseDate(new Date(), day) : "ok";
            return (
              <li key={row.id} className="rounded-2xl border border-white/[0.06] bg-black/15 p-3.5">
                <div className="flex flex-wrap items-center gap-3">
                  {row.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- covers come from our storage
                    <img src={row.coverUrl} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-white/[0.05]"><Music2 className="h-5 w-5 text-white/50" /></span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold text-white">{row.title}</div>
                    <div className="truncate text-[12.5px] text-white/60">{row.performer ?? "—"} · {TYPE[row.type] ?? row.type} · выход {formatDate(row.date)}</div>
                    <div className="truncate text-[12px] text-white/50">
                      {row.viaApi ? "Отправлен через API" : `${row.artistName || row.artistEmail} · ${row.paid ? `оплачено ${rub(row.priceRub)}` : row.priceRub ? `${rub(row.priceRub)}, не оплачен` : "бесплатно"}`}
                      {row.upc ? ` · UPC ${row.upc}` : ""}
                    </div>
                  </div>
                  <span className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[12px] text-white/70">{statusLabel(row)}</span>
                </div>
                {fit !== "ok" ? (
                  <p className="mt-3 flex items-start gap-2 text-[12.5px] text-white/85/90">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> До выхода меньше двух рабочих дней — может не успеть на площадки. Верните с причиной «Дата».
                  </p>
                ) : null}
                {row.state === "returned" && row.returnedReason ? <p className="mt-3 text-[12.5px] text-white/55">Ваш комментарий: {row.returnedReason}</p> : null}
                {row.state === "awaiting_payment" && row.manualClaimAt ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-[13px] text-white/70">Артист отметил оплату {formatDate(row.manualClaimAt, true)}. Проверьте поступление {rub(row.priceRub)}.</span>
                    <button type="button" onClick={() => decide(row.id, "confirm_paid")} disabled={busy === row.id} className={primaryButton}>
                      <Wallet className="h-4 w-4" /> Оплата получена
                    </button>
                  </div>
                ) : null}
                {row.state === "review" ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href={`/dashboard/partner/platform/release/${row.id}`} className={ghostButton}>Открыть и послушать</Link>
                    <button type="button" onClick={() => decide(row.id, "send")} disabled={!canSend || busy === row.id} className={primaryButton}>
                      {busy === row.id && returning !== row.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Принять и выпустить
                    </button>
                    <button type="button" onClick={() => setReturning(returning === row.id ? null : row.id)} className={ghostButton}>
                      <Undo2 className="h-4 w-4" /> Вернуть
                    </button>
                  </div>
                ) : null}
                {returning === row.id ? (
                  <div className="mt-3 grid gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3">
                    <div className="text-[12.5px] text-white/60">Что исправить — можно выбрать несколько:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {RETURN_REASONS.map((reason) => {
                        const on = reasons.includes(reason);
                        return (
                          <button
                            key={reason}
                            type="button"
                            onClick={() => setReasons(on ? reasons.filter((item) => item !== reason) : [...reasons, reason])}
                            className={`rounded-full border px-3 py-1.5 text-[12.5px] transition ${on ? "border-white/20 bg-white/[0.1] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]" : "border-white/[0.12] text-white/75 hover:bg-white/[0.06]"}`}
                          >
                            {reason.split(":")[0]}
                          </button>
                        );
                      })}
                    </div>
                    {reasons.length ? <ul className="grid gap-1 text-[12.5px] text-white/65">{reasons.map((reason) => <li key={reason}>• {reason}</li>)}</ul> : null}
                    <textarea
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                      placeholder="Свой комментарий (необязательно)"
                      className="min-h-[70px] w-full rounded-2xl border-0 bg-white/[0.05] px-4 py-3 text-[14px] text-white outline-none placeholder:text-white/50 focus:ring-2 focus:ring-white/25"
                    />
                    <div>
                      <button type="button" onClick={() => decide(row.id, "return")} disabled={busy === row.id || (reasons.length === 0 && comment.trim().length < 3)} className={primaryButton}>
                        {busy === row.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Вернуть артисту
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---------- artists ----------

function ArtistsTab({
  artists,
  releases,
  payouts,
  applications,
  address,
  contractShare
}: {
  artists: ArtistRow[];
  releases: ReleaseRow[];
  payouts: PayoutsView;
  applications: ApplicationRow[];
  address: string;
  contractShare: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState<string | null>(null);
  const [share, setShare] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const artist = artists.find((row) => row.userId === open) ?? null;
  const shown = artists.filter((row) => !query.trim() || `${row.name} ${row.email}`.toLowerCase().includes(query.trim().toLowerCase()));

  async function saveShare() {
    if (!artist) return;
    const result = await call("/api/partner/platform/payouts", "POST", { action: "share", artistUserId: artist.userId, share: share.trim() === "" ? null : Number(share) });
    if (!result.ok) return setMessage({ tone: "error", text: errorText(result.data, "Не удалось сохранить.") });
    setMessage({
      tone: "ok",
      text: result.data.offered ? "Предложение отправлено артисту. Доля изменится, когда он примет его в кабинете." : "Предложение отменено — действует прежняя доля."
    });
    router.refresh();
  }

  return (
    <div className="grid gap-5">
      <section className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[18px] font-semibold text-white">Артисты · {artists.length}</h2>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск по имени или почте" className={`${inputClass} max-w-[280px]`} />
        </div>
        <p className="mt-2 text-[13px] text-white/60">Ссылка для регистрации:</p>
        <div className="mt-2 max-w-[560px]"><CopyField value={`https://${address}/register`} /></div>
        {shown.length === 0 ? (
          <p className="mt-5 text-[14px] text-white/55">{artists.length ? "Никого не нашли." : "Пока никто не зарегистрировался."}</p>
        ) : (
          <ul className="mt-5 grid gap-2">
            {shown.map((row) => (
              <li key={row.userId}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(row.userId);
                    setShare(row.share === null ? "" : String(row.share));
                    setMessage(null);
                  }}
                  className="flex w-full flex-wrap items-center gap-3 rounded-2xl border border-white/[0.06] bg-black/15 p-3 text-left text-[13.5px] hover:bg-white/[0.04]"
                >
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-white/[0.08] text-[13px] font-semibold text-white">{(row.name || row.email).slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-white">{row.name || "Без имени"}</span>
                    <span className="block truncate text-[12px] text-white/60">{row.email}</span>
                  </span>
                  <span className="text-[12.5px] text-white/55">{row.releases} рел.</span>
                  {row.signed ? <span className="text-[12.5px] text-emerald-200">договор ✓</span> : <span className="text-[12.5px] text-white/85/80">без подписи</span>}
                  <ArrowRight className="h-4 w-4 text-white/50" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {artist ? (
        <div className="fixed inset-0 z-[80] flex justify-end bg-black/50" onClick={() => setOpen(null)}>
          <aside className="h-full w-full max-w-[480px] overflow-y-auto border-l border-white/10 bg-[#151516] p-6" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[20px] font-semibold text-white">{artist.name || "Без имени"}</h3>
                <a href={`mailto:${artist.email}`} className="text-[13px] text-white/55 hover:text-white">{artist.email}</a>
              </div>
              <button type="button" onClick={() => setOpen(null)} className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 text-white/70" aria-label="Закрыть">
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-3 text-[13px]">
              <div className="rounded-2xl bg-white/[0.04] p-3"><dt className="text-white/60">С вами с</dt><dd className="mt-0.5 text-white">{formatDate(artist.createdAt)}</dd></div>
              <div className="rounded-2xl bg-white/[0.04] p-3"><dt className="text-white/60">Договор</dt><dd className="mt-0.5 text-white">{artist.signed ? `подписан ${formatDate(artist.signedAt)}` : "не подписан"}</dd></div>
              <div className="rounded-2xl bg-white/[0.04] p-3">
                <dt className="text-white/60">Заплатил вам</dt>
                <dd className="mt-0.5 text-white">{rub(releases.filter((row) => row.artistUserId === artist.userId && row.paid).reduce((sum, row) => sum + row.priceRub, 0))}</dd>
              </div>
              <div className="rounded-2xl bg-white/[0.04] p-3">
                <dt className="text-white/60">Начислено ему</dt>
                <dd className="mt-0.5 text-white">{rub(payouts.quarters.flatMap((quarter) => quarter.lines).filter((line) => line.artistUserId === artist.userId).reduce((sum, line) => sum + line.amount, 0))}</dd>
              </div>
            </dl>
            <h4 className="mt-6 text-[14px] font-semibold text-white">Доля артиста</h4>
            <p className="mt-1 text-[12.5px] text-white/60">
              Сейчас: <span className="text-white/80">{artist.share ?? contractShare ?? "—"}%</span>
              {artist.share === null ? " — по договору" : ` — особые условия (по договору ${contractShare ?? "—"}%)`}. Другую долю артист должен принять в кабинете: до этого всё считается по-старому, а принятая действует для следующих отчётов.
            </p>
            {artist.shareOffer ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--ux-accent)_35%,transparent)] bg-[color-mix(in_srgb,var(--ux-accent)_10%,transparent)] px-3 py-2 text-[13px] text-white/85">
                <span>
                  Предложили {artist.shareOffer.share === null ? `вернуть договорные ${contractShare ?? "—"}%` : `${artist.shareOffer.share}%`} · {formatDate(artist.shareOffer.offeredAt)} · ждёт ответа артиста
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const result = await call("/api/partner/platform/payouts", "POST", { action: "share", artistUserId: artist.userId, share: artist.share });
                    setMessage(result.ok ? { tone: "ok", text: "Предложение отменено." } : { tone: "error", text: errorText(result.data, "Не получилось.") });
                    router.refresh();
                  }}
                  className="text-[12.5px] text-white/70 underline-offset-2 hover:underline"
                >
                  Отменить
                </button>
              </div>
            ) : null}
            <div className="mt-2 flex gap-2">
              <input value={share} onChange={(event) => setShare(event.target.value.replace(/\D/gu, "").slice(0, 3))} placeholder={String(contractShare ?? "")} className={`${inputClass} max-w-[120px]`} inputMode="numeric" aria-label="Новая доля, %" />
              <button type="button" onClick={saveShare} className={ghostButton}>Предложить</button>
            </div>
            {message ? <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div> : null}
            <ExpensesBlock artistUserId={artist.userId} payouts={payouts} />
            <h4 className="mt-6 text-[14px] font-semibold text-white">Релизы и участники</h4>
            <p className="mt-1 text-[12.5px] text-white/60">Битмейкер, фит, соавтор — получают свой процент от денег артиста с релиза.</p>
            <ul className="mt-2 grid gap-2">
              {releases.filter((row) => row.artistUserId === artist.userId).map((row) => (
                <li key={row.id} className="grid gap-2">
                  <Link href={`/dashboard/partner/platform/release/${row.id}`} className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-black/20 p-2.5 hover:bg-white/[0.04]">
                    {row.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- covers come from our storage
                      <img src={row.coverUrl} alt="" className="h-10 w-10 rounded-lg object-cover" />
                    ) : (
                      <span className="grid h-10 w-10 place-items-center rounded-lg bg-white/[0.05]"><Music2 className="h-4 w-4 text-white/50" /></span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-white">{row.title}</span>
                      <span className="block truncate text-[12px] text-white/60">{statusLabel(row)} · {formatDate(row.date)}{payouts.splits[row.id]?.length ? ` · участников: ${payouts.splits[row.id].length}` : ""}</span>
                    </span>
                  </Link>
                  <details className="rounded-2xl border border-white/[0.05] bg-white/[0.02] px-3 py-2">
                    <summary className="cursor-pointer text-[12.5px] text-white/65">Доли участников</summary>
                    <div className="mt-3">
                      <SplitEditor releaseId={row.id} ownerName={artist.name || artist.email} initial={payouts.splits[row.id] ?? []} endpoint="/api/partner/platform/payouts" />
                    </div>
                  </details>
                </li>
              ))}
              {releases.every((row) => row.artistUserId !== artist.userId) ? <li className="text-[13px] text-white/60">Релизов пока нет.</li> : null}
            </ul>
          </aside>
        </div>
      ) : null}

      <section className={cardClass}>
        <h2 className="text-[18px] font-semibold text-white">Заявки с вашего сайта</h2>
        <p className="mt-2 text-[13px] text-white/60">Сюда попадают заявки, которые ваш сайт отправляет через API (POST /applications).</p>
        {applications.length === 0 ? (
          <p className="mt-4 text-[14px] text-white/55">Заявок пока нет.</p>
        ) : (
          <ul className="mt-4 grid gap-2">
            {applications.slice(0, 100).map((item) => (
              <li key={item.id} className="rounded-2xl border border-white/[0.06] bg-black/15 p-3 text-[13.5px]">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-semibold text-white">{item.name}</span>
                  <span className="text-[12px] text-white/50">{formatDate(item.createdAt, true)}</span>
                </div>
                <div className="text-white/70">{item.contact}{item.source ? ` · ${item.source}` : ""}</div>
                {item.message ? <p className="mt-1 whitespace-pre-wrap text-white/60">{item.message}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ---------- payouts ----------

function artistWord(count: number): string {
  const n = count % 100;
  if (n % 10 === 1 && n !== 11) return "артист";
  if (n % 10 >= 2 && n % 10 <= 4 && (n < 12 || n > 14)) return "артиста";
  return "артистов";
}

function PayoutsTab({ payouts, requests }: { payouts: PayoutsView; requests: PayoutRequestRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const totalLeft = payouts.balances.reduce((sum, balance) => sum + balance.left, 0);

  async function act(key: string, body: Record<string, unknown>, ok: (data: Record<string, unknown>) => string) {
    setBusy(key);
    setNote(null);
    const result = await call("/api/partner/platform/payouts", "POST", body);
    setBusy(null);
    if (!result.ok) return setNote({ tone: "error", text: errorText(result.data, "Не удалось сохранить.") });
    setNote({ tone: "ok", text: ok(result.data) });
    router.refresh();
  }

  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-white">Выплаты артистам</h2>
          <p className="mt-1 max-w-[680px] text-[13px] leading-relaxed text-white/60">
            Каждый квартальный отчёт мы раскладываем по вашим артистам: доход от их релизов × их доля по договору{payouts.contractShare !== null ? ` (${payouts.contractShare}%)` : ""}.
            Участники релизов получают свой процент, ваши расходы на артиста возвращаются из его начислений.
            Артист просит выплату сам — заявки сверху. Можно и без заявки: отметьте «Выплачено» у строки, артист получит PDF-отчёт.
          </p>
        </div>
        {payouts.quarters.length ? (
          <a href="/api/partner/platform/payouts" className={ghostButton}>
            <Download className="h-4 w-4" /> Таблица для бухгалтерии
          </a>
        ) : null}
      </div>
      {totalLeft > 0 ? <p className="mt-3 text-[12.5px] text-white/55">Ещё не вернулось ваших расходов на артистов: {rub(totalLeft)} — подробности в карточке артиста.</p> : null}
      <LabelPayoutRequests requests={requests} />
      {note ? <div className="mt-4"><Notice tone={note.tone}>{note.text}</Notice></div> : null}
      {payouts.quarters.length === 0 ? (
        <p className="mt-5 text-[14px] text-white/55">Пока нечего делить: строки появятся с первым квартальным отчётом по вышедшим релизам ваших артистов.</p>
      ) : (
        <div className="mt-5 grid gap-5">
          {payouts.quarters.map((quarter) => {
            const unsent = quarter.lines.filter((line) => !line.mailedAt && line.artistEmail).length;
            return (
              <div key={quarter.reportId} className="rounded-2xl border border-white/[0.06] bg-black/15 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[16px] font-semibold text-white">{quarter.quarterLabel}</h3>
                  {unsent ? (
                    <button type="button" disabled={busy !== null} onClick={() => act(`all:${quarter.reportId}`, { action: "mail_all", reportId: quarter.reportId }, (data) => {
                      const sent = Number(data.sent ?? 0);
                      const left = Number(data.left ?? 0);
                      return left > 0
                        ? `Отправили ${sent}. Остальные ${left} уйдут сами примерно за ${etaText(Number(data.etaMinutes ?? 60))} — почта отправляет письма порциями, страницу можно закрыть.`
                        : `Отчёты отправлены: ${sent}.`;
                    })} className={ghostButton}>
                      {busy === `all:${quarter.reportId}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Отправить отчёты всем ({unsent})
                    </button>
                  ) : null}
                </div>
                <QuarterSummary quarter={quarter} />
                <h4 className="mt-5 text-[13px] font-semibold uppercase tracking-[0.06em] text-white/60">Кому сколько</h4>
                <ul className="mt-2 grid gap-2">
                  {quarter.lines.map((line) => {
                    const key = `${quarter.reportId}:${line.partyKey}:${line.role}`;
                    const pdf = `/api/partner/platform/payouts?reportId=${encodeURIComponent(quarter.reportId)}&party=${encodeURIComponent(line.partyKey)}&role=${line.role}`;
                    return (
                      <li key={key} className="rounded-xl bg-white/[0.03] p-3 text-[13.5px]">
                        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                        <span className="min-w-0">
                          <span className="flex items-center gap-2 truncate font-semibold text-white">
                            {line.artistName}
                            {line.role === "participant" ? <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-normal text-white/60">участник</span> : null}
                          </span>
                          <span className="block break-words text-[12px] text-white/60">
                            {line.releases.map((release) => `${release.title} ${rub(release.amount)}${release.percent < 100 ? ` (${release.percent}%)` : ""}`).join(" · ")}
                          </span>
                          {line.recouped > 0 ? <span className="block text-[12px] text-white/85/75">начислено {rub(line.gross)}, удержано в счёт расходов {rub(line.recouped)}</span> : null}
                        </span>
                        <span className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:justify-end">
                        <span className="min-w-[96px] text-[15px] font-semibold text-white tabular-nums sm:text-right">{rub(line.amount)}</span>
                        <a href={pdf} target="_blank" rel="noreferrer" className="inline-flex h-9 w-[52px] items-center justify-center rounded-xl border border-white/10 text-[12.5px] text-white/75 hover:bg-white/[0.06]">PDF</a>
                        {line.artistEmail ? (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => act(`mail:${key}`, { action: "mail", reportId: quarter.reportId, artistUserId: line.partyKey, role: line.role }, () => `Отчёт отправлен на ${line.artistEmail}.`)}
                            className="inline-flex h-9 w-[104px] items-center justify-center rounded-xl border border-white/10 text-[12.5px] text-white/75 hover:bg-white/[0.06]"
                            title={line.mailedAt ? `Отправлен ${formatDate(line.mailedAt, true)}` : "Отправить PDF на почту"}
                          >
                            {busy === `mail:${key}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : line.mailedAt ? "отправлен ✓" : "На почту"}
                          </button>
                        ) : (
                          <span className="inline-flex h-9 w-[104px] items-center justify-center text-[11.5px] text-white/50" title="Почта участника не указана">нет почты</span>
                        )}
                        {line.paidAt ? (
                          <button type="button" disabled={busy !== null} onClick={() => act(`pay:${key}`, { action: "unpaid", reportId: quarter.reportId, artistUserId: line.partyKey }, () => "Отметка снята.")} className="inline-flex h-9 w-[132px] items-center justify-center rounded-xl bg-emerald-400/15 text-[12px] text-emerald-200 tabular-nums hover:bg-emerald-400/20" title={`Выплачено ${formatDate(line.paidAt)}. Нажмите, чтобы снять отметку`}>
                            выплачено {new Date(line.paidAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => act(`pay:${key}`, { action: "paid", reportId: quarter.reportId, artistUserId: line.partyKey }, (data) => (data.mailed ? `Выплата отмечена, отчёт ушёл на ${line.artistEmail}.` : "Выплата отмечена."))}
                            className="inline-flex h-9 w-[132px] items-center justify-center gap-1.5 rounded-xl bg-[var(--ux-accent)] text-[12.5px] font-semibold text-white disabled:opacity-50 transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]"
                          >
                            {busy === `pay:${key}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Выплачено
                          </button>
                        )}
                        </span>
                        </div>
                        <details className="group mt-2">
                          <summary className="cursor-pointer list-none text-[12.5px] text-white/55 hover:text-white">
                            <span className="group-open:hidden">Как посчитано ↓</span>
                            <span className="hidden group-open:inline">Скрыть расчёт ↑</span>
                          </summary>
                          <div className="mt-2">
                            <PayoutBreakdownView line={line} ownerLabel="Доля артиста" />
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function etaText(minutes: number): string {
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.round(minutes / 6) / 10;
  return `${new Intl.NumberFormat("ru-RU").format(hours)} ч`;
}

/** One quarter at a glance: what came, who gets what, what comes back and what the label keeps. */
function QuarterSummary({ quarter }: { quarter: PayoutQuarter }) {
  const sum = (lines: PayoutQuarter["lines"]) => Math.round(lines.reduce((total, line) => total + line.amount, 0) * 100) / 100;
  const owners = quarter.lines.filter((line) => line.role === "owner");
  const toArtists = sum(owners);
  const toParticipants = sum(quarter.lines.filter((line) => line.role === "participant"));
  const recouped = Math.round(owners.reduce((total, line) => total + line.recouped, 0) * 100) / 100;
  const labelShare = Math.max(0, Math.round((quarter.labelKeeps - recouped) * 100) / 100);
  const paid = sum(quarter.lines.filter((line) => line.paidAt));
  const unpaidLines = quarter.lines.filter((line) => !line.paidAt && line.amount > 0);
  const toPay = sum(unpaidLines);
  const parts = [
    { key: "artists", label: "Артистам", value: toArtists, color: "#a78bfa", note: `${owners.length} ${artistWord(owners.length)}` },
    { key: "participants", label: "Участникам", value: toParticipants, color: "#60a5fa", note: "битмейкеры, фиты, соавторы" },
    { key: "recouped", label: "Возврат расходов", value: recouped, color: "#f59e0b", note: "подтверждённые артистами" },
    { key: "label", label: "Ваша доля", value: labelShare, color: "#34d399", note: "по договорам с артистами" }
  ];
  const base = quarter.income > 0 ? quarter.income : 1;
  const money = (value: number) => `${new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} ₽`;
  const share = (value: number) => `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format((value / base) * 100)}%`;
  return (
    <div className="mt-3 grid gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[12px] uppercase tracking-[0.06em] text-white/60">Пришло по отчёту</div>
          <div className="text-[28px] font-semibold leading-tight tracking-tight text-white tabular-nums">{money(quarter.income)}</div>
        </div>
        <div className="text-right">
          <div className="text-[12px] uppercase tracking-[0.06em] text-white/60">Остаётся вам</div>
          <div className="text-[28px] font-semibold leading-tight tracking-tight text-emerald-300 tabular-nums">{money(quarter.labelKeeps)}</div>
          {recouped > 0 ? <div className="text-[12px] text-white/60">из них {money(recouped)} — возврат ваших расходов</div> : null}
        </div>
      </div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-white/[0.06]" role="img" aria-label="Как делится доход квартала">
        {parts.filter((part) => part.value > 0).map((part) => (
          <span key={part.key} style={{ width: `${(part.value / base) * 100}%`, background: part.color }} className="h-full first:rounded-l-full last:rounded-r-full" title={`${part.label}: ${money(part.value)}`} />
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {parts.map((part) => (
          <div key={part.key} className="rounded-xl bg-black/20 p-3">
            <div className="flex items-center gap-2 truncate text-[12.5px] text-white/60">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: part.color }} />
              <span className="truncate">{part.label}</span>
            </div>
            <div className="mt-1 text-[17px] font-semibold text-white tabular-nums">{money(part.value)}</div>
            <div className="text-[12px] text-white/50">
              {share(part.value)} · {part.note}
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-white/[0.06] pt-3 text-[13px]">
        <span className="text-white/60">
          Выплачено <span className="font-semibold text-white tabular-nums">{money(paid)}</span>
        </span>
        {toPay > 0 ? (
          <span className="text-white/85/90">
            Ещё выплатить <span className="font-semibold tabular-nums">{money(toPay)}</span> — {unpaidLines.map((line) => line.artistName).join(", ")}
          </span>
        ) : (
          <span className="text-emerald-300">Всем выплачено</span>
        )}
      </div>
    </div>
  );
}

/** The label's expenses on one artist (clip, promo): they come back from his next payouts. */
function ExpensesBlock({ artistUserId, payouts }: { artistUserId: string; payouts: PayoutsView }) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [receipt, setReceipt] = React.useState<{ url: string; name: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const items = payouts.expenses.filter((expense) => expense.artistUserId === artistUserId);

  async function attach(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      setReceipt({ url: await uploadPlatformFile(file, { receipt: true }), name: file.name });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось загрузить чек.");
    } finally {
      setBusy(false);
    }
  }
  const balance = payouts.balances.find((item) => item.artistUserId === artistUserId);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    const result = await call("/api/partner/platform/payouts", "POST", body);
    setBusy(false);
    if (!result.ok) return setError(errorText(result.data, "Не удалось сохранить."));
    setTitle("");
    setAmount("");
    setReceipt(null);
    router.refresh();
  }

  const statusChip = (expense: PayoutsView["expenses"][number]) =>
    expense.status === "confirmed" ? (
      <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[11.5px] text-emerald-200">подтверждён</span>
    ) : expense.status === "declined" ? (
      <span className="rounded-full bg-rose-400/15 px-2 py-0.5 text-[11.5px] text-rose-200">отклонён</span>
    ) : (
      <span className="rounded-full bg-[color-mix(in_srgb,var(--ux-accent)_20%,transparent)] px-2 py-0.5 text-[11.5px] text-white/85">ждёт артиста</span>
    );

  return (
    <div className="mt-6">
      <h4 className="text-[14px] font-semibold text-white">Расходы на артиста</h4>
      <p className="mt-1 text-[12.5px] text-white/60">
        Клип, промо, обложка — что вы оплатили за артиста. Приложите чек или счёт: артист подтверждает расход у себя в кабинете, и только тогда он удерживается из его следующих начислений.
      </p>
      {balance ? (
        <div className="mt-2 rounded-2xl bg-white/[0.04] p-3 text-[13px] text-white/75">
          Потрачено {rub(balance.total)} · вернулось {rub(balance.recouped)} · <span className="font-semibold text-white">осталось {rub(balance.left)}</span>
        </div>
      ) : null}
      {items.length ? (
        <ul className="mt-2 grid gap-1.5">
          {items.map((expense) => (
            <li key={expense.id} className="rounded-xl bg-black/20 px-3 py-2.5 text-[13px]">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1">
                <span className="min-w-0 break-words font-medium text-white/85">{expense.title}</span>
                <span className="text-right font-semibold text-white tabular-nums">{rub(expense.amount)}</span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-white/60">
                  {statusChip(expense)}
                  <span>{formatDate(expense.createdAt)}</span>
                  <span aria-hidden>·</span>
                  {expense.receiptUrl ? (
                    <a href={expense.receiptUrl} target="_blank" rel="noreferrer" className="text-white/65 underline underline-offset-4 hover:text-white">открыть чек</a>
                  ) : (
                    <span className="text-white/50">без чека</span>
                  )}
                </span>
                <span className="flex justify-end">
                  {expense.status !== "confirmed" ? (
                    <button type="button" onClick={() => send({ action: "expense_remove", expenseId: expense.id })} disabled={busy} className="grid h-6 w-6 place-items-center rounded-md text-white/50 hover:bg-white/[0.06] hover:text-white" aria-label="Удалить расход">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </span>
              </div>
              {expense.status === "declined" && expense.declineReason ? <p className="mt-1 text-[12px] text-rose-200/80">Артист: «{expense.declineReason}»</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_104px_auto] gap-2">
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="На что: клип, обложка, промо" aria-label="На что потрачено" className={`${inputClass} h-10 min-w-0`} />
        <input value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^\d.,]/gu, ""))} placeholder="Сумма, ₽" aria-label="Сумма, ₽" className={`${inputClass} h-10 min-w-0`} inputMode="decimal" />
        <button type="button" onClick={() => send({ action: "expense_add", artistUserId, title, amount: Number(amount.replace(",", ".")), receiptUrl: receipt?.url ?? null })} disabled={busy || !title.trim() || !amount} className={`${ghostButton} h-10`} aria-label="Добавить расход">
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-white/60 hover:text-white">
        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(event) => void attach(event.target.files?.[0])} aria-label="Чек или счёт" />
        <span className="rounded-lg border border-white/10 px-2.5 py-1">{receipt ? `Чек: ${receipt.name}` : "Приложить чек или счёт (JPG, PNG, PDF)"}</span>
        {receipt ? <button type="button" onClick={(event) => { event.preventDefault(); setReceipt(null); }} className="text-white/50 hover:text-white">убрать</button> : null}
      </label>
      {error ? <p className="mt-2 text-[12.5px] text-rose-300">{error}</p> : null}
    </div>
  );
}

// ---------- API, webhook, widget ----------

type WebhookLogItem = { id: string; event: string; createdAt: string; attempts: number; state: "pending" | "delivered" | "failed"; lastStatus: number | null; nextAt: string | null };

const WEBHOOK_EVENT_LABEL: Record<string, string> = {
  "artist.joined": "Новый артист",
  "release.submitted": "Релиз отправлен",
  "release.paid": "Релиз оплачен",
  "release.sent": "Релиз ушёл на модерацию",
  "release.returned": "Релиз возвращён артисту",
  "release.approved": "Модерация приняла",
  "release.changes_required": "Модерация вернула на правки",
  "release.rejected": "Модерация отклонила",
  "application.created": "Заявка с сайта",
  test: "Тест"
};

/** The last 30 events sent to the partner's site: what was sent, what the site answered, what comes next. */
function WebhookLog({ refreshKey }: { refreshKey: string | null }) {
  const [items, setItems] = React.useState<WebhookLogItem[] | null>(null);
  const [resending, setResending] = React.useState<string | null>(null);
  const load = React.useCallback(async () => {
    const result = await call("/api/partner/platform/webhook", "GET");
    if (result.ok && Array.isArray(result.data.items)) setItems(result.data.items as WebhookLogItem[]);
  }, []);
  React.useEffect(() => {
    if (refreshKey === null) void load();
  }, [refreshKey, load]);
  const time = (iso: string) => new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="mt-5 border-t border-white/[0.06] pt-4">
      <h3 className="text-[14px] font-semibold text-white">Последние отправки</h3>
      {items === null ? (
        <p className="mt-2 text-[13px] text-white/50">Загружаем…</p>
      ) : items.length === 0 ? (
        <p className="mt-2 text-[13px] text-white/60">Пока ничего не отправляли. Нажмите «Отправить тест», чтобы проверить адрес.</p>
      ) : (
        <ul className="mt-2 grid gap-1.5">
          {items.map((item) => {
            const answered = item.lastStatus === null ? "ещё не отправляли" : item.lastStatus === 0 ? "сайт не ответил" : `ответ ${item.lastStatus}`;
            return (
              <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-black/20 px-3 py-2 text-[13px]">
                <div className="min-w-0">
                  <div className="truncate text-white/85">{WEBHOOK_EVENT_LABEL[item.event] ?? item.event}</div>
                  <div className="truncate text-[12px] text-white/50 tabular-nums">
                    {time(item.createdAt)} · {answered}
                    {item.attempts > 1 ? ` · попыток: ${item.attempts}` : ""}
                    {item.state === "pending" && item.nextAt && item.lastStatus !== null ? ` · повтор ${time(item.nextAt)}` : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11.5px] ${
                      item.state === "delivered" ? "bg-emerald-400/15 text-emerald-200" : item.state === "failed" ? "bg-rose-400/15 text-rose-200" : "bg-[color-mix(in_srgb,var(--ux-accent)_20%,transparent)] text-white/85"
                    }`}
                  >
                    {item.state === "delivered" ? "доставлено" : item.state === "failed" ? "не доставлено" : "повторим"}
                  </span>
                  {item.state !== "delivered" ? (
                    <button
                      type="button"
                      disabled={resending !== null}
                      onClick={async () => {
                        setResending(item.id);
                        await call("/api/partner/platform/webhook", "POST", { resend: item.id });
                        setResending(null);
                        void load();
                      }}
                      className="text-[12px] text-white/60 underline-offset-2 hover:text-white hover:underline disabled:opacity-50"
                    >
                      {resending === item.id ? "Отправляем…" : "Ещё раз"}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ApiTab({ apiKeys, apiBaseUrl, webhook, slug }: { apiKeys: KeyRow[]; apiBaseUrl: string; webhook: { url: string; createdAt: string } | null; slug: string }) {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [mode, setMode] = React.useState<"live" | "test">("live");
  const [freshKey, setFreshKey] = React.useState<string | null>(null);
  const [webhookUrl, setWebhookUrl] = React.useState(webhook?.url ?? "");
  const [freshSecret, setFreshSecret] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const origin = apiBaseUrl.replace(/\/api\/v1$/u, "");

  async function run(kind: string, url: string, method: string, body: unknown, onOk: (data: Record<string, unknown>) => string) {
    setBusy(kind);
    setMessage(null);
    const result = await call(url, method, body);
    setBusy(null);
    if (!result.ok) return setMessage({ tone: "error", text: errorText(result.data, "Не получилось.") });
    setMessage({ tone: "ok", text: onOk(result.data) });
    router.refresh();
  }

  const widgetCode = `<div data-icm-label="${slug}" data-show="releases,buttons"></div>\n<script src="${origin}/widgets/label.js" async></script>`;

  return (
    <div className="grid gap-5">
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <section className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[18px] font-semibold text-white">Ключи API</h2>
          <a href="/developers" target="_blank" rel="noreferrer" className="text-[13.5px] text-white/70 underline-offset-4 hover:text-white hover:underline">Документация</a>
        </div>
        <p className="mt-2 text-[13px] text-white/60">
          Адрес API: <code className="text-white/75">{apiBaseUrl}</code>. Ключ храните только на сервере вашего сайта — не вставляйте его в код страницы. Тестовый ключ читает всё, но ничего не меняет.
        </p>
        {freshKey ? (
          <div className="mt-4 rounded-2xl border border-emerald-300/25 bg-emerald-300/[0.06] p-4">
            <p className="text-[13.5px] text-emerald-100">Скопируйте ключ сейчас — больше мы его не покажем:</p>
            <div className="mt-2"><CopyField value={freshKey} /></div>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Название, например «Сайт на Tilda»" className={`${inputClass} max-w-[320px]`} maxLength={80} />
          <select value={mode} onChange={(event) => setMode(event.target.value === "test" ? "test" : "live")} className="h-12 rounded-2xl border-0 bg-white/[0.05] px-3 text-[14px] text-white outline-none">
            <option value="live">Рабочий</option>
            <option value="test">Тестовый</option>
          </select>
          <button
            type="button"
            disabled={busy !== null || name.trim().length < 2}
            onClick={() =>
              void run("key", "/api/partner/platform/keys", "POST", { name, mode }, (data) => {
                setFreshKey(typeof data.key === "string" ? data.key : null);
                setName("");
                return "Ключ создан.";
              })
            }
            className={primaryButton}
          >
            <KeyRound className="h-4 w-4" /> Создать ключ
          </button>
        </div>
        {apiKeys.length ? (
          <ul className="mt-4 grid gap-2">
            {apiKeys.map((key) => (
              <li key={key.id} className={`flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.06] bg-black/15 p-3 text-[13.5px] ${key.revokedAt ? "opacity-50" : ""}`}>
                <code className="text-white/80">{key.prefix}…</code>
                <span className="text-white">{key.name}</span>
                <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11.5px] text-white/60">{key.mode === "test" ? "тестовый" : "рабочий"}</span>
                <span className="flex-1 text-[12px] text-white/50">
                  создан {formatDate(key.createdAt)} · {key.revokedAt ? `отозван ${formatDate(key.revokedAt)}` : key.lastUsedAt ? `последний запрос ${formatDate(key.lastUsedAt, true)}` : "ещё не использовался"}
                </span>
                {key.revokedAt ? null : (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => window.confirm(`Отозвать ключ «${key.name}»? Сайт с этим ключом перестанет получать ответы.`) && void run(key.id, `/api/partner/platform/keys?id=${key.id}`, "DELETE", undefined, () => "Ключ отозван.")}
                    className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 text-white/60 hover:bg-white/[0.05]"
                    aria-label="Отозвать ключ"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <section className={cardClass}>
        <h2 className="text-[18px] font-semibold text-white">Вебхук</h2>
        <p className="mt-2 text-[13px] text-white/60">
          Нужен, только если у вас свой сайт или CRM с программистом. Мы сами сообщим вашему сайту, когда регистрируется артист, приходит или оплачивается релиз, модерация принимает или возвращает его, приходит заявка с сайта. Не ответил сайт — повторим через 1, 5, 30 минут, 2 и 6 часов. Технически: POST с JSON, подпись в заголовке X-ICM-Signature (HMAC-SHA256), номер отправки в X-ICM-Delivery.
        </p>
        {freshSecret ? (
          <div className="mt-4 rounded-2xl border border-emerald-300/25 bg-emerald-300/[0.06] p-4">
            <p className="text-[13.5px] text-emerald-100">Секрет для проверки подписи — скопируйте сейчас:</p>
            <div className="mt-2"><CopyField value={freshSecret} /></div>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <input value={webhookUrl} onChange={(event) => setWebhookUrl(event.target.value)} placeholder="https://vashlabel.ru/icm-webhook" className={`${inputClass} max-w-[420px]`} />
          <button
            type="button"
            disabled={busy !== null || !webhookUrl.trim()}
            onClick={() =>
              void run("webhook", "/api/partner/platform/webhook", "PUT", { url: webhookUrl }, (data) => {
                setFreshSecret(typeof data.secret === "string" ? data.secret : null);
                return "Адрес сохранён, создан новый секрет.";
              })
            }
            className={primaryButton}
          >
            Сохранить
          </button>
          {webhook ? (
            <>
              <button type="button" disabled={busy !== null} onClick={() => void run("test", "/api/partner/platform/webhook", "POST", {}, (data) => `Тест отправлен, ваш сайт ответил ${String(data.status)}.`)} className={ghostButton}>
                Отправить тест
              </button>
              <button type="button" disabled={busy !== null} onClick={() => window.confirm("Отключить вебхук?") && void run("off", "/api/partner/platform/webhook", "DELETE", undefined, () => "Вебхук отключён.")} className={ghostButton}>
                Отключить
              </button>
            </>
          ) : null}
        </div>
        {webhook ? <WebhookLog refreshKey={busy} /> : null}
      </section>
      <section className={cardClass}>
        <h2 className="text-[18px] font-semibold text-white">Виджет для сайта (Tilda и другие)</h2>
        <p className="mt-2 text-[13px] text-white/60">
          Вставьте код в блок «HTML-код» (в Tilda — T123). Покажет вышедшие релизы со смарт-ссылками и кнопки «Войти» и «Стать артистом». Ключ не нужен.
        </p>
        <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-2xl bg-black/30 p-4 text-[12.5px] text-white/85">{widgetCode}</pre>
        <div className="mt-2 max-w-[200px]"><CopyField value={widgetCode} /></div>
      </section>
    </div>
  );
}
