"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ClipboardList, Medal, Search, ShieldCheck } from "lucide-react";

import type { readAdminCatalog, readOwnerEvaluation } from "@/lib/legacy/admin";
import { CATEGORY_LABELS } from "@/lib/legacy/catalog";
import { CAREER_LEVELS } from "@/lib/legacy/levels";
import type { MODULE_STATUS } from "@/lib/legacy/modules";
import { RARITY_STYLES } from "@/lib/legacy/rarity";
import type { readLedger } from "@/lib/legacy/store";
import { RARITIES, type OwnerType } from "@/lib/legacy/types";
import type { LegacyView } from "@/lib/legacy/view";

import { LegacyEmblem } from "./emblem";

type Catalog = Awaited<ReturnType<typeof readAdminCatalog>>;
type Definition = Catalog["achievements"][number];
type Reward = Catalog["rewards"][number];
type JsonDates<T> = T extends Date ? string : T extends object ? { [K in keyof T]: JsonDates<T[K]> } : T;
type Audit = {
  id: string;
  admin_id: string;
  admin_name: string | null;
  owner_type: OwnerType | null;
  owner_id: string | null;
  achievement_id: string | null;
  action: string;
  reason: string;
  before: unknown;
  after: unknown;
  created_at: string;
};
type Owner = { ownerType: OwnerType; ownerId: string; name: string | null; detail: string; xp: number; level: number };
type OwnerDetail = {
  view: LegacyView;
  evaluation: JsonDates<Awaited<ReturnType<typeof readOwnerEvaluation>>>;
  ledger: JsonDates<Awaited<ReturnType<typeof readLedger>>>;
  audit: Audit[];
  computedAt: string | null;
};
type Dashboard = Catalog & { enabled: boolean; modules: typeof MODULE_STATUS; audit: Audit[] };
type RecheckResult = { added: Array<unknown>; noLongerMet: string[]; unavailable: string[] };
type Tab = "catalog" | "people" | "rewards" | "audit";
type OwnerAction = "grant" | "revoke" | "adjust" | "grant_reward";

const API = "/api/admin/legacy";
const surface = "min-w-0 rounded-2xl border border-white/10 bg-[#15171f] p-4 sm:p-5";
const field = "w-full min-w-0 rounded-xl border border-white/15 bg-[#11131b] px-3 py-2 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400";
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-sm font-medium hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45";
const primary = `${button} border-violet-300/30 bg-violet-400/15 text-violet-100`;
const owners: Record<OwnerType, string> = { ARTIST: "Артист", PARTNER: "Партнёр" };
const tabs = [
  { id: "catalog", name: "Каталог", icon: Medal },
  { id: "people", name: "Профили", icon: Search },
  { id: "rewards", name: "Уровни и награды", icon: ShieldCheck },
  { id: "audit", name: "Журнал", icon: ClipboardList }
] as const;
const actionNames: Record<string, string> = {
  grant: "Выдано достижение", revoke: "Отозвано достижение", adjust: "Корректировка XP", adjust_xp: "Корректировка XP",
  edit_definition: "Обновление каталога", recheck: "Проверка условий", reward_setting: "Настройка привилегии",
  grant_reward: "Выдача привилегии", unlock: "Получение достижения", regrant: "Повторная выдача"
};

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? "Не удалось выполнить запрос. Попробуйте ещё раз.");
  return result as T;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function reason(data: FormData) {
  const value = String(data.get("reason") ?? "").trim();
  if (value.length < 5) throw new Error("Укажите причину длиной от 5 символов.");
  return value;
}

function ReasonField() {
  return <label className="grid gap-1 text-sm">Причина изменения<input name="reason" minLength={5} maxLength={1000} required className={field} /></label>;
}

function AdminForm({ submit, children, className }: { submit: (data: FormData) => Promise<void>; children: ReactNode; className?: string }) {
  const [error, setError] = useState("");
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      await submit(new FormData(event.currentTarget));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Проверьте введённые данные.");
    }
  }
  return <form className={className} onSubmit={handleSubmit}>
    {children}
    {error ? <p className="mt-2 text-sm text-rose-300" role="alert">{error}</p> : null}
  </form>;
}

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-white/70">{children}</span>;
}

