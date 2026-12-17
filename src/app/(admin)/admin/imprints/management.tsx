"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { imprintStatuses } from "@/lib/imprint-policy";
import type { listImprints, imprintHistory } from "@/lib/imprint";

type Row = Awaited<ReturnType<typeof listImprints>>[number];
const actions = {
  approve: "Одобрить", changes: "На доработку", reject: "Отклонить", suspend: "Приостановить",
  grant: "Выдать право", revoke: "Отозвать право", threshold: "Изменить порог",
  submit: "Заявка", reset: "Сброс", unlock: "Достижение"
};
const panel = "min-w-0 space-y-3 rounded-2xl border border-white/10 p-4 text-sm break-words";

function History({ userId }: { userId?: string }) {
  const [history, setHistory] = useState<Awaited<ReturnType<typeof imprintHistory>>>();
  const [error, setError] = useState(false);
  async function load() {
    try {
      const response = await fetch("/api/admin/imprints" + (userId ? "?userId=" + userId : ""), { cache: "no-store" });
      if (!response.ok) throw new Error();
      setHistory(await response.json());
      setError(false);
    } catch { setError(true); }
  }
  return <details onToggle={event => { if (event.currentTarget.open) void load(); }}>
    <summary className="cursor-pointer">История</summary>
    {error && <p role="alert">Ошибка загрузки</p>}
    {history?.length === 0 && <p>Пока нет записей</p>}
    <ol className="max-h-72 overflow-auto">
      {history?.map((event, index) => <li className="border-t border-white/10 py-2" key={index}>
        {new Date(event.created_at).toLocaleString("ru-RU")} · {actions[event.action as keyof typeof actions]} · {event.name} · {event.reason}
        <div className="opacity-60">{event.actor_id || "LEGACY"}</div>
      </li>)}
    </ol>
  </details>;
}

function Controls({ row, threshold }: { row?: Row; threshold?: number }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function perform(action: keyof typeof actions, form: HTMLFormElement) {
    if (!form.reportValidity()) return;
    setBusy(true);
    setMessage("");
    const fields = new FormData(form);
    const command = threshold
      ? { action, threshold: Number(fields.get("threshold")) }
      : { action, userId: row?.userId ?? fields.get("userId"), revision: row?.revision, reason: fields.get("reason") };
    try {
      const response = await fetch("/api/admin/imprints", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command)
      });
      if (!response.ok) return setMessage((await response.json()).error);
      setMessage("Сохранено");
      if (!threshold) form.reset();
      router.refresh();
    } catch { setMessage("Ошибка сохранения"); }
    finally { setBusy(false); }
  }
  const buttons: (keyof typeof actions)[] = threshold ? ["threshold"] : !row ? ["grant","revoke"] :
    !row.active ? ["grant"] : row.status === "APPROVED" ? ["suspend","revoke"] :
    ["PENDING","SUSPENDED"].includes(row.status) ? ["approve","changes","reject","revoke"] : ["revoke"];
  return <form className="space-y-3" onSubmit={event => event.preventDefault()}>
    {threshold ? <Input aria-label="Порог прослушиваний" name="threshold" type="number" defaultValue={threshold} min={1} max={9999999999} required /> :
      <>
        {!row && <Input name="userId" aria-label="ID пользователя" placeholder="UUID пользователя" required />}
        <Input name="reason" aria-label="Причина решения" placeholder="Причина решения" maxLength={500} required />
      </>}
    <div className="flex flex-wrap gap-2">
      {buttons.map(action => <Button key={action} type="button" className="min-h-11" disabled={busy}
        variant={action === "revoke" ? "destructive" : "outline"}
        onClick={event => void perform(action, event.currentTarget.form!)}>{actions[action]}</Button>)}
    </div>
    {message && <p role="status">{message}</p>}
  </form>;
}

export function ImprintAdmin({ rows, threshold }: { rows: Row[]; threshold: number }) {
  return <>
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={panel}>
        <h2 className="font-semibold">Порог подтверждённых прослушиваний</h2>
        <p>Действует для обоих каталогов при следующем пересчёте. Полученные права сохраняются.</p>
        <Controls threshold={threshold} /><History key={threshold} />
      </section>
      <section className={panel}>
        <h2 className="font-semibold">Новое исключение</h2>
        <p>Для пользователей без записи. Существующие права меняйте в списке ниже.</p>
        <Controls />
      </section>
    </div>
    <p>Проверьте права на название, сходство с брендами, запрещённые слова и правила поставщика. Причина решения по названию видна владельцу.</p>
    {!rows.length && <p>Заявок пока нет</p>}
    {rows.map(row => <section key={row.userId + row.revision} className={panel}>
      <h2 className="font-semibold">{row.name || "Без названия"} · {imprintStatuses[row.status]} · {row.active ? "Доступ открыт" : "Доступ отозван"}</h2>
      <p>{row.email} · {row.userId}</p>
      <p>Основание · {row.basis}</p>
      {row.reason && <p>{row.reason}</p>}
      <Controls row={row} /><History userId={row.userId} />
    </section>)}
  </>;
}
