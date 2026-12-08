"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, Check, Loader2, Sparkles } from "lucide-react";

import { ONBOARDING_API_OPTIONS, ONBOARDING_ARTIST_OPTIONS, ONBOARDING_RELEASE_OPTIONS } from "@/lib/partner-onboarding";
import { cn } from "@/lib/utils";

type Step = "hello" | "label" | "survey" | "loading" | "ready";

function greeting(): string {
  const hour = Number(new Intl.DateTimeFormat("ru-RU", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Moscow" }).format(new Date()));
  if (hour >= 5 && hour < 12) return "Доброе утро";
  if (hour >= 12 && hour < 18) return "Добрый день";
  if (hour >= 18 && hour < 23) return "Добрый вечер";
  return "Доброй ночи";
}

function Choice({
  options,
  value,
  onChange,
  accent
}: {
  options: ReadonlyArray<{ id: string; label: string }>;
  value: string | null;
  onChange: (value: string) => void;
  accent: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => {
        const on = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            className={cn(
              "inline-flex h-11 items-center gap-1.5 rounded-2xl border px-4 text-[14px] font-semibold transition",
              on ? "border-transparent text-white shadow-lg" : "border-white/[0.12] bg-white/[0.03] text-white/70 hover:border-white/25 hover:text-white"
            )}
            style={on ? { background: accent, boxShadow: `0 10px 30px -12px ${accent}` } : undefined}
          >
            {on ? <Check className="h-4 w-4" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Shown once, the first time a partner opens the cabinet: hello, the label name, three quick
 * questions, then a short "setting up your cabinet" screen.
 */
export function PartnerWelcome({
  userName,
  brandName,
  logoUrl,
  releaseCode,
  accent
}: {
  userName: string | null;
  brandName: string;
  logoUrl: string | null;
  /** Only a code the admin set; without one the welcome names ICECREAMMUSIC instead. */
  releaseCode: string | null;
  accent: string;
}) {
  const router = useRouter();
  const [mounted, setMounted] = React.useState(false);
  const [open, setOpen] = React.useState(true);
  const [step, setStep] = React.useState<Step>("hello");
  const [label, setLabel] = React.useState(brandName);
  const [wantsApi, setWantsApi] = React.useState<string | null>(null);
  const [releases, setReleases] = React.useState<string | null>(null);
  const [artists, setArtists] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [ticked, setTicked] = React.useState(0);
  const [hello, setHello] = React.useState("Добрый день");

  React.useEffect(() => {
    setMounted(true);
    setHello(greeting());
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const firstName = (userName ?? "").trim().split(/\s+/u)[0] ?? "";
  const shownLabel = label.trim() || brandName;
  const tasks = [
    "Загружаем профиль лейбла",
    releaseCode ? `Ставим код ${releaseCode} на ваши релизы` : "Подключаем лейбл к ICECREAMMUSIC",
    "Настраиваем оформление кабинета",
    "Готовим статистику и артистов"
  ];

  const save = async (body: Record<string, unknown>) => {
    const response = await fetch("/api/partner/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить.");
  };

  const finish = async () => {
    setError(null);
    setStep("loading");
    setTicked(0);
    const started = Date.now();
    try {
      await save({ brandName: label, wantsApi, releasesPerMonth: releases, artistsPerMonth: artists });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Не удалось сохранить.");
      setStep("survey");
      return;
    }
    // The checklist plays out even when the save is instant.
    for (let index = 1; index <= tasks.length; index += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, Math.max(0, started + index * 650 - Date.now())));
      setTicked(index);
    }
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    setStep("ready");
    router.refresh();
  };

  const skip = async () => {
    setOpen(false);
    await save({ skipped: true }).catch(() => undefined);
  };

  if (!mounted || !open) return null;

  const stepIndex = step === "hello" ? 0 : step === "label" ? 1 : step === "survey" ? 2 : 3;

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-[#07080f]/90 p-4 backdrop-blur-xl">
      <style>{`
        @keyframes pw-rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
        @keyframes pw-slide { from { opacity: 0; transform: translateX(16px); } to { opacity: 1; transform: none; } }
        @keyframes pw-pop { 0% { transform: scale(0.6); } 70% { transform: scale(1.08); } 100% { transform: scale(1); } }
        .pw-rise { animation: pw-rise 0.45s ease-out both; }
        .pw-slide { animation: pw-slide 0.3s ease-out both; }
        .pw-pop { animation: pw-pop 0.4s ease-out both; }
      `}</style>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(60% 50% at 20% 10%, ${accent}40, transparent 70%), radial-gradient(50% 45% at 90% 90%, ${accent}2e, transparent 70%)`
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Добро пожаловать"
        className="relative w-full max-w-[520px] overflow-hidden rounded-[32px] border border-white/[0.09] bg-[#0d0f1a]/95 p-6 text-white shadow-2xl sm:p-8"
      >
        {step !== "loading" && step !== "ready" ? (
          <div className="mb-7 flex items-center justify-between">
            <div className="flex gap-1.5">
              {[0, 1, 2].map((index) => (
                <span
                  key={index}
                  className="h-1.5 rounded-full transition-all duration-300"
                  style={{ width: index === stepIndex ? 28 : 10, background: index <= stepIndex ? accent : "rgba(255,255,255,0.15)" }}
                />
              ))}
            </div>
            <button type="button" onClick={skip} className="text-[12.5px] text-white/40 transition hover:text-white/70">
              Пропустить
            </button>
          </div>
        ) : null}

        {step === "hello" ? (
          <div className="pw-rise">
            <div className="mb-6 flex items-center gap-3">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- partner logo from storage
                <img src={logoUrl} alt="" className="h-14 w-14 rounded-2xl object-cover ring-1 ring-white/10" />
              ) : (
                <span className="grid h-14 w-14 place-items-center rounded-2xl" style={{ background: `${accent}33` }}>
                  <Sparkles className="h-6 w-6" style={{ color: accent }} />
                </span>
              )}
              <span className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[12px] font-semibold text-white/70">
                Партнёр ICECREAMMUSIC
              </span>
            </div>
            <h2 className="text-[30px] font-semibold leading-tight sm:text-[34px]">
              {hello}
              {firstName ? `, ${firstName}` : ""}!
            </h2>
            <p className="mt-3 text-[15.5px] leading-relaxed text-white/65">
              Добро пожаловать в партнёрский кабинет. Мы уже загружаем ваш профиль — уточните пару деталей, это займёт меньше минуты.
            </p>
            <button
              type="button"
              onClick={() => setStep("label")}
              className="mt-8 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white transition hover:brightness-110"
              style={{ background: accent, boxShadow: `0 14px 40px -14px ${accent}` }}
            >
              Начнём
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {step === "label" ? (
          <form
            className="pw-slide"
            onSubmit={(event) => {
              event.preventDefault();
              if (label.trim().length < 2) {
                setError("Как называется ваш лейбл?");
                return;
              }
              setError(null);
              setStep("survey");
            }}
          >
            <p className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: accent }}>
              Шаг 1 из 2
            </p>
            <h2 className="mt-1 text-[26px] font-semibold leading-tight">Как называется ваш лейбл?</h2>
            <p className="mt-2 text-[14.5px] text-white/60">Так его увидят артисты на вашем адресе и в кабинете. Поменять можно позже через менеджера.</p>
            <input
              autoFocus
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              maxLength={80}
              placeholder="Например, Night Shift Records"
              className="mt-6 h-14 w-full rounded-2xl border border-white/[0.12] bg-black/30 px-4 text-[18px] font-semibold text-white outline-none transition placeholder:font-normal placeholder:text-white/30 focus:border-white/30"
            />
            {error ? <p className="mt-2 text-[13px] text-rose-300">{error}</p> : null}
            <div className="mt-7 flex gap-2">
              <button
                type="button"
                onClick={() => setStep("hello")}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/[0.12] text-white/70 hover:text-white"
                aria-label="Назад"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <button
                type="submit"
                className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white transition hover:brightness-110"
                style={{ background: accent }}
              >
                Дальше
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        ) : null}

        {step === "survey" ? (
          <div className="pw-slide">
            <p className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: accent }}>
              Шаг 2 из 2
            </p>
            <h2 className="mt-1 text-[26px] font-semibold leading-tight">Пара вопросов о планах</h2>
            <p className="mt-2 text-[14.5px] text-white/60">Чтобы мы подготовили всё, что вам нужно.</p>

            <div className="mt-6 space-y-5">
              <div>
                <p className="mb-2 text-[14.5px] font-semibold text-white/90">Нужен API для вашего сайта?</p>
                <Choice options={ONBOARDING_API_OPTIONS} value={wantsApi} onChange={setWantsApi} accent={accent} />
              </div>
              <div>
                <p className="mb-2 text-[14.5px] font-semibold text-white/90">Сколько релизов планируете в месяц?</p>
                <Choice
                  options={ONBOARDING_RELEASE_OPTIONS.map((item) => ({ id: item, label: item }))}
                  value={releases}
                  onChange={setReleases}
                  accent={accent}
                />
              </div>
              <div>
                <p className="mb-2 text-[14.5px] font-semibold text-white/90">Сколько артистов будете выпускать в месяц?</p>
                <Choice
                  options={ONBOARDING_ARTIST_OPTIONS.map((item) => ({ id: item, label: item }))}
                  value={artists}
                  onChange={setArtists}
                  accent={accent}
                />
              </div>
            </div>
            {error ? <p className="mt-4 text-[13px] text-rose-300">{error}</p> : null}
            <div className="mt-7 flex gap-2">
              <button
                type="button"
                onClick={() => setStep("label")}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/[0.12] text-white/70 hover:text-white"
                aria-label="Назад"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={finish}
                className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white transition hover:brightness-110"
                style={{ background: accent }}
              >
                Готово
                <Check className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : null}

        {step === "loading" || step === "ready" ? (
          <div className="pw-rise py-2 text-center">
            <div className="relative mx-auto grid h-20 w-20 place-items-center">
              {step === "loading" ? (
                <Loader2 className="h-16 w-16 animate-spin" style={{ color: accent }} strokeWidth={1.5} />
              ) : (
                <span className="grid h-20 w-20 place-items-center rounded-full pw-pop" style={{ background: accent }}>
                  <Check className="h-10 w-10 text-white" strokeWidth={2.5} />
                </span>
              )}
            </div>
            <h2 className="mt-5 text-[24px] font-semibold">{step === "ready" ? "Ваш кабинет готов" : "Собираем ваш кабинет…"}</h2>
            <p className="mt-1 text-[14.5px] text-white/60">{shownLabel}</p>
            <ul className="mx-auto mt-6 max-w-[340px] space-y-2.5 text-left">
              {tasks.map((task, index) => {
                const done = index < ticked;
                const active = index === ticked && step === "loading";
                return (
                  <li key={task} className={cn("flex items-center gap-3 text-[14px] transition", done ? "text-white" : active ? "text-white/80" : "text-white/35")}>
                    <span
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-full border transition"
                      style={done ? { background: accent, borderColor: "transparent" } : { borderColor: "rgba(255,255,255,0.15)" }}
                    >
                      {done ? <Check className="h-3.5 w-3.5 text-white" /> : active ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    </span>
                    {task}
                  </li>
                );
              })}
            </ul>
            <div className="mx-auto mt-6 h-1.5 max-w-[340px] overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${(ticked / tasks.length) * 100}%`, background: accent }} />
            </div>
            {step === "ready" ? (
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="mt-7 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white transition hover:brightness-110 pw-rise"
                style={{ background: accent, boxShadow: `0 14px 40px -14px ${accent}` }}
              >
                Открыть кабинет
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