function AuditLog({ events }: { events: Audit[] }) {
  if (!events.length) return <p className="text-sm text-white/65">В журнале пока нет записей.</p>;
  return <ol className="divide-y divide-white/10">
    {events.map((event) => (
      <li key={event.id} className="py-2">
        <details className="rounded-xl px-2 py-2 open:bg-white/[0.03]">
          <summary className="cursor-pointer rounded-lg py-1 text-sm font-medium">
            {actionNames[event.action] ?? event.action}{event.achievement_id ? ` · ${event.achievement_id}` : ""}
            <span className="ml-2 font-normal text-white/60">{formatDate(event.created_at)}</span>
          </summary>
          <p className="mt-2 break-words text-sm text-white/75">{event.reason}</p>
          <p className="mt-1 break-all text-xs text-white/60">{event.admin_name ? `${event.admin_name} (${event.admin_id})` : event.admin_id}{event.owner_id ? ` · ${event.owner_type ? owners[event.owner_type] : "Профиль"} ${event.owner_id}` : ""}</p>
          <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
            {([["Было", event.before], ["Стало", event.after]] as const).map(([label, payload]) => <div key={label} className="min-w-0 rounded-lg bg-black/20 p-2"><p className="mb-1 text-white/65">{label}</p><pre className="whitespace-pre-wrap break-all">{JSON.stringify(payload ?? null, null, 2)}</pre></div>)}
          </div>
        </details>
      </li>
    ))}
  </ol>;
}

