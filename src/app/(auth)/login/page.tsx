"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { ArrowRight, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SOCIAL_LOGIN_ERRORS, SocialLoginButtons } from "@/components/auth/social-login-buttons";
import { usePartnerLoginBrand } from "@/components/auth/partner-login-brand";
import { isTrustedCallbackUrl } from "@/lib/shared-session-cookie";

const inputClassName =
  "h-14 rounded-2xl border-0 bg-white/[0.05] px-5 text-[15px] text-white placeholder:text-white/30 focus-visible:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-white/25";

/** A local path, or a page of icecreammusic.net (a partner subdomain sends people here for social sign-in). */
function readSafeCallbackUrl() {
  const callbackUrl = new URLSearchParams(window.location.search).get("callbackUrl");
  return isTrustedCallbackUrl(callbackUrl) ? callbackUrl : null;
}

/** The second step of an admin's sign-in (admin-login-code.ts). */
const ADMIN_CODE_MESSAGES: Record<string, { text: string; failed: boolean }> = {
  AdminCodeSent: { text: "Мы отправили код на почту администратора. Он действует 10 минут.", failed: false },
  AdminCodeWait: { text: "Код уже отправлен на почту администратора. Новый можно запросить через минуту.", failed: false },
  AdminCodeLimit: { text: "Отправлено слишком много кодов. Введите последний код из почты или попробуйте через час.", failed: true },
  AdminCodeMail: { text: "Не удалось отправить код на почту. Попробуйте ещё раз через минуту.", failed: true },
  AdminCodeWrong: { text: "Неверный код. Проверьте последнее письмо.", failed: true },
  AdminCodeExpired: { text: "Код больше не действует. Запросите новый.", failed: true }
};

