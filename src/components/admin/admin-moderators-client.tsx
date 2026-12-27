"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ModeratorRow } from "@/lib/moderator-access";

const date = (value: string) => new Date(value).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });

export function AdminModeratorsClient({ rows }: { rows: ModeratorRow[] }) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);

  const send = async (key: string, method: "POST" | "DELETE", body: object, done: string) => {
    setBusy(key);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/moderators", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      setMessage(response.ok ? { ok: true, text: done } : { ok: false, text: payload?.error ?? "Не получилось. Попробуйте ещё раз." });
      router.refresh();
      return response.ok;
    } catch {
      setMessage({ ok: false, text: "Нет связи с сервером. Попробуйте ещё раз." });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (await send("invite", "POST", { email: address, name: name.trim() }, `Приглашение отправлено на ${address}.`)) {
      setEmail("");
      setName("");
    }
  };

  const remove = (row: ModeratorRow) => {
    if (!window.confirm(`Закрыть доступ модератора ${row.email}?`)) return;
    void send(row.userId, "DELETE", { userId: row.userId }, `Доступ закрыт: ${row.email}.`);
  };

  return (
    <div className="mt-6 max-w-3xl">
      <form onSubmit={(event) => void invite(event)} className="flex flex-col gap-3 sm:flex-row">
        <Input
          required
          maxLength={120}
          autoComplete="off"
          aria-label="Имя модератора"
          placeholder="Имя"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          type="email"
          required
          autoComplete="off"
          aria-label="Почта модератора"
          placeholder="Почта модератора"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button type="submit" disabled={busy !== null} className="shrink-0">
          {busy === "invite" ? "Отправляем…" : "Пригласить"}
        </Button>
      </form>
      {message ? (
        <p role="status" className={`mt-3 text-[14px] ${message.ok ? "text-emerald-200" : "text-rose-200"}`}>
          {message.text}
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className="mt-6 text-[14px] text-white/55">Модераторов пока нет.</p>
      ) : (
        <ul className="mt-6 divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08]">
          {rows.map((row) => (
            <li key={row.userId} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-medium text-white">{row.name}</p>
                <p className="truncate text-[13px] text-white/65">{row.email}</p>
                <p className="mt-0.5 text-[13px] text-white/50">
                  {row.activatedAt ? `Работает с ${date(row.activatedAt)}` : `Приглашён ${date(row.invitedAt)}, ждём, пока задаст пароль`}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {!row.activatedAt ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => void send(row.userId, "POST", { email: row.email }, `Письмо отправлено ещё раз на ${row.email}.`)}
                  >
                    Отправить ещё раз
                  </Button>
                ) : null}
                <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => remove(row)}>
                  {row.activatedAt ? "Закрыть доступ" : "Отменить приглашение"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
