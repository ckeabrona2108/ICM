"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Gift, Loader2, X } from "lucide-react";
import { signIn } from "next-auth/react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SocialLoginButtons } from "@/components/auth/social-login-buttons";

const inputClassName =
  "h-14 rounded-2xl border-0 bg-white/[0.05] px-5 text-[15px] text-white placeholder:text-white/30 focus-visible:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-white/25";

function readSafeCallbackUrl() {
  const callbackUrl = new URLSearchParams(window.location.search).get("callbackUrl");
  return callbackUrl?.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : null;
}

export default function RegisterPage() {
  const [callbackUrl, setCallbackUrl] = React.useState<string | null>(null);
  React.useEffect(() => setCallbackUrl(readSafeCallbackUrl()), []);
  // Who invited (artist name only) when the visitor came from a friend's link.
  const [referral, setReferral] = React.useState<{ code: string | null; nickname: string; discountPercent: number } | null>(null);
  React.useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("ref");
    let cancelled = false;
    fetch(`/api/referrals/inviter${code ? `?ref=${encodeURIComponent(code)}` : ""}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { inviter: { nickname: string; discountPercent: number } | null } | null) => {
        if (!cancelled && payload?.inviter) setReferral({ code, ...payload.inviter });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const [created, setCreated] = React.useState(false);
  const [agree, setAgree] = React.useState(false);
  const [termsOpen, setTermsOpen] = React.useState(false);
  const [policyOpen, setPolicyOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
	  const [form, setForm] = React.useState({
	    name: "",
	    stageName: "",
	    email: "",
	    password: ""
	  });

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!agree || loading) return;

    setLoading(true);
    setCreated(false);
    setError("");

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(referral?.code ? { ...form, referralCode: referral.code } : form)
      });

      const data = (await response.json().catch(() => null)) as { error?: string } | null;

      if (!response.ok) {
        if (response.status === 409) {
          setError("Пользователь с таким email уже существует");
        } else if (response.status === 400) {
          setError("Проверьте заполнение полей");
        } else {
          setError(data?.error ?? "Не удалось создать аккаунт");
        }
        return;
      }

      setCreated(true);

      const fallbackTarget = readSafeCallbackUrl() ?? "/dashboard";
      const loginResult = await signIn("credentials", {
        email: form.email,
        password: form.password,
        callbackUrl: fallbackTarget,
        redirect: false
      });

      if (loginResult?.error) {
        window.location.assign("/login");
        return;
      }

      if (!loginResult?.url) {
        setError("Аккаунт создан, но автоматический вход не завершился. Войдите вручную.");
        window.location.assign("/login");
        return;
      }

      window.location.assign(loginResult.url);
    } catch {
      setError("Ошибка сети. Попробуйте снова");
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    if (!policyOpen && !termsOpen) return;

    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPolicyOpen(false);
        setTermsOpen(false);
      }
    };

    window.addEventListener("keydown", onEscape);
    return () => {
      window.removeEventListener("keydown", onEscape);
    };
  }, [policyOpen, termsOpen]);

  return (
    <>
      <div className="w-full max-w-[560px]">
        <div className="mb-12 flex justify-center">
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
        </div>

        <h1 className="text-center text-[40px] font-semibold leading-[1.05] tracking-tight text-white sm:text-[48px]">
          Создать аккаунт
        </h1>
        <p className="mx-auto mt-4 max-w-[440px] text-center text-[15px] leading-relaxed text-white/55">
          Дистрибуция, продвижение и аналитика - всё в одном месте за пару минут
        </p>
        {referral ? (
          <div className="mx-auto mt-6 max-w-[460px] rounded-[16px] border border-amber-300/45 bg-[linear-gradient(135deg,rgba(250,199,117,0.16),rgba(123,97,255,0.12))] px-4 py-3">
            <p className="text-[14px] font-semibold text-white">Тебя пригласил {referral.nickname}</p>
            <p className="mt-0.5 text-[12.5px] leading-5 text-white/70">
              Скидка <span className="font-semibold text-amber-200">{referral.discountPercent}%</span> на первую оплату релиза
              или подписки — применится сама.{" "}
              <a href="/referral-rules" target="_blank" rel="noopener" className="text-white/55 underline underline-offset-2 hover:text-white">
                Правила программы
              </a>
            </p>
          </div>
        ) : null}
        <div className="mx-auto mt-6 flex max-w-[460px] items-start gap-3 rounded-[16px] border border-[#a78bfa]/25 bg-[#7b61ff]/10 px-4 py-3">
          <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#7b61ff] text-white">
            <Gift className="h-3.5 w-3.5" />
          </span>
          <p className="text-[13px] leading-5 text-white/70">
            <span className="font-semibold text-white">Первый сингл — бесплатно.</span> Подпишите договор,
            привяжите ВКонтакте, подпишитесь на нашу группу и включите уведомления — и выпустите трек без оплаты.
          </p>
        </div>

        <form className="mt-10 space-y-5" onSubmit={onSubmit} noValidate>
	          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Label
                htmlFor="name"
                className="text-[12px] font-medium uppercase tracking-[0.16em] text-white/45"
              >
                Имя
              </Label>
              <Input
                id="name"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                placeholder="Valeria Torres"
                className={inputClassName}
              />
            </div>
            <div className="space-y-2">
              <Label
                htmlFor="stageName"
                className="text-[12px] font-medium uppercase tracking-[0.16em] text-white/45"
              >
	                Артист
              </Label>
              <Input
                id="stageName"
                value={form.stageName}
                onChange={(event) => setForm((prev) => ({ ...prev, stageName: event.target.value }))}
	                placeholder="Nova Echo"
                className={inputClassName}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label
              htmlFor="email"
              className="text-[12px] font-medium uppercase tracking-[0.16em] text-white/45"
            >
              Email
            </Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(event) => setForm((prev) => ({ ...prev, email: event.target.value }))}
              placeholder="you@domain.com"
              className={inputClassName}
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
              autoComplete="new-password"
              value={form.password}
              onChange={(event) => setForm((prev) => ({ ...prev, password: event.target.value }))}
              placeholder="Минимум 8 символов"
              className={inputClassName}
            />
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-[13px] leading-relaxed text-white/65 select-none">
            <span className="relative mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center">
              <input
                type="checkbox"
                checked={agree}
                onChange={(event) => setAgree(event.target.checked)}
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
            <span>
              Я принимаю{' '}
              <button
                type="button"
                onClick={() => setTermsOpen(true)}
                className="text-white underline-offset-4 hover:underline"
              >
                условия использования
              </button>{' '}
              и{' '}
              <button
                type="button"
                onClick={() => setPolicyOpen(true)}
                className="text-white underline-offset-4 hover:underline"
              >
                политику конфиденциальности
              </button>
            </span>
          </label>

          {error ? (
            <p className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-[13px] text-red-200">
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            disabled={!agree || loading}
            className="group mt-2 h-14 w-full rounded-2xl bg-white text-[15px] font-semibold text-black shadow-[0_8px_24px_-8px_rgba(255,255,255,0.4)] transition-all hover:bg-white/95 disabled:opacity-50"
          >
            <span className="inline-flex items-center justify-center gap-2">
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Создаём аккаунт...
                </>
              ) : (
                <>
                  Создать аккаунт
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </span>
          </Button>
        </form>

        {/* Gated on the same checkbox: a first Yandex/VK sign-in creates the cabinet. */}
        <SocialLoginButtons callbackUrl={callbackUrl} disabled={!agree || loading} />

        {created ? (
          <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.08] px-4 py-3.5 text-[13px] text-emerald-100">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Аккаунт создан. Выполняем вход...</span>
          </div>
        ) : null}

        <p className="mt-8 text-center text-[14px] text-white/55">
          Уже есть аккаунт?{' '}
          <Link
            href={callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login"}
            className="font-medium text-white underline-offset-4 transition-colors hover:underline"
          >
            Войти
          </Link>
        </p>
      </div>

      {termsOpen ? (
        <div
          className="fixed inset-0 z-[140] flex items-start justify-center overflow-y-auto bg-[#04050b]/82 p-3 py-6 backdrop-blur-md sm:items-center"
          onClick={() => setTermsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Условия использования"
            className="flex max-h-[calc(100dvh-48px)] min-h-[420px] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#11131b] shadow-[0_40px_120px_-60px_rgba(0,0,0,0.95)]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 sm:px-5">
              <h2 className="text-[16px] font-semibold text-white sm:text-[18px]">
                Условия использования
              </h2>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTermsOpen(false)}
                className="h-9 rounded-lg px-2.5"
                aria-label="Закрыть окно условий использования"
                title="Закрыть"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 text-[14px] leading-7 text-white/75 sm:px-8 sm:py-7">
              <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="mb-4 text-[15px] font-semibold uppercase tracking-[0.16em] text-white/55">
                  1. В случае возникновения проблем с LKPO
                </h3>
                <p>
                  Сторона ICECREAMMUSIC предоставляет сайт и услуги на условиях
                  «как есть» и «по доступности». ICECREAMMUSIC не заявляет и не
                  гарантирует, что сайт или их использование: (i) будут
                  бесперебойными, (ii) будут без неточностей или ошибок, (iii)
                  будут отвечать вашим требованиям или (iv) будут работать в
                  конфигурации или с оборудованием либо программным обеспечением,
                  которое вы используете. ICECREAMMUSIC не предоставляет никаких
                  гарантий, за исключением явно указанных в настоящем соглашении,
                  и настоящим отказывается от любых и всех подразумеваемых
                  гарантий, включая, без ограничений, гарантии пригодности для
                  определенной цели, товарной пригодности и не нарушения прав.
                  Исключение ущерба. ICECREAMMUSIC не несет ответственности перед
                  вами или любыми третьим лицами за какой-либо побочный,
                  случайный, косвенный, штрафной или особый ущерб, включая убытки,
                  связанные с упущенной выгодой, потерей данных или нематериальных
                  активов, возникший в результате использования сервиса
                  ICECREAMMUSIC или связанный с ним, с любым основанием для иска,
                  даже в случае предупреждения о возможности такого ущерба.
                </p>
              </section>
            </div>
          </div>
        </div>
      ) : null}

      {policyOpen ? (
        <div
          className="fixed inset-0 z-[140] flex items-start justify-center overflow-y-auto bg-[#04050b]/82 p-3 py-6 backdrop-blur-md sm:items-center"
          onClick={() => setPolicyOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Политика конфиденциальности"
            className="flex max-h-[calc(100dvh-48px)] min-h-[420px] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#11131b] shadow-[0_40px_120px_-60px_rgba(0,0,0,0.95)]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 sm:px-5">
              <h2 className="text-[16px] font-semibold text-white sm:text-[18px]">
                Политика конфиденциальности
              </h2>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPolicyOpen(false)}
                className="h-9 rounded-lg px-2.5"
                aria-label="Закрыть окно политики конфиденциальности"
                title="Закрыть"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <iframe
              src="/docs/%D0%9F%D0%BE%D0%BB%D0%B8%D1%82%D0%B8%D0%BA%D0%B0.pdf#toolbar=0&navpanes=0"
              title="Политика конфиденциальности"
              className="min-h-0 flex-1 bg-white"
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