export default function LoginPage() {
  // On a partner subdomain: the partner's brand; social sign-in runs on www and comes back here.
  const partner = usePartnerLoginBrand();
  const [callbackUrl, setCallbackUrl] = React.useState<string | null>(null);
  React.useEffect(() => setCallbackUrl(readSafeCallbackUrl()), []);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [remember, setRemember] = React.useState(true);
  const [form, setForm] = React.useState({ email: "", password: "" });
  const [codeStep, setCodeStep] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [notice, setNotice] = React.useState("");

  // NextAuth sends failed Yandex/VK sign-ins back here with ?error=<code>.
  React.useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("error");
    if (code) setError(SOCIAL_LOGIN_ERRORS[code] ?? "Не удалось войти. Попробуйте снова");
  }, []);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void enter(codeStep ? code : "");
  }

  /** Without a code an admin gets a letter with one; everybody else is signed in at once. */
  async function enter(typedCode: string) {
    if (loading) return;
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const safeCallbackUrl = readSafeCallbackUrl();
      const fallbackTarget = safeCallbackUrl ?? "/dashboard";
      const result = await signIn("credentials", {
        email: form.email,
        password: form.password,
        ...(typedCode ? { code: typedCode } : {}),
        callbackUrl: fallbackTarget,
        redirect: false
      });

      const adminCode = result?.error ? ADMIN_CODE_MESSAGES[result.error] : undefined;
      if (adminCode) {
        setCodeStep(true);
        if (!typedCode) setCode("");
        (adminCode.failed ? setError : setNotice)(adminCode.text);
        return;
      }
      if (result?.error) {
        setError(codeStep ? "Не удалось войти. Вернитесь назад и введите пароль ещё раз." : "Неверный email или пароль");
        return;
      }

      if (!result?.url) {
        setError("Не удалось войти. Попробуйте снова");
        return;
      }

      // NextAuth builds result.url on the main host: go to the page asked for instead (it may be
      // a partner subdomain; the session covers it).
      window.location.assign(fallbackTarget);
    } catch (error) {
      console.error("[login] credentials request failed", error);
      setError("Не удалось связаться с сервером входа. Проверьте соединение или восстановите пароль.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-[560px]">
      <div className="mb-12 flex justify-center">
        {partner ? (
          <div className="flex flex-col items-center gap-3">
            {partner.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- partner logos live on any https host
              <img src={partner.logoUrl} alt={partner.brandName} className="h-14 w-14 rounded-2xl object-contain" />
            ) : (
              <span
                className="flex h-14 w-14 items-center justify-center rounded-2xl text-[24px] font-bold text-white"
                style={{ background: partner.accentColor }}
              >
                {partner.brandName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="text-[15px] font-semibold tracking-wide text-white">{partner.brandName}</span>
          </div>
        ) : (
          <Link href="/" className="flex items-center">
            <Image
              src="/brand/logo.png"
              alt="ICECREAMMUSIC"
              width={317}
              height={400}
              priority
              className="h-12 w-auto object-contain"
            />
          </Link>
        )}
      </div>

      <h1 className="text-center text-[40px] font-semibold leading-[1.05] tracking-tight text-white sm:text-[48px]">
        {codeStep ? "Код из письма" : partner ? partner.loginTitle || "Вход в кабинет" : "С возвращением"}
      </h1>
      <p className="mx-auto mt-4 max-w-[420px] text-center text-[15px] leading-relaxed text-white/55">
        {codeStep
          ? "Для входа в админку подтвердите, что это вы"
          : partner
          ? partner.loginText || partner.tagline || (partner.registerOpen ? `Кабинет артиста ${partner.brandName}` : `Партнёрский кабинет ${partner.brandName} на ICECREAMMUSIC`)
          : "Войдите в аккаунт, чтобы продолжить работу с релизами и аналитикой"}
      </p>

      <form className="mt-10 space-y-5" onSubmit={onSubmit} noValidate>
        {codeStep ? (
          <div className="space-y-2">
            <Label htmlFor="code" className="text-[12px] font-medium uppercase tracking-[0.16em] text-white/45">
              Код
            </Label>
            <Input
              id="code"
              key="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={7}
              placeholder="6 цифр"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^\d ]/gu, ""))}
              className={`${inputClassName} tracking-[0.3em]`}
              aria-invalid={error ? true : undefined}
            />
            {notice ? (
              <p role="status" className="pt-1 text-[13.5px] leading-relaxed text-white/70">
                {notice}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[13.5px]">
              <button type="button" disabled={loading} onClick={() => void enter("")} className="py-1 text-white/70 underline underline-offset-4 hover:text-white disabled:opacity-60">
                Отправить код ещё раз
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setCodeStep(false);
                  setCode("");
                  setError("");
                  setNotice("");
                }}
                className="py-1 text-white/55 hover:text-white disabled:opacity-60"
              >
                Назад
              </button>
            </div>
          </div>
        ) : (
          <>
        <div className="space-y-2">
          <Label
            htmlFor="email"
            className="text-[12px] font-medium uppercase tracking-[0.16em] text-white/45"
          >
            Email
          </Label>
          <Input
            id="email"
            type="text"
            autoComplete="username"
            placeholder="you@domain.com"
            value={form.email}
            onChange={(event) => setForm((prev) => ({ ...prev, email: event.target.value }))}
            className={inputClassName}
            aria-invalid={error ? true : undefined}
          />
        </div>

        <div className="space-y-2">
          <Label
            htmlFor="password"
            className="text-[12px] font-medium uppercase tracking-[0.16em] text-white/45"
          >
            Пароль
          </Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="Введите пароль"
            value={form.password}
            onChange={(event) => setForm((prev) => ({ ...prev, password: event.target.value }))}
            className={inputClassName}
          />
        </div>

        <div className="flex items-center justify-between pt-1">
          <label className="inline-flex cursor-pointer items-center gap-2.5 text-[13.5px] text-white/70 select-none">
            <span className="relative flex h-[18px] w-[18px] items-center justify-center">
              <input
                type="checkbox"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
                className="peer absolute inset-0 cursor-pointer appearance-none rounded-md border border-white/20 bg-white/[0.04] transition-colors checked:border-white checked:bg-white"
              />
              <svg
                className="pointer-events-none h-3 w-3 text-black opacity-0 peer-checked:opacity-100"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            Запомнить меня
          </label>
          <Link
            href="/forgot-password"
            className="text-[13.5px] text-white/55 transition-colors hover:text-white"
          >
            Забыли пароль?
          </Link>
        </div>

          </>
        )}

        {error ? (
          <div role="alert" className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-[13px] text-red-200">
            <p>{error}</p>
            {codeStep ? null : (
              <Link
                href="/forgot-password"
                className="mt-2 inline-block font-medium text-white underline underline-offset-4"
              >
                Восстановить пароль
              </Link>
            )}
          </div>
        ) : null}

        <Button
          type="submit"
          disabled={loading || (codeStep && code.replace(/\D/gu, "").length !== 6)}
          className="group mt-2 h-14 w-full rounded-2xl bg-white text-[15px] font-semibold text-black shadow-[0_8px_24px_-8px_rgba(255,255,255,0.4)] transition-all hover:bg-white/95 disabled:opacity-60"
        >
          <span className="inline-flex items-center justify-center gap-2">
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Входим…
              </>
            ) : (
              <>
                Войти
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </>
            )}
          </span>
        </Button>
      </form>

      {/* A partner platform signs artists up by email on its own address: sign-in through VK/Yandex
          would go through www and create an ordinary ICECREAMMUSIC account instead. */}
      {partner?.registerOpen || codeStep ? null : (
        <SocialLoginButtons callbackUrl={callbackUrl} handoffOrigin={partner ? "https://www.icecreammusic.net" : null} />
      )}

      <p className={partner && !partner.registerOpen ? "hidden" : "mt-8 text-center text-[14px] text-white/55"}>
        Нет аккаунта?{' '}
        <Link
          href={callbackUrl ? `/register?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/register"}
          className="font-medium text-white underline-offset-4 transition-colors hover:underline"
        >
          Создать
        </Link>
      </p>
    </div>
  );
}