function CatalogPanel({ data, busy, onMutation }: { data: Dashboard; busy: boolean; onMutation: (body: object) => Promise<boolean> }) {
  const [ownerFilter, setOwnerFilter] = useState<"ALL" | OwnerType>("ALL");
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("all");
  const [shown, setShown] = useState(30);
  const [editing, setEditing] = useState<string | null>(null);
  const term = filter.trim().toLocaleLowerCase("ru");
  const results = data.achievements.filter((item) => (ownerFilter === "ALL" || item.owner === ownerFilter)
    && (status === "all" || (status === "active" && item.active) || (status === "waiting" && item.awaitingModule) || (status === "disabled" && item.disabledByAdmin))
    && (!term || `${item.id} ${item.title}`.toLocaleLowerCase("ru").includes(term)));

  async function save(form: FormData, item: Definition) {
    const enabled = form.get("enabled");
    const unlockedDescription = String(form.get("unlockedDescription") ?? "").trim();
    const title = String(form.get("title") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    const rarity = form.get("rarity");
    const xp = Number(form.get("xp"));
    const secret = form.get("secret") === "on";
    if (!title || !description) throw new Error("Заполните название и описание.");
    const patch = {
      ...(enabled !== (item.disabledByAdmin ? "no" : "default") ? { enabled: enabled === "default" ? null : enabled === "yes" } : {}),
      ...(title !== item.title ? { title } : {}),
      ...(description !== item.description ? { description } : {}),
      ...(unlockedDescription ? { unlockedDescription } : {}),
      ...(rarity !== item.rarity ? { rarity } : {}),
      ...(xp !== item.xp ? { xp } : {}),
      ...(secret !== item.secret ? { secret } : {})
    };
    if (!Object.keys(patch).length) throw new Error("Измените хотя бы одно поле.");
    const body = { action: "definition", achievementId: item.id, reason: reason(form), patch };
    if (await onMutation(body)) setEditing(null);
  }

  return <section className={surface} aria-labelledby="legacy-catalog-heading">
    <h2 id="legacy-catalog-heading" className="text-lg font-semibold">Достижения</h2>
    <div className="mb-4 mt-4 grid gap-2 sm:grid-cols-[minmax(0,1.3fr)_1fr_1fr]">
      <input aria-label="Поиск по названию или ID" className={field} type="search" placeholder="Название или ID" value={filter} onChange={(event) => { setFilter(event.target.value); setShown(30); }} />
      <select aria-label="Владелец достижения" className={field} value={ownerFilter} onChange={(event) => { setOwnerFilter(event.target.value as typeof ownerFilter); setShown(30); }}>
        <option value="ALL">Артисты и партнёры</option><option value="ARTIST">Артисты</option><option value="PARTNER">Партнёры</option>
      </select>
      <select aria-label="Доступность достижения" className={field} value={status} onChange={(event) => { setStatus(event.target.value); setShown(30); }}>
        <option value="all">Любой статус</option><option value="active">Активные</option><option value="waiting">Без источника</option><option value="disabled">Отключённые</option>
      </select>
    </div>
    <p className="mb-2 text-xs text-white/60">Найдено {results.length} из {data.achievements.length}</p>
    <ul className="divide-y divide-white/10">
      {results.slice(0, shown).map((item) => (
        <li key={item.id} className="py-3">
          <div className="flex flex-wrap items-center gap-3">
            <LegacyEmblem size={42} icon={item.icon} rarity={item.rarity} locked={!item.active} still />
            <div className="min-w-32 flex-1">
              <p className="text-sm font-semibold">{item.title}</p>
              <p className="mt-1 text-xs text-white/60">{item.id} · {owners[item.owner]} · {CATEGORY_LABELS[item.category] ?? item.category}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Badge>{item.xp.toLocaleString("ru-RU")} XP</Badge><Badge>Получили {item.holders}</Badge>
              <Badge>{item.disabledByAdmin ? "Отключено" : item.awaitingModule ? "Ждёт источник" : "Активно"}</Badge>
            </div>
            <button type="button" className={button} aria-expanded={editing === item.id} disabled={busy} onClick={() => setEditing(editing === item.id ? null : item.id)}>{editing === item.id ? "Свернуть" : "Изменить"}</button>
          </div>
          {editing === item.id ? <AdminForm submit={(form) => save(form, item)} className="mt-3 rounded-xl bg-black/20 p-3">
            <fieldset disabled={busy} className="grid gap-3 text-sm sm:grid-cols-2">
              <p className="text-xs leading-relaxed text-white/65 sm:col-span-2">{item.conditionType} · {item.modules.join(", ")} · {item.private ? "Приватная награда" : "Можно выбрать для паспорта"}. Выданный XP сохраняется при редактировании.</p>
              <label className="grid gap-1">Название<input name="title" defaultValue={item.title} required maxLength={120} className={field} /></label>
              <label className="grid gap-1">Редкость<select name="rarity" defaultValue={item.rarity} className={field}>{RARITIES.map((key) => <option key={key} value={key}>{RARITY_STYLES[key].label}</option>)}</select></label>
              <label className="grid gap-1 sm:col-span-2">Описание<textarea name="description" rows={2} defaultValue={item.description} required maxLength={400} className={field} /></label>
              <label className="grid gap-1 sm:col-span-2">Описание после получения<textarea name="unlockedDescription" rows={2} placeholder="Оставьте пустым, чтобы сохранить текущее" maxLength={400} className={field} /></label>
              <label className="grid gap-1">XP за получение<input name="xp" type="number" defaultValue={item.xp} min={0} max={100000} step={1} required className={field} /></label>
              <label className="grid gap-1">Доступность<select name="enabled" defaultValue={item.disabledByAdmin ? "no" : "default"} className={field}><option value="default">По каталогу и источникам</option><option value="yes">Включить при доступном источнике</option><option value="no">Отключить</option></select></label>
              <label className="flex items-center gap-2 sm:col-span-2"><input name="secret" type="checkbox" defaultChecked={item.secret} />Секретное достижение</label>
              <ReasonField /><button className={primary} type="submit">Сохранить достижение</button>
            </fieldset>
          </AdminForm> : null}
        </li>
      ))}
    </ul>
    {results.length > shown ? <button className={button} type="button" onClick={() => setShown(shown + 30)}>Показать ещё</button> : null}
    <details className="mt-5 border-t border-white/10 pt-4">
      <summary className="cursor-pointer text-sm font-medium">Источники данных</summary>
      <dl className="mt-3 space-y-3 text-sm">{Object.entries(data.modules).map(([key, module]) => <div key={key}><dt className="text-white">{key} · {module.live ? "подключён" : "ожидается"}</dt><dd className="text-white/65">{module.note}</dd></div>)}</dl>
    </details>
  </section>;
}

function RewardsPanel({ rewards, busy, onMutation }: { rewards: Reward[]; busy: boolean; onMutation: (body: object) => Promise<boolean> }) {
  const [editing, setEditing] = useState<string | null>(null);
  return <div className="grid items-start gap-4 xl:grid-cols-[1fr_1.2fr]">
    <section className={surface} aria-labelledby="legacy-levels-heading">
      <h2 className="text-lg font-semibold" id="legacy-levels-heading">Карьерные уровни</h2>
      <ol className="mt-3 divide-y divide-white/10">
        {CAREER_LEVELS.map((row) => <li key={row.level} className="grid grid-cols-[2rem_1fr_auto] items-start gap-2 py-2 text-sm">
          <span className="text-white/60">{row.level}</span><div><p>{row.artistTitle}</p><p className="mt-0.5 text-xs text-white/60">{row.partnerTitle}</p></div><p>{row.xp.toLocaleString("ru-RU")} XP</p>
        </li>)}
      </ol>
    </section>
    <section className={surface} aria-labelledby="legacy-rewards-heading">
      <h2 className="text-lg font-semibold" id="legacy-rewards-heading">Награды за уровень</h2>
      <p className="mt-1 text-sm text-white/65">Выдача материальной привилегии фиксируется вручную через профиль. Саму привилегию оформите в соответствующем разделе сервиса.</p>
      <ul className="mt-3 divide-y divide-white/10">
        {rewards.map((reward) => <li key={reward.key} className="py-3">
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-36 flex-1">
              <p className="text-sm font-semibold">{reward.title}</p>
              <p className="mt-1 text-xs text-white/65">Уровень {reward.level} · {reward.owner === "BOTH" ? "Артисты и партнёры" : owners[reward.owner]} · {reward.kind === "material" ? "Материальная" : "Косметическая"}</p>
            </div>
            <Badge>{reward.enabled ? "Доступна" : "Выключена"}</Badge>
            {reward.kind === "material" ? <button type="button" className={button} disabled={busy} aria-expanded={editing === reward.key} onClick={() => setEditing(editing === reward.key ? null : reward.key)}>Настроить</button> : null}
          </div>
          {reward.terms ? <p className="mt-1 text-xs text-white/65">{reward.terms}</p> : null}
          {reward.limit ? <p className="mt-1 text-xs text-white/65">Лимит выдач: {reward.limit}</p> : null}
          {editing === reward.key ? <AdminForm className="mt-3 rounded-xl bg-black/20 p-3" submit={async (form) => {
            const limit = form.get("limit");
            if (await onMutation({ action: "reward_setting", rewardKey: reward.key, enabled: form.get("enabled") === "on", terms: form.get("terms"), ...(limit ? { limit: Number(limit) } : {}), reason: reason(form) })) setEditing(null);
          }}>
            <fieldset disabled={busy} className="grid gap-3 text-sm">
              <label className="flex items-center gap-2"><input name="enabled" type="checkbox" defaultChecked={reward.enabled} />Разрешить выдачу</label>
              <label className="grid gap-1">Условия<textarea name="terms" maxLength={2000} defaultValue={reward.terms ?? ""} className={field} /></label>
              <label className="grid gap-1">Лимит выдач<input name="limit" type="number" step={1} min={1} max={2147483647} defaultValue={reward.limit ?? ""} className={field} /></label>
              <ReasonField /><button className={primary} type="submit">Сохранить привилегию</button>
            </fieldset>
          </AdminForm> : null}
        </li>)}
      </ul>
    </section>
  </div>;
}

function OwnerPanel({ data, busy, onMutation, owner, detail, onOwner, onSearch }: {
  data: Dashboard; busy: boolean; owner: Owner | null; detail: OwnerDetail | null;
  onMutation: (body: object) => Promise<boolean>; onOwner: (owner: Owner) => Promise<void>; onSearch: (q: string) => Promise<Owner[]>;
}) {
  const [results, setResults] = useState<Owner[] | null>(null);
  const [action, setAction] = useState<OwnerAction>("grant");
  const [evaluationFilter, setEvaluationFilter] = useState("all");
  const [shown, setShown] = useState(20);

  const unlocked = new Set(detail?.evaluation.filter(({ unlock }) => unlock && !unlock.revokedAt).map(({ id }) => id));
  const options = data.achievements.filter((item) => item.owner === owner?.ownerType && (action === "revoke" ? unlocked.has(item.id) : item.active && !unlocked.has(item.id)));
  const rewardOptions = data.rewards.filter((item) => item.kind === "material" && item.enabled && (item.owner === "BOTH" || item.owner === owner?.ownerType) && item.level <= (detail?.view.level.level ?? 0));
  const choiceUnavailable = (action === "grant" || action === "revoke") ? !options.length : action === "grant_reward" && !rewardOptions.length;
  const filtered = detail?.evaluation.filter(({ unlock, state }) => evaluationFilter === "all" || (evaluationFilter === "unlocked" ? unlock && !unlock.revokedAt : state && !state.unknown && !state.met));
  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(16rem,1fr)_2fr]">
    <section className={surface} aria-labelledby="legacy-search-heading">
      <h2 className="text-lg font-semibold" id="legacy-search-heading">Поиск профилей</h2>
      <AdminForm className="mt-3" submit={async (form) => { setResults(await onSearch(String(form.get("query") ?? "").trim())); }}>
        <fieldset disabled={busy} className="flex gap-2">
          <input aria-label="Имя, email, адрес витрины или ID" className={field} type="search" name="query" minLength={2} maxLength={120} required placeholder="Имя, email или ID" />
          <button type="submit" className={primary}><Search size={16} aria-hidden />Найти</button>
        </fieldset>
      </AdminForm>
      {results?.length === 0 ? <p className="mt-3 text-sm text-white/65">Профили не найдены.</p> : null}
      {results?.length ? <ul className="mt-3 space-y-1">
        {results.map((result) => <li key={`${result.ownerType}:${result.ownerId}`}>
          <button type="button" disabled={busy} onClick={() => { setAction("grant"); setEvaluationFilter("all"); setShown(20); void onOwner(result); }} aria-pressed={owner?.ownerId === result.ownerId && owner.ownerType === result.ownerType} className="w-full rounded-xl px-2 py-2 text-left text-sm hover:bg-white/10 aria-pressed:bg-violet-400/15">
            <span className="block break-words font-medium">{result.name || result.detail}</span>
            <span className="block break-words text-xs text-white/65">{owners[result.ownerType]} · {result.detail}</span>
          </button>
        </li>)}
      </ul> : null}
    </section>
    {owner && detail ? <div className="min-w-0 space-y-4">
      <section className={surface} aria-labelledby="legacy-owner-heading">
        <p className="text-xs text-white/65">{owners[owner.ownerType]}</p>
        <h2 id="legacy-owner-heading" className="mt-1 break-words text-xl font-semibold">{owner.name || owner.detail}</h2>
        <div className="mt-3 flex flex-wrap gap-2"><Badge>Уровень {detail.view.level.level}</Badge><Badge>{detail.view.level.xp.toLocaleString("ru-RU")} XP</Badge><Badge>Достижения {detail.view.unlockedCount} / {detail.view.totalCount}</Badge></div>
        <p className="mt-3 text-xs text-white/65">{detail.computedAt ? `Расчёт от ${formatDate(detail.computedAt)}` : "Условия ещё не проверялись."}</p>
        <button type="button" disabled={busy} className={`${button} mt-3`} onClick={() => void onMutation({ action: "recheck", ownerType: owner.ownerType, ownerId: owner.ownerId })}>Повторно проверить условия</button>
        <details className="mt-4 border-t border-white/10 pt-3">
          <summary className="cursor-pointer text-sm font-medium">Изменить начисления</summary>
          <AdminForm key={`${owner.ownerType}:${owner.ownerId}:${action}`} className="mt-3" submit={async (form) => {
            const body = { action, ownerType: owner.ownerType, ownerId: owner.ownerId, reason: reason(form) };
            if (action === "adjust") {
              const delta = Number(form.get("delta"));
              if (!Number.isInteger(delta) || !delta || Math.abs(delta) > 100000 || detail.view.level.xp + delta < 0) throw new Error("Укажите допустимое изменение XP. Итоговый XP должен быть неотрицательным.");
              await onMutation({ ...body, delta });
            } else if (action === "grant_reward") {
              const rewardKey = form.get("rewardKey");
              if (!rewardOptions.some((reward) => reward.key === rewardKey)) throw new Error("Выберите доступную привилегию.");
              await onMutation({ ...body, rewardKey });
            } else {
              const achievementId = form.get("achievementId");
              if (!options.some((item) => item.id === achievementId)) throw new Error("Выберите доступное достижение.");
              await onMutation({ ...body, achievementId });
            }
          }}>
            <fieldset disabled={busy} className="grid gap-2 text-sm">
              <label className="grid gap-1">Действие<select className={field} value={action} onChange={(event) => setAction(event.target.value as OwnerAction)}>
                <option value="grant">Выдать достижение</option><option value="revoke">Отозвать достижение</option><option value="adjust">Скорректировать XP</option><option value="grant_reward">Зафиксировать выдачу привилегии</option>
              </select></label>
              {action === "adjust" ? <label className="grid gap-1">Изменение XP<input name="delta" type="number" step={1} min={-100000} max={100000} required className={field} /></label> : null}
              {action === "grant_reward" && rewardOptions.length ? <label className="grid gap-1">Привилегия<select name="rewardKey" className={field} required defaultValue=""><option value="" disabled>Выберите привилегию</option>{rewardOptions.map((reward) => <option key={reward.key} value={reward.key}>{reward.title}</option>)}</select></label> : null}
              {(action === "grant" || action === "revoke") && options.length ? <label className="grid gap-1">Достижение<select name="achievementId" className={field} required defaultValue=""><option value="" disabled>Выберите достижение</option>{options.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.title}</option>)}</select></label> : null}
              {choiceUnavailable ? <p className="text-white/65">Для этого действия нет доступных наград.</p> : <><ReasonField /><button type="submit" className={primary}>Подтвердить изменение</button></>}
            </fieldset>
          </AdminForm>
        </details>
      </section>
      <section className={surface} aria-labelledby="legacy-eval-heading">
        <h2 id="legacy-eval-heading" className="text-lg font-semibold">Проверка достижений</h2>
        <select className={`${field} mt-2`} aria-label="Фильтр прогресса" value={evaluationFilter} onChange={(event) => { setEvaluationFilter(event.target.value); setShown(20); }}><option value="all">Все условия</option><option value="unlocked">Полученные</option><option value="progress">Ещё не выполнены</option></select>
        <ul className="mt-2 divide-y divide-white/10">
          {filtered?.slice(0, shown).map(({ id, title, unlock, state }) => <li key={id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            <span>{id} · {data.achievements.find((item) => item.id === id)?.title ?? title}</span>
            <span className="text-white/65">{unlock ? unlock.revokedAt ? "Отозвано" : `Получено · ${unlock.xp} XP` : state && !state.unknown ? state.met ? "Условие выполнено" : state.current !== null && state.target !== null ? `${state.current.toLocaleString("ru-RU")} / ${state.target.toLocaleString("ru-RU")}` : "В процессе" : "Нет подтверждённых данных"}</span>
          </li>)}
        </ul>
        {!filtered?.length ? <p className="mt-3 text-sm text-white/65">Нет достижений с таким статусом.</p> : null}
        {(filtered?.length ?? 0) > shown ? <button type="button" className={button} onClick={() => setShown(shown + 20)}>Показать ещё</button> : null}
      </section>
      <section className={surface} aria-labelledby="legacy-ledger-heading">
        <h2 id="legacy-ledger-heading" className="text-lg font-semibold">История XP</h2>
        <ul className="divide-y divide-white/10">
          {detail.ledger.map((entry) => <li key={entry.id} className="py-2 text-sm">
            <span className={entry.delta > 0 ? "text-emerald-300" : "text-rose-300"}>{entry.delta > 0 ? "+" : ""}{entry.delta.toLocaleString("ru-RU")} XP</span> · {actionNames[entry.reason] ?? entry.reason}{entry.achievement_id ? ` · ${entry.achievement_id}` : ""}
            <p className="text-xs text-white/65">{formatDate(entry.created_at)}{entry.note ? ` · ${entry.note}` : ""}</p>
          </li>)}
        </ul>
        {!detail.ledger.length ? <p className="mt-2 text-sm text-white/65">Начислений пока нет.</p> : null}
        <details className="mt-4 border-t border-white/10 pt-3"><summary className="cursor-pointer py-1 text-sm">Действия администраторов</summary><AuditLog events={detail.audit} /></details>
      </section>
    </div> : null}
  </div>;
}

