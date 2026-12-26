"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2 } from "lucide-react";

import { ctaClass } from "@/components/ui/cta";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const fieldClass = "border-white/15 bg-white/[0.04] text-white placeholder:text-white/40";

const CONTACT_OPTIONS = [
  { kind: "telegram", label: "Telegram", placeholder: "@username", type: "text" },
  { kind: "vk", label: "ВКонтакте", placeholder: "vk.com/username", type: "text" },
  { kind: "email", label: "Email", placeholder: "name@example.com", type: "email" },
  { kind: "phone", label: "Телефон", placeholder: "+7 900 000-00-00", type: "tel" }
] as const;
type ContactKind = (typeof CONTACT_OPTIONS)[number]["kind"];

/**
 * Signed in: the application becomes a support ticket and the answer comes to «Поддержка».
 * Guest (`guest`): no account needed, the team answers through the contact left in the form.
 */
export function PartnerApplicationForm({ guest = false, loginHref }: { guest?: boolean; loginHref?: string }) {
  const [state, setState] = React.useState<"idle" | "pending" | "sent">("idle");
  const [contactKind, setContactKind] = React.useState<ContactKind>("telegram");
  const [error, setError] = React.useState("");
  const pendingRef = React.useRef(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRef.current || state === "sent") return;
    const form = new FormData(event.currentTarget);
    const brand = String(form.get("brand") ?? "").trim();
    const specialty = String(form.get("specialty") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    const link = String(form.get("link") ?? "").trim();
    const contact = String(form.get("contact") ?? "").trim();
    if (brand.length < 2 || specialty.length < 2 || description.length < 10 || !form.has("privacy") || (guest && contact.length < 2)) {
      setError("Проверьте обязательные поля и подтвердите согласие на обработку данных.");
      return;
    }

    pendingRef.current = true;
    setState("pending");
    setError("");
    try {
      const response = guest
        ? await fetch("/api/public/partner-applications", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              brand, specialty, link, description, contactKind, contact, privacy: true,
              website: String(form.get("website") ?? "")
            })
          })
        : await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: "Заявка на партнёрство ICECREAMMUSIC",
          body: [
            `Бренд или профессиональное имя — ${brand}`,
            `Специализация — ${specialty}`,
            link ? `Профессиональная страница — ${link}` : "",
            description,
            "Согласие на обработку данных для рассмотрения заявки получено."
          ].filter(Boolean).join("\n\n")
        })
      });
      if (!response.ok) {
        const payload = guest ? ((await response.json().catch(() => null)) as { error?: string } | null) : null;
        if (payload?.error) {
          setError(payload.error);
          setState("idle");
          return;
        }
        setError(response.status === 401
          ? "Сессия истекла. Войдите в аккаунт и отправьте заявку снова."
          : response.status === 429
            ? "Слишком много обращений. Попробуйте позже."
            : "Не удалось отправить заявку. Проверьте соединение и попробуйте снова.");
        setState("idle");
        return;
      }
      setState("sent");
    } catch {
      setError("Не удалось отправить заявку. Проверьте соединение и попробуйте снова.");
      setState("idle");
    } finally {
      pendingRef.current = false;
    }
  }

  if (state === "sent" && guest) {
    const label = CONTACT_OPTIONS.find((option) => option.kind === contactKind)?.label ?? "контакт";
    return (
      <div className="self-center text-sm text-white/75">
        <p role="status" className="flex items-center gap-2 text-base font-semibold text-white">
          <CheckCircle2 className="size-5 text-emerald-300" aria-hidden="true" />
          Заявка отправлена
        </p>
        <p className="mt-3">Команда напишет вам ({label}), обычно в течение пары рабочих дней. Аккаунт понадобится только после одобрения.</p>
      </div>
    );
  }

  if (state === "sent") {
    return (
      <div className="self-center text-sm text-white/75">
        <p role="status" className="flex items-center gap-2 text-base font-semibold text-white">
          <CheckCircle2 className="size-5 text-emerald-300" aria-hidden="true" />
          Заявка отправлена
        </p>
        <p className="mt-3">Ответ команды появится в разделе «Поддержка» вашего кабинета.</p>
        <Link href="/dashboard/support" className="mt-4 inline-flex items-center gap-2 font-semibold text-[#d3c9ff] underline-offset-4 hover:underline">
          Открыть поддержку <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-5" aria-label="Заявка на партнёрство">
      <fieldset disabled={state === "pending"} className="grid min-w-0 gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="partner-application-brand">Бренд или имя</Label>
            <Input id="partner-application-brand" name="brand" required minLength={2} maxLength={100} className={fieldClass} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="partner-application-specialty">Специализация</Label>
            <Input id="partner-application-specialty" name="specialty" required minLength={2} maxLength={160} placeholder="Например, сведение и мастеринг" className={fieldClass} />
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="partner-application-link">Сайт или портфолио <span className="font-normal text-white/60">· необязательно</span></Label>
          <Input id="partner-application-link" name="link" type="url" pattern="https?://.+" maxLength={300} placeholder="https://" className={fieldClass} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="partner-application-description">Расскажите о своей работе</Label>
          <Textarea id="partner-application-description" name="description" required minLength={10} maxLength={2000} rows={4} className={fieldClass} />
        </div>
        {guest ? (
          <div className="grid gap-2">
            <span id="partner-application-contact-kind" className="text-sm font-medium leading-none">Как с вами связаться</span>
            <div role="radiogroup" aria-labelledby="partner-application-contact-kind" className="grid grid-cols-2 gap-1 rounded-[22px] border border-white/[0.08] bg-white/[0.03] p-1 sm:grid-cols-4 sm:rounded-full">
              {CONTACT_OPTIONS.map((option) => (
                <button
                  key={option.kind}
                  type="button"
                  role="radio"
                  aria-checked={contactKind === option.kind}
                  onClick={() => setContactKind(option.kind)}
                  className={`min-w-0 truncate rounded-full px-2 py-2 text-[13px] font-semibold transition-colors duration-150 sm:text-sm ${contactKind === option.kind ? "bg-white text-[#0a0b12]" : "text-white/60 hover:text-white"}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <Input
              id="partner-application-contact"
              name="contact"
              required
              minLength={2}
              maxLength={200}
              aria-label={CONTACT_OPTIONS.find((option) => option.kind === contactKind)?.label}
              type={CONTACT_OPTIONS.find((option) => option.kind === contactKind)?.type}
              placeholder={CONTACT_OPTIONS.find((option) => option.kind === contactKind)?.placeholder}
              className={fieldClass}
            />
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
          </div>
        ) : null}
        <label className="flex items-start gap-3 text-sm leading-relaxed text-white/75">
          <input type="checkbox" name="privacy" required className="mt-1 size-4 shrink-0 accent-[#7b61ff]" />
          <span>
            Согласен на обработку данных для рассмотрения заявки в соответствии с{" "}
            <a href="/docs/%D0%9F%D0%BE%D0%BB%D0%B8%D1%82%D0%B8%D0%BA%D0%B0.pdf" target="_blank" rel="noreferrer" className="text-[#d3c9ff] underline underline-offset-4">
              политикой конфиденциальности
            </a>.
          </span>
        </label>
      </fieldset>
      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
      <button type="submit" disabled={state === "pending"} className={ctaClass("primary", "lg", "w-full sm:w-fit")}>
        {state === "pending" ? "Отправляем заявку…" : "Отправить заявку"}
      </button>
      {guest && loginHref ? (
        <p className="text-sm text-white/55">
          Уже есть аккаунт?{" "}
          <Link href={loginHref} className="font-semibold text-[#d3c9ff] underline-offset-4 hover:underline">Войдите</Link>
          {" "}— ответ придёт в «Поддержку».
        </p>
      ) : null}
    </form>
  );
}
