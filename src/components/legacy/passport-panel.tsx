"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Share2, ExternalLink, Link2, X } from "lucide-react";

import { buildPassport, type PassportField } from "@/lib/legacy/passport";
import type { ResolvedOwner } from "@/lib/legacy/service";
import type { LegacyView } from "@/lib/legacy/view";
import { LegacyPassportCard } from "./passport-card";
import { sharePassport, PASSPORT_FORMATS, type PassportFormat } from "./passport-export";

const initialFields: PassportField[] = ["level", "achievements", "featured"];
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40";
const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#d6c7ff] px-4 text-sm font-semibold text-[#221632] hover:bg-[#e6ddff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300 disabled:opacity-40";
const labels: Record<PassportField, string> = {
  level: "Уровень и ранг",
  xp: "Опыт (XP)",
  joined: "Дата начала карьеры",
  releases: "Релизы",
  streams: "Прослушивания",
  geography: "География слушателей",
  achievements: "Количество достижений",
  featured: "Избранные награды",
  rarest: "Самая редкая награда",
  progress: "Прогресс до нового уровня"
};
type PublicLink = { token: string; created_at: string; fields: string[] };

export function LegacyPassportPanel({ owner, view }: {
  owner: Pick<ResolvedOwner, "name" | "avatar" | "joinedAt" | "specialties">;
  view: LegacyView;
}) {
  const preview = useRef<HTMLDivElement>(null);
  const partner = view.ownerType === "PARTNER";
  const ownerQuery = partner ? "partner" : "artist";
  const [fields, setFields] = useState(initialFields);
  const [format, setFormat] = useState<PassportFormat>("square");
  const [links, setLinks] = useState<PublicLink[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadingLinks, setLoadingLinks] = useState(true);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const allowedFields = (Object.keys(labels) as PassportField[]).filter((field) => {
    if (field === "streams") return !partner && view.preferences.showStreams;
    if (field === "geography") return !partner && view.preferences.showGeography;
    return true;
  });
  const selectedFields = fields.filter((field) => allowedFields.includes(field));
  const data = buildPassport({ view, owner, fields: selectedFields });

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/legacy/links?owner=${ownerQuery}`, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Не удалось загрузить публичные ссылки.");
      const body = await response.json() as { links: PublicLink[] };
      if (!controller.signal.aborted) setLinks(body.links);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setFeedback({ ok: false, message: error instanceof Error ? error.message : "Не удалось загрузить публичные ссылки." });
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingLinks(false);
    });
    return () => controller.abort();
  }, [ownerQuery]);

  async function run(action: () => Promise<string>) {
    setFeedback(null);
    setBusy(true);
    try {
      const message = await action();
      if (message) setFeedback({ ok: true, message });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setFeedback({ ok: false, message: error instanceof Error ? error.message : "Действие не выполнено." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div ref={preview} className="min-w-0"><LegacyPassportCard data={data} /></div>
      <div className="min-w-0 space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
        <fieldset>
          <legend className="text-base font-semibold">Что показать в паспорте</legend>
          <p className="mt-1 text-sm leading-5 text-white/65">Выбор применяется к карточке и к новой публичной ссылке.</p>
          <div className="mt-2 grid gap-x-3 sm:grid-cols-2">
            {allowedFields.map((field) => (
              <label key={field} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-white/90">
                <input className="size-4 shrink-0 accent-[#d6c7ff]" type="checkbox" checked={fields.includes(field)}
                  onChange={() => setFields((current) => current.includes(field) ? current.filter((value) => value !== field) : [...current, field])} />
                {partner && field === "releases" ? "Заказы, клиенты и релизы" : labels[field]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <select className="min-h-11 min-w-0 rounded-xl border border-white/15 bg-[#221d2c] px-3 text-sm text-white" aria-label="Формат карточки" value={format} onChange={(event) => setFormat(event.target.value as PassportFormat)}>
            {(Object.keys(PASSPORT_FORMATS) as PassportFormat[]).map((value) => <option key={value} value={value}>{PASSPORT_FORMATS[value].label}</option>)}
          </select>
          <button type="button" className={primary} disabled={busy} onClick={() => void run(async () => {
            if (!preview.current) throw new Error("Предпросмотр ещё загружается.");
            return sharePassport(data, format, preview.current);
          })}><Share2 className="size-4" aria-hidden /> Поделиться</button>
        </div>
        <div className="space-y-3 border-t border-white/10 pt-4">
          <h3 className="text-base font-semibold">Публичные ссылки</h3>
          <p className="text-sm leading-5 text-white/65">Паспорт закрыт по умолчанию. Созданную ссылку может открыть любой, у кого она есть. Ссылку можно отозвать.</p>
          {links.length ? (
            <ul className="space-y-2">
              {links.map(({ token, created_at }) => {
                const path = `/legacy/p/${encodeURIComponent(token)}`;
                return (
                  <li key={token} className="flex min-h-11 items-center gap-2 rounded-xl border border-white/10 px-2">
                    <a href={path} target="_blank" rel="noreferrer" className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-1 text-xs font-medium text-[#d6c7ff] hover:underline">
                      <ExternalLink className="size-4 shrink-0" aria-hidden /> Паспорт от {new Date(created_at).toLocaleDateString("ru-RU")}
                    </a>
                    <button className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-white/10" type="button" title="Копировать ссылку" aria-label="Копировать ссылку" disabled={busy} onClick={() => void run(async () => {
                      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
                      return "Ссылка скопирована.";
                    })}><Copy className="size-4" aria-hidden /></button>
                    <button className="grid size-10 shrink-0 place-items-center rounded-lg text-rose-200 hover:bg-white/10" type="button" title="Отозвать ссылку" aria-label="Отозвать ссылку" disabled={busy} onClick={() => void run(async () => {
                      const response = await fetch(`/api/legacy/links/${encodeURIComponent(token)}?owner=${ownerQuery}`, { method: "DELETE" });
                      if (!response.ok) throw new Error("Не удалось отозвать ссылку.");
                      setLinks((current) => current.filter((link) => link.token !== token));
                      return "Ссылка отозвана.";
                    })}><X className="size-5" aria-hidden /></button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <button type="button" className={button} disabled={busy || loadingLinks || links.length >= 5} onClick={() => void run(async () => {
            const response = await fetch(`/api/legacy/links?owner=${ownerQuery}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ fields: selectedFields })
            });
            const payload = (await response.json()) as { token?: string; error?: string };
            if (!response.ok || !payload.token) throw new Error(payload.error ?? "Не удалось создать публичную ссылку.");
            const token = payload.token;
            setLinks((current) => [{ token, created_at: new Date().toISOString(), fields: selectedFields }, ...current]);
            return "Ссылка создана.";
          })}><Link2 className="size-4" aria-hidden /> Создать публичную ссылку</button>
          {links.length >= 5 ? <p className="text-xs text-white/65">Можно создать до пяти ссылок. Отзовите одну, чтобы создать новую.</p> : null}
        </div>
        {feedback ? <p role={feedback.ok ? "status" : "alert"} className={feedback.ok ? "text-sm text-emerald-200" : "text-sm text-rose-200"}>{feedback.message}</p> : null}
      </div>
    </div>
  );
}
