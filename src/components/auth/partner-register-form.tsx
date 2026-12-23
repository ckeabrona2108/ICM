"use client";

import * as React from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { ArrowRight, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const inputClassName =
  "h-14 rounded-2xl border-0 bg-white/[0.05] px-5 text-[15px] text-white placeholder:text-white/30 focus-visible:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-white/25";

/** Sign-up of an artist on a partner platform: the account becomes the partner's artist. */
export function PartnerRegisterForm({ brandName, logoUrl, accentColor, title }: { brandName: string; logoUrl: string | null; accentColor: string; title: string | null }) {
  const [form, setForm] = React.useState({ name: "", stageName: "", email: "", password: "" });
  const [agree, setAgree] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    if (!agree) {
      setError("Подтвердите согласие на обработку персональных данных.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.name, stageName: form.stageName || undefined, email: form.email, password: form.password })
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось создать аккаунт.");
      const result = await signIn("credentials", { email: form.email, password: form.password, redirect: false, callbackUrl: "/dashboard/label" });
      if (result?.error) throw new Error("Аккаунт создан, но войти не получилось. Войдите на странице входа.");
      window.location.assign("/dashboard/label");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось создать аккаунт.");
      setLoading(false);
    }
  }

  return (
    <div className="relative z-10 w-full max-w-[560px]">
      <div className="mb-10 flex flex-col items-center gap-3">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- partner logos live on any https host
          <img src={logoUrl} alt={brandName} className="h-14 w-14 rounded-2xl object-contain" />
        ) : (
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl text-[24px] font-bold text-white" style={{ background: accentColor }}>
            {brandName.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="text-[15px] font-semibold tracking-wide text-white">{brandName}</span>
      </div>
      <h1 className="text-center text-[36px] font-semibold leading-[1.05] tracking-tight text-white sm:text-[44px]">{title || "Регистрация артиста"}</h1>
      <p className="mx-auto mt-4 max-w-[420px] text-center text-[15px] leading-relaxed text-white/55">
        Создайте кабинет — дальше подпишете договор с {brandName} и сможете выпускать релизы.
      </p>
      <form className="mt-10 space-y-5" onSubmit={onSubmit} noValidate>
        {([
          ["name", "ФИО", "Иванов Иван Иванович", "name", "text"],
          ["stageName", "Сценическое имя", "Как вас знают слушатели", "nickname", "text"],
          ["email", "Email", "you@domain.com", "email", "email"],
          ["password", "Пароль", "Не меньше 8 символов", "new-password", "password"]
        ] as const).map(([key, label, placeholder, autoComplete, type]) => (
          <div key={key} className="space-y-2">
            <Label htmlFor={`reg-${key}`} className="text-[12px] font-medium uppercase tracking-[0.16em] text-white/45">{label}</Label>
            <Input
              id={`reg-${key}`}
              type={type}
              autoComplete={autoComplete}
              placeholder={placeholder}
              value={form[key]}
              onChange={(event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))}
              className={inputClassName}
            />
          </div>
        ))}
        <label className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-relaxed text-white/70">
          <input type="checkbox" checked={agree} onChange={(event) => setAgree(event.target.checked)} className="mt-1 h-4 w-4 accent-white" />
          <span>Согласен на обработку персональных данных для работы кабинета и выпуска релизов через {brandName}.</span>
        </label>
        {error ? <p role="alert" className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-[13px] text-red-200">{error}</p> : null}
        <Button type="submit" disabled={loading} className="group h-14 w-full rounded-2xl bg-white text-[15px] font-semibold text-black hover:bg-white/90">
          {loading ? <><Loader2 className="h-4 w-4 animate-spin" /> Создаём кабинет…</> : <>Зарегистрироваться <ArrowRight className="h-4 w-4" /></>}
        </Button>
      </form>
      <p className="mt-8 text-center text-[14px] text-white/55">
        Уже есть аккаунт?{" "}
        <Link href="/login" className="font-medium text-white underline-offset-4 hover:underline">Войти</Link>
      </p>
    </div>
  );
}
