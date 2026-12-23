"use client";

import { useEffect, useState } from "react";
import { Disc3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { getImprintState } from "@/lib/imprint";
import { DEFAULT_IMPRINT, imprintStatuses } from "@/lib/imprint-policy";

type State = Awaited<ReturnType<typeof getImprintState>>;

export function ImprintSettings() {
  const [state, setState] = useState<State>();
  const [name, setName] = useState("");
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/imprint", { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error();
        setState(await response.json());
      })
      // Without the status the block is hidden: nothing to do here, standard distribution works anyway.
      .catch(() => { if (!controller.signal.aborted) setHidden(true); });
    return () => controller.abort();
  }, []);

  async function save(action: "submit" | "reset") {
    setBusy(true);
    setError("");
    try {
      const revision = state?.revision;
      const response = await fetch("/api/imprint", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "submit" ? { action, revision, name, rights } : { action, revision })
      });
      const result = await response.json();
      if (!response.ok) return setError(result.error);
      setState(result);
      setRights(false);
      setName("");
    } catch {
      setError("Не удалось сохранить. Обновите страницу и проверьте статус.");
    } finally {
      setBusy(false);
    }
  }

  if (hidden) return null;
  return (
    <section id="imprint" className="min-w-0 scroll-mt-28 space-y-4 rounded-3xl border border-current/10 bg-current/[0.025] p-5 text-sm sm:p-7">
      <h2 className="flex items-center gap-2 text-xl font-semibold"><Disc3 className="text-amber-500" />Мой импринт</h2>
      {error && <p role="alert" className="text-rose-400">{error}</p>}
      {!state && !error && <p>Проверяем доступ…</p>}
      {state?.platformLabel ? (
        <>
          <p className="break-words"><strong>{state.approvedName ?? state.platformLabel.brandName}</strong> · ставит лейбл</p>
          <p className="break-words text-current/60">Ваши релизы выходят под импринтом лейбла «{state.platformLabel.brandName}». Заполнять ничего не нужно.</p>
        </>
      ) : state && <>
        <p aria-live="polite" className="break-words">
          <strong>{state.name || DEFAULT_IMPRINT}</strong> · {imprintStatuses[state.status]}
        </p>
        {state.reason && <p className="break-words">{state.reason}</p>}
        {!state.active ? (
          state.revision ? <p>Право на собственный импринт отозвано. Обратитесь в поддержку.</p> :
          <p>Собственный импринт пока недоступен. Мы сообщим, когда его можно будет подключить.</p>
        ) : state.status !== "SUSPENDED" && <>
          {state.status === "APPROVED" && !state.approvedName && <p>Название зарезервировано. Обратитесь в поддержку.</p>}
          {state.status !== "PENDING" && <>
            <label className="block space-y-2">
              <span>{state.name ? "Запросить изменение названия" : "Название лейбла"}</span>
              <Input value={name} disabled={busy} onChange={event => setName(event.target.value)} maxLength={80} placeholder="Northline Records" />
            </label>
            <p className="break-words">Label / Imprint: {name.trim() || state.approvedName || DEFAULT_IMPRINT}</p>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={rights} disabled={busy} onChange={event => setRights(event.target.checked)} />
              Подтверждаю право использовать это название
            </label>
            <p className="opacity-75">Одобрение не регистрирует лейбл. Отображение зависит от правил площадок.
              {state.approvedName && " После подачи новой заявки прежнее имя станет недоступно для новых релизов."}</p>
            <Button type="button" className="min-h-11" disabled={busy || !rights || name.trim().length < 2} onClick={() => save("submit")}>Отправить на проверку</Button>
          </>}
          {state.name && <div><Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal" disabled={busy} onClick={() => save("reset")}>Сбросить имя и вернуться к ICECREAMMUSIC</Button></div>}
        </>}
      </>}
    </section>
  );
}
