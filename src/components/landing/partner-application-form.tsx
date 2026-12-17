"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const fieldClass = "border-white/15 bg-[#11121e] text-white placeholder:text-white/40";

export function PartnerApplicationForm() {
  const [state, setState] = React.useState<"idle" | "pending" | "sent">("idle");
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
    if (brand.length < 2 || specialty.length < 2 || description.length < 10 || !form.has("privacy")) {
      setError("Проверьте обязательные поля и подтвердите согласие на обработку данных.");
      return;
    }

    pendingRef.current = true;
    setState("pending");
    setError("");
    try {
      const response = await fetch("/api/support/tickets", {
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
      <Button type="submit" disabled={state === "pending"} className="w-full rounded-full bg-[#7b61ff] text-white hover:bg-[#6a4ff0] sm:w-fit">
        {state === "pending" ? "Отправляем заявку…" : "Отправить заявку"}
      </Button>
    </form>
  );
}
