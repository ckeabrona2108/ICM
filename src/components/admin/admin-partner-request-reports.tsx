"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function AdminPartnerRequestReportDecision({ id }: { id: string }) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || saved) return;
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get("reason") ?? "").trim();
    if (!reason) {
      setError("Укажите причину решения.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/partner-request-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, resolution: fields.get("resolution"), reason })
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setError(typeof body?.error === "string" ? body.error : "Не удалось сохранить решение.");
        return;
      }

      setSaved(true);
      router.refresh();
    } catch {
      setError("Не удалось сохранить решение. Попробуйте ещё раз.");
    } finally {
      setSaving(false);
    }
  }

  if (saved) return <p role="status" className="text-sm text-emerald-300">Решение сохранено.</p>;

  if (!expanded) {
    return <Button type="button" variant="outline" aria-expanded={false} onClick={() => setExpanded(true)}>Рассмотреть жалобу</Button>;
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-4 rounded-xl border border-white/10 p-4" aria-label="Решение по жалобе">
      <fieldset disabled={saving} className="grid gap-3">
        <Label htmlFor={`request-resolution-${id}`}>Решение</Label>
        <select id={`request-resolution-${id}`} name="resolution" required defaultValue="" className="w-full rounded-xl border border-white/15 bg-[#151421] px-3 py-2 text-sm text-white">
          <option value="" disabled>Выберите решение</option>
          <option value="spam">Подтвердить спам</option>
          <option value="legitimate">Отклонить жалобу</option>
        </select>
        <Label htmlFor={`request-reason-${id}`}>Причина</Label>
        <Textarea id={`request-reason-${id}`} name="reason" maxLength={1000} rows={3} required />
      </fieldset>
      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>{saving ? "Сохраняем…" : "Сохранить решение"}</Button>
        <Button type="button" variant="outline" disabled={saving} onClick={() => { setExpanded(false); setError(""); }}>Отмена</Button>
      </div>
    </form>
  );
}
