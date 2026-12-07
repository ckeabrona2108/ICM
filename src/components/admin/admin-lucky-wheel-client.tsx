"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { LuckyWheelAdminStats, LuckyWheelSettings } from "@/lib/lucky-wheel";
import { LUCKY_WHEEL_LIMITED, luckyWheelSector } from "@/lib/lucky-wheel-shared";

const TILE = "rounded-2xl border border-white/[0.09] bg-[#13151d] p-5";
const INPUT = "h-10 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-[14px] text-white";

export function AdminLuckyWheelClient({ stats }: { stats: LuckyWheelAdminStats }) {
  const router = useRouter();
  const [form, setForm] = React.useState<LuckyWheelSettings>(stats.settings);
  const [state, setState] = React.useState<{ saving: boolean; message: string | null }>({ saving: false, message: null });
  const [marking, setMarking] = React.useState<string | null>(null);
  const [fixMessage, setFixMessage] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<"all" | "code" | "month" | "manual" | "tokens">("all");

  const fix = async (key: string, body: Record<string, unknown>, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    setMarking(key);
    setFixMessage(null);
    const response = await fetch("/api/admin/lucky-wheel", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).catch(() => null);
    const data = (await response?.json().catch(() => ({}))) as { error?: string; code?: string } | undefined;
    setFixMessage(response?.ok ? (data?.code ? `Новый код: ${data.code}` : "Готово") : data?.error || "Не получилось");
    setMarking(null);
    router.refresh();
  };

  const needle = query.trim().toLowerCase();
  const wins = stats.wins.filter(
    (win) =>
      (filter === "all" || win.kind === filter) &&
      (!needle || `${win.email ?? ""} ${win.name ?? ""} ${win.code ?? ""}`.toLowerCase().includes(needle))
  );

  const save = async () => {
    setState({ saving: true, message: null });
    const response = await fetch("/api/admin/lucky-wheel", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form)
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    setState({ saving: false, message: response.ok ? "Сохранено" : data.error || "Ошибка" });
    if (response.ok) router.refresh();
  };

  const field = (key: keyof LuckyWheelSettings, label: string, type: "date" | "number") => (
    <label className="block text-[12px] text-white/50">
      {label}
      <input
        type={type}
        className={INPUT}
        value={String(form[key])}
        onChange={(event) =>
          setForm((current) => ({ ...current, [key]: type === "number" ? Number(event.target.value) : event.target.value }))
        }
      />
    </label>
  );

  const budgetLeft = Math.max(0, form.tokenBudget - stats.tokensGiven);

  return (
    <div className="mt-6 space-y-5">
      <section className={TILE}>
        <label className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <input type="checkbox" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} />
          Акция включена
        </label>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {field("startsOn", "Начало", "date")}
          {field("endsOn", "Конец", "date")}
          {field("prizesExpireOn", "Подарки действуют до", "date")}
          {field("tokenBudget", "Бюджет AI-токенов на акцию", "number")}
          {LUCKY_WHEEL_LIMITED.map((sector) => (
            <label key={sector.prize} className="block text-[12px] text-white/50">
              {sector.label}: всего на акцию (выпало {stats.given[sector.prize] ?? 0})
              <input
                type="number"
                min={0}
                className={INPUT}
                value={form.prizeLimits[sector.prize] ?? 0}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    prizeLimits: { ...current.prizeLimits, [sector.prize]: Number(event.target.value) }
                  }))
                }
              />
            </label>
          ))}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <button type="button" onClick={save} disabled={state.saving} className="h-10 rounded-lg bg-white px-4 text-[14px] font-semibold text-[#14121f] disabled:opacity-60">
            {state.saving ? "Сохраняю…" : "Сохранить"}
          </button>
          {state.message ? <span className="text-[13px] text-white/60">{state.message}</span> : null}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-4">
        <Stat label="Участников" value={stats.participants} />
        <Stat label="Спинов" value={stats.spins} />
        <Stat label="Токенов выдано" value={`${stats.tokensGiven} (ост. ${budgetLeft})`} />
        <Stat label="Кодов на релиз использовано" value={`${stats.codesUsed} из ${stats.codesTotal}`} />
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <div className={TILE}>
          <h2 className="text-[15px] font-semibold text-white">Что выпадало</h2>
          <ul className="mt-2 space-y-1 text-[13px] text-white/70">
            {stats.byPrize.map((row) => (
              <li key={row.prize}>
                {luckyWheelSector(row.prize)?.label ?? row.prize}: {row.count}
              </li>
            ))}
          </ul>
        </div>
        <div className={TILE}>
          <h2 className="text-[15px] font-semibold text-white">Лестница: забрали</h2>
          <ul className="mt-2 space-y-1 text-[13px] text-white/70">
            {stats.ladder.length === 0 ? <li>Пока никто</li> : null}
            {stats.ladder.map((row) => (
              <li key={row.step}>
                {row.step} дней: {row.count}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={TILE}>
        <h2 className="text-[15px] font-semibold text-white">Кому что выпало</h2>
        <p className="mt-1 text-[13px] text-white/50">
          Все выигрыши, новые сверху. Если у артиста проблема: месяц подписки можно включить за него, код на релиз — перевыпустить
          (старый перестанет работать), мультик — отметить выданным.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Почта, имя или код"
            className="h-9 w-full max-w-[280px] rounded-lg border border-white/10 bg-black/30 px-3 text-[13px] text-white"
          />
          {(
            [
              ["all", "Все"],
              ["code", "Релизы"],
              ["month", "Подписки"],
              ["manual", "Мультики"],
              ["tokens", "Токены"]
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={`h-9 rounded-lg px-3 text-[13px] ${filter === value ? "bg-white font-semibold text-[#14121f]" : "bg-white/[0.06] text-white/70"}`}
            >
              {label}
            </button>
          ))}
          {fixMessage ? <span className="text-[13px] text-emerald-200">{fixMessage}</span> : null}
        </div>
        {wins.length === 0 ? (
          <p className="mt-3 text-[13px] text-white/50">Ничего не найдено.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[13px] text-white/75">
              <thead className="text-white/40">
                <tr>
                  <th className="py-1 font-normal">День</th>
                  <th className="py-1 font-normal">Артист</th>
                  <th className="py-1 font-normal">Приз</th>
                  <th className="py-1 font-normal">Статус</th>
                  <th className="py-1 font-normal" />
                </tr>
              </thead>
              <tbody>
                {wins.map((win) => {
                  const key = `${win.userId}:${win.giftId}`;
                  return (
                    <tr key={key} className="border-t border-white/[0.06] align-top">
                      <td className="py-2 pr-3 whitespace-nowrap">{win.day}</td>
                      <td className="py-2 pr-3">
                        <div className="text-white">{win.name || "—"}</div>
                        <div className="text-white/45">{win.email}</div>
                      </td>
                      <td className="py-2 pr-3">{win.label}</td>
                      <td className="py-2 pr-3">
                        {win.kind === "code" ? (
                          <span>
                            <span className="font-mono">{win.code ?? "нет кода"}</span>{" "}
                            {win.codeUsed ? (
                              <span className="text-emerald-300">использован</span>
                            ) : win.codeActive ? (
                              <span className="text-white/45">не использован</span>
                            ) : (
                              <span className="text-rose-300">отключён</span>
                            )}
                          </span>
                        ) : win.kind === "month" ? (
                          win.doneAt ? (
                            <span className="text-emerald-300">включён {win.doneAt.slice(0, 10)}</span>
                          ) : (
                            <span className="text-white/45">ещё не включён</span>
                          )
                        ) : win.kind === "manual" ? (
                          win.doneAt ? <span className="text-emerald-300">выдано</span> : <span className="text-amber-200">ждёт</span>
                        ) : (
                          <span className="text-emerald-300">начислено {win.tokens}</span>
                        )}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        {win.kind === "month" && !win.doneAt ? (
                          <FixButton
                            busy={marking === key}
                            onClick={() =>
                              fix(key, { action: "activate", userId: win.userId, giftId: win.giftId }, `Включить «${win.label}» для ${win.email}?`)
                            }
                          >
                            Включить за артиста
                          </FixButton>
                        ) : null}
                        {win.kind === "code" && !win.codeUsed ? (
                          <FixButton
                            busy={marking === key}
                            onClick={() =>
                              fix(key, { action: "reissue", userId: win.userId, giftId: win.giftId }, `Выдать ${win.email} новый код? Старый перестанет работать.`)
                            }
                          >
                            Новый код
                          </FixButton>
                        ) : null}
                        {win.kind === "manual" ? (
                          <FixButton
                            busy={marking === key}
                            onClick={() =>
                              fix(key, { action: "done", giftId: win.giftId, done: !win.doneAt }, win.doneAt ? "Снять отметку «выдано»?" : "Отметить мультик выданным?")
                            }
                          >
                            {win.doneAt ? "Снять отметку" : "Выдано"}
                          </FixButton>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function FixButton({ busy, onClick, children }: { busy: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="rounded-md bg-white px-2.5 py-1 text-[12px] font-semibold text-[#14121f] disabled:opacity-50"
    >
      {busy ? "…" : children}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className={TILE}>
      <p className="text-[12px] text-white/45">{label}</p>
      <p className="mt-1 text-[20px] font-semibold text-white">{value}</p>
    </div>
  );
}
