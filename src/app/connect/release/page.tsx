"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Copy, Loader2, MessageCircle, Music2, UserRound } from "lucide-react";

import { AuthBackground } from "@/components/auth/auth-background";

type State = { login?: boolean; verified?: boolean; title?: string; releaseId?: string; code?: string; error?: string };

const steps = [
  { title: "Аккаунт", icon: UserRound },
  { title: "Подтверждение чата", icon: MessageCircle },
  { title: "Релиз", icon: Music2 }
];

const primary = "group inline-flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[15px] font-semibold text-black shadow-[0_8px_24px_-8px_rgba(255,255,255,0.4)] transition-all hover:bg-white/95 disabled:opacity-60";

export default function ConnectReleasePage() {
  const [state, setState] = useState<State>({});
  const [busy, setBusy] = useState(true);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);

  async function submit(action: "status" | "challenge" | "draft", secret?: string) {
    setBusy(true);
    try {
      const response = await fetch("/api/connect/release", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, secret })
      });
      const result: State = await response.json();
      if (result.login) return window.location.replace("/login?callbackUrl=%2Fconnect%2Frelease");
      if (action === "draft" && result.releaseId) return window.location.assign(`/dashboard/releases/${result.releaseId}/edit?quick=1`);
      setState(previous => result.verified === false && !result.code ? { ...result, code: previous.code } : result);
      if (action === "challenge") setCopied(false);
    } catch {
      setState({ error: "Не удалось связаться с сайтом. Откройте приглашение ещё раз." });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const secret = window.location.hash.slice(1);
    window.history.replaceState(window.history.state, "", "/connect/release");
    void submit("status", secret || undefined);
  }, []);

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  // Signed in by the time anything is shown: the first step is always done.
  const current = state.verified ? 2 : 1;
  const loading = !state.error && state.verified === undefined;

  return (
    <div className="relative isolate min-h-[100dvh] w-full overflow-x-hidden text-white">
      <AuthBackground />
      <main className="relative flex min-h-[100dvh] items-start justify-center px-4 py-10 sm:px-6 sm:py-12 md:items-center">
        <div className="w-full max-w-[560px]">
          <div className="mb-10 flex justify-center">
            <Link href="/" className="flex items-center">
              <Image src="/brand/logo.png" alt="ICECREAMMUSIC" width={317} height={400} priority className="h-12 w-auto object-contain" />
            </Link>
          </div>

          <h1 className="text-center text-[40px] font-semibold leading-[1.05] tracking-tight sm:text-[48px]">Выпустить мой трек</h1>
          <p className="mx-auto mt-4 max-w-[440px] text-center text-[15px] leading-relaxed text-white/55">
            Трек от студии готов. Осталось три шага, и он отправится на 150+ площадок вместе с ICECREAMMUSIC.
          </p>

          {!state.error && (
            <ol className="mt-10 grid grid-cols-3 gap-2" aria-label="Шаги">
              {steps.map((step, index) => {
                const done = index < current;
                const active = index === current && !loading;
                const Icon = done ? Check : step.icon;
                return (
                  <li key={step.title} className="flex flex-col items-center gap-2 text-center" aria-current={active ? "step" : undefined}>
                    <span className={`flex h-11 w-11 items-center justify-center rounded-2xl border transition-colors ${
                      done ? "border-[#ad99ff]/40 bg-[#ad99ff]/20 text-[#d6ccff]"
                        : active ? "border-[#ad99ff] bg-[#ad99ff] text-[#19142d] shadow-[0_8px_28px_-8px_rgba(173,153,255,0.7)]"
                          : "border-white/10 bg-white/[0.04] text-white/40"}`}>
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className={`text-[12px] leading-tight sm:text-[13px] ${active ? "font-semibold text-white" : done ? "text-white/70" : "text-white/40"}`}>
                      {step.title}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}

          <section className="mt-8 rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur-xl sm:p-8" aria-live="polite">
            {state.error ? (
              <div className="space-y-4">
                <p role="alert" className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-[14px] text-red-200">{state.error}</p>
                <p className="text-[14px] leading-relaxed text-white/55">Вернитесь в чат со студией и нажмите «Выпустить мой трек» ещё раз или попросите новое приглашение.</p>
              </div>
            ) : loading ? (
              <p className="flex items-center justify-center gap-2 py-6 text-[15px] text-white/60">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Проверяем приглашение…
              </p>
            ) : state.verified ? (
              <div className="space-y-5">
                <div>
                  <p className="text-[12px] font-medium uppercase tracking-[0.16em] text-[#c3b4ff]">Заказ привязан</p>
                  <p className="mt-2 break-words text-[20px] font-semibold leading-snug">«{state.title}»</p>
                </div>
                <ul className="space-y-3 text-[14px] leading-relaxed text-white/70">
                  <li className="flex gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ad99ff]" aria-hidden />Утверждённый мастер в WAV или FLAC сам окажется в релизе. Если студия прислала его ссылкой, скачайте файл из переписки и загрузите в черновик.</li>
                  <li className="flex gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ad99ff]" aria-hidden />Дальше короткая форма: обложка, исполнитель, авторы и дата релиза.</li>
                  <li className="flex gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ad99ff]" aria-hidden />На модерацию релиз отправляете вы сами, когда всё готово.</li>
                </ul>
                <button className={primary} disabled={busy} onClick={() => submit("draft")}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <>
                    {state.releaseId ? "Открыть релиз" : "Создать черновик релиза"}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </>}
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                <div>
                  <p className="text-[18px] font-semibold">Подтвердите, что это ваш чат</p>
                  <p className="mt-2 text-[14px] leading-relaxed text-white/60">
                    Так мы привяжем заказ к вашему аккаунту и никто другой не сможет выпустить ваш трек.
                  </p>
                </div>
                {state.code ? <>
                  <ol className="space-y-2 text-[14px] leading-relaxed text-white/70">
                    <li><span className="font-semibold text-white">1.</span> Скопируйте код.</li>
                    <li><span className="font-semibold text-white">2.</span> Отправьте его в тот же чат, откуда пришло приглашение.</li>
                    <li><span className="font-semibold text-white">3.</span> Вернитесь сюда и нажмите «Проверить».</li>
                  </ol>
                  <button type="button" onClick={() => copy(state.code!)}
                    className="flex w-full items-center gap-3 rounded-2xl border border-[#ad99ff]/30 bg-black/30 px-4 py-3.5 text-left transition-colors hover:border-[#ad99ff]/60">
                    <code className="min-w-0 flex-1 select-all break-all font-mono text-[14px] text-[#d6ccff]">{state.code}</code>
                    <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-white/60">
                      {copied ? <><Check className="h-4 w-4 text-emerald-300" aria-hidden />Скопировано</> : <><Copy className="h-4 w-4" aria-hidden />Копировать</>}
                    </span>
                  </button>
                  <p className="text-[12.5px] text-white/45">Код действует 10 минут. Никогда не отправляйте коды, которые вам прислали другие люди.</p>
                  <button className={primary} disabled={busy} onClick={() => submit("status")}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <>Проверить<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden /></>}
                  </button>
                  <button className="mx-auto block text-[13.5px] text-white/55 underline-offset-4 transition-colors hover:text-white hover:underline disabled:opacity-50"
                    disabled={busy} onClick={() => submit("challenge")}>Получить новый код</button>
                </> : (
                  <button className={primary} disabled={busy} onClick={() => submit("challenge")}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <>Получить код<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden /></>}
                  </button>
                )}
              </div>
            )}
          </section>

          <p className="mt-8 text-center text-[13px] text-white/40">ICECREAMMUSIC · дистрибуция музыки на 150+ площадок</p>
        </div>
      </main>
    </div>
  );
}