export function LegacyManagement() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [tab, setTab] = useState<Tab>("catalog");
  const [owner, setOwner] = useState<Owner | null>(null);
  const [detail, setDetail] = useState<OwnerDetail | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    json<Dashboard>(API, { signal: controller.signal }).then(setData).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  function getDetail(target: Owner) {
    return json<OwnerDetail>(`${API}/owner?${new URLSearchParams({ type: target.ownerType, id: target.ownerId })}`);
  }

  async function selectOwner(target: Owner) {
    setBusy(true);
    setError("");
    setNotice("");
    setOwner(target);
    setDetail(null);
    try {
      setDetail(await getDetail(target));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось открыть профиль.");
    } finally { setBusy(false); }
  }

  async function search(q: string) {
    if (q.length < 2) throw new Error("Введите хотя бы два символа.");
    setBusy(true);
    try {
      return (await json<{ results: Owner[] }>(`${API}/search?${new URLSearchParams({ q })}`)).results;
    } finally { setBusy(false); }
  }

  async function mutate(body: object) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await json<{ result?: RecheckResult }>(`${API}/actions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const report = "action" in body && body.action === "recheck" ? result.result : undefined;
      setNotice(report
        ? `Проверка завершена. Добавлено: ${report.added.length}. ${report.noLongerMet.length ? `Текущие условия не подтверждаются для ${report.noLongerMet.join(", ")}. Проверьте начисления вручную. ` : ""}${report.unavailable.length ? `Недоступные источники: ${report.unavailable.join(", ")}.` : ""}`
        : "Изменение сохранено в журнале.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось выполнить изменение.");
      setBusy(false);
      return false;
    }

    try {
      const [nextData, nextDetail] = await Promise.all([json<Dashboard>(API), owner ? getDetail(owner) : Promise.resolve(null)]);
      setData(nextData);
      setDetail(nextDetail);
    } catch {
      setError("Изменение записано. Для просмотра обновлённых данных перезагрузите страницу.");
    } finally { setBusy(false); }
    return true;
  }

  const active = data?.achievements.filter((item) => item.active).length;
  return <main className="space-y-4 pb-8" aria-busy={busy}>
    <header className="rounded-3xl border border-white/10 bg-[radial-gradient(ellipse_at_0%_0%,#28233c_0%,#15171f_78%)] p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-3xl font-semibold tracking-tight text-white">Legacy Management</h1><p className="mt-2 max-w-xl text-sm text-white/70">Карьерные достижения, уровни и журнал начислений ICECREAMMUSIC.</p></div>
        {data ? <Badge>{data.enabled ? "Legacy включён" : "Legacy скрыт от пользователей"}</Badge> : null}
      </div>
      {data ? <div className="mt-4 flex flex-wrap gap-2"><Badge>{data.achievements.length} достижений</Badge><Badge>{active} активных правил</Badge></div> : null}
    </header>
    <div aria-live="polite">
      {busy && !data ? <p className="text-sm text-white/70">Загружаем Legacy…</p> : null}
      {notice ? <p role="status" className="rounded-xl border border-emerald-300/25 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100">{notice}</p> : null}
    </div>
    {error ? <p role="alert" className="rounded-xl border border-rose-300/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">{error}</p> : null}
    {data ? <>
      <nav aria-label="Разделы Legacy Management" className="flex flex-wrap gap-2">
        {tabs.map(({ id, name, icon: Icon }) => <button key={id} type="button" aria-pressed={id === tab} className={`${button} aria-pressed:border-violet-300/45 aria-pressed:bg-violet-400/15`} onClick={() => setTab(id)}><Icon aria-hidden size={16} />{name}</button>)}
      </nav>
      {tab === "catalog" ? <CatalogPanel data={data} busy={busy} onMutation={mutate} /> : null}
      {tab === "people" ? <OwnerPanel data={data} busy={busy} owner={owner} detail={detail} onOwner={selectOwner} onSearch={search} onMutation={mutate} /> : null}
      {tab === "rewards" ? <RewardsPanel rewards={data.rewards} busy={busy} onMutation={mutate} /> : null}
      {tab === "audit" ? <section className={surface}><h2 className="text-lg font-semibold">Журнал административных действий</h2><AuditLog events={data.audit} /></section> : null}
    </> : null}
  </main>;
}
