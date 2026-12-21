"use client";

import * as React from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import { Bot, Check, KeyRound, Send } from "lucide-react";

const EASE = [0.23, 1, 0.32, 1] as const;
const STAGE_MS = 2800;

const STEPS = [
  { title: "Нажмите «Создать бота студии»", text: "В кабинете партнёра, в разделе Telegram. Токены и @BotFather не нужны." },
  { title: "Подтвердите имя и адрес", text: "Наш бот предложит название и адрес — вы просто подтверждаете в Telegram." },
  { title: "Бот готов", text: "Описание студии ставится само, аватар загрузите из кабинета. Откройте бота один раз — и он подключён." },
  { title: "Принимайте заявки", text: "Клиенты пишут вашему боту, всё падает в кабинет, а ответы уходят от имени бота." },
];

/* The real VK connection, as the cabinet walks you through it */
const VK_STEPS = [
  { title: "Включите сообщения сообщества", text: "В своём сообществе: Управление → Сообщения → «Сообщения сообщества»." },
  {
    title: "Создайте ключ доступа",
    text: "Работа с API → Ключи доступа → «Создать ключ» с галочкой «Сообщения сообщества». Ключ вставьте в кабинет.",
  },
  {
    title: "Вставьте адрес и секретный ключ",
    text: "Секретный ключ мы придумаем за вас. Адрес сервера из кабинета вставьте в Callback API и нажмите «Подтвердить».",
  },
  { title: "Отвечайте из кабинета", text: "Клиенты пишут сообществу, сообщения падают в кабинет, а ответ уходит от имени сообщества." },
];

const MODES = {
  telegram: { label: "Telegram", title: "Бот студии в Telegram — за минуту", steps: STEPS },
  vk: { label: "ВКонтакте", title: "Сообщество ВКонтакте — за пять минут", steps: VK_STEPS },
} as const;
type Mode = keyof typeof MODES;

const press = (delay: number) => ({ animate: { scale: [1, 1, 0.95, 1] }, transition: { duration: 0.5, times: [0, 0.6, 0.8, 1], delay } });

function VkAdmin({ active, children }: { active: string; children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col bg-[#19191a]">
      <div className="flex items-center gap-2.5 border-b border-white/[0.06] bg-[#222222] px-4 py-2.5">
        {/* eslint-disable-next-line @next/next/no-img-element -- static avatar */}
        <img src="/partners/northline-logo.jpg" alt="" className="size-8 rounded-full object-cover" />
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold text-[#e1e3e6]">Northline Studio</p>
          <p className="text-[11.5px] text-[#828282]">Управление сообществом</p>
        </div>
      </div>
      <div className="flex gap-1.5 overflow-hidden border-b border-white/[0.06] px-3 py-2 text-[12px]">
        {["Настройки", "Сообщения", "Работа с API"].map((x) => (
          <span
            key={x}
            className={`shrink-0 rounded-lg px-2.5 py-1 ${x === active ? "bg-white/[0.1] font-semibold text-[#e1e3e6]" : "text-[#828282]"}`}
          >
            {x}
          </span>
        ))}
      </div>
      <div className="flex flex-1 flex-col justify-center gap-3 p-4">{children}</div>
    </div>
  );
}

function VkScreen({ stage }: { stage: number }) {
  if (stage === 0)
    return (
      <VkAdmin active="Сообщения">
        <div className="rounded-2xl bg-[#232324] p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[14.5px] font-semibold text-[#e1e3e6]">Сообщения сообщества</p>
              <p className="mt-0.5 text-[12.5px] text-[#828282]">Люди смогут писать сообществу</p>
            </div>
            <motion.span
              initial={{ backgroundColor: "rgba(255,255,255,0.15)" }}
              animate={{ backgroundColor: "#0077ff" }}
              transition={{ duration: 0.25, delay: 1.4 }}
              className="relative h-6 w-10 shrink-0 rounded-full"
            >
              <motion.span
                initial={{ x: 2 }}
                animate={{ x: 18 }}
                transition={{ duration: 0.25, ease: EASE, delay: 1.4 }}
                className="absolute top-[2px] size-5 rounded-full bg-white"
              />
            </motion.span>
          </div>
        </div>
      </VkAdmin>
    );
  if (stage === 1)
    return (
      <VkAdmin active="Работа с API">
        <div className="rounded-2xl bg-[#232324] p-4">
          <p className="text-[14.5px] font-semibold text-[#e1e3e6]">Создание ключа доступа</p>
          {["Управление сообществом", "Сообщения сообщества", "Фотографии"].map((x) => {
            const on = x === "Сообщения сообщества";
            return (
              <p key={x} className="mt-2.5 flex items-center gap-2.5 text-[13px] text-[#e1e3e6]">
                <motion.span
                  initial={{ backgroundColor: "rgba(255,255,255,0)" }}
                  animate={{ backgroundColor: on ? "#0077ff" : "rgba(255,255,255,0)" }}
                  transition={{ duration: 0.2, delay: 0.9 }}
                  className="grid size-[18px] place-items-center rounded-[5px] border border-white/25"
                >
                  {on ? (
                    <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }}>
                      <Check className="size-3" strokeWidth={3} />
                    </motion.span>
                  ) : null}
                </motion.span>
                {x}
              </p>
            );
          })}
          <motion.span
            {...press(1.5)}
            className="mt-4 flex h-9 items-center justify-center rounded-lg bg-[#0077ff] text-[13.5px] font-semibold text-white"
          >
            Создать
          </motion.span>
        </div>
        <motion.p
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE, delay: 2 }}
          className="flex items-center gap-2 rounded-xl bg-white/[0.05] px-3 py-2 font-mono text-[12px] text-[#e1e3e6]"
        >
          <KeyRound className="size-3.5 shrink-0 text-[#0077ff]" /> vk1.a.Xr7…Qp2{" "}
          <span className="ml-auto font-sans text-[11px] text-[#828282]">скопировано</span>
        </motion.p>
      </VkAdmin>
    );
  if (stage === 2)
    return (
      <VkAdmin active="Работа с API">
        <div className="rounded-2xl bg-[#232324] p-4">
          <p className="text-[14.5px] font-semibold text-[#e1e3e6]">Callback API</p>
          <p className="mt-3 text-[11.5px] text-[#828282]">Адрес</p>
          <p className="mt-1 truncate rounded-lg bg-white/[0.06] px-2.5 py-1.5 font-mono text-[11.5px] text-[#e1e3e6]">
            https://icecreammusic.net/api/connect/hook/…
          </p>
          <p className="mt-2.5 text-[11.5px] text-[#828282]">Секретный ключ</p>
          <p className="mt-1 rounded-lg bg-white/[0.06] px-2.5 py-1.5 font-mono text-[11.5px] text-[#e1e3e6]">n8Fq2vLx…</p>
          <motion.span
            {...press(1.2)}
            className="mt-4 flex h-9 items-center justify-center rounded-lg bg-[#0077ff] text-[13.5px] font-semibold text-white"
          >
            Подтвердить
          </motion.span>
        </div>
        <motion.p
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE, delay: 1.7 }}
          className="flex items-center gap-2 text-[13px] text-emerald-300"
        >
          <Check className="size-4" strokeWidth={3} /> Сервер подтверждён
        </motion.p>
      </VkAdmin>
    );
  return (
    <div className="flex h-full flex-col justify-center gap-2.5 p-5">
      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/35">Кабинет · ВКонтакте</p>
      <div className="rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.06] p-4">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- static avatar */}
          <img src="/partners/northline-logo.jpg" alt="" className="size-10 rounded-full object-cover" />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold">Northline Studio</p>
            <p className="text-[13px] text-emerald-300">Сообщество подключено</p>
          </div>
        </div>
      </div>
      {["Запись на студию", "Сведение трека", "Покупка бита"].map((x, i) => (
        <motion.div
          key={x}
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE, delay: 0.3 + i * 0.35 }}
          className="flex items-center gap-2.5 rounded-xl bg-white/[0.04] px-3 py-2 text-[13.5px]"
        >
          <span className="grid size-5 place-items-center rounded-full bg-[#0077ff] text-[8px] font-bold text-white">VK</span>
          Новое сообщение · {x}
        </motion.div>
      ))}
    </div>
  );
}

function Screen({ stage }: { stage: number }) {
  if (stage === 0)
    return (
      <div className="flex h-full flex-col justify-center gap-4 p-5">
        <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/35">Кабинет · Telegram</p>
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-full bg-[#2AABEE]/15 text-[#2AABEE]">
              <Bot className="size-5" />
            </span>
            <div>
              <p className="text-[15px] font-semibold">Бот студии</p>
              <p className="text-[13px] text-white/45">Не подключён</p>
            </div>
          </div>
          <motion.span
            initial={{ scale: 1 }}
            animate={{ scale: [1, 1, 0.95, 1] }}
            transition={{ duration: 0.5, times: [0, 0.6, 0.8, 1], delay: 1.4 }}
            className="mt-4 flex h-11 items-center justify-center rounded-full bg-[#7b61ff] text-[14px] font-semibold text-white"
          >
            Создать бота студии
          </motion.span>
        </div>
      </div>
    );
  if (stage === 1)
    return (
      <div className="flex h-full flex-col bg-[#0e1621]">
        <div className="flex items-center gap-3 bg-[#17212b] px-4 py-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element -- static logo */}
          <img src="/brand/logo.png" alt="" className="size-9 rounded-full bg-white/5 object-contain p-1" />
          <div>
            <p className="text-[14.5px] font-semibold">ICECREAMMUSIC</p>
            <p className="text-[12px] text-[#6c7883]">бот</p>
          </div>
        </div>
        <div className="flex flex-1 flex-col justify-end gap-2 p-3">
          <div className="max-w-[88%] self-start rounded-[16px] rounded-bl-[4px] bg-[#182533] px-3 py-2 text-[13.5px] leading-snug">
            Создадим бота для Northline Studio. Подтвердите имя и адрес 👇
          </div>
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.45, ease: EASE, delay: 0.5 }}
            className="rounded-2xl bg-[#17212b] p-3.5"
          >
            <p className="text-[12px] text-[#6c7883]">Новый бот</p>
            <p className="mt-1 text-[15px] font-semibold">Northline Studio</p>
            <p className="text-[13px] text-[#5aa7e8]">@northline_studio_bot</p>
            <motion.span
              animate={{ scale: [1, 1, 0.95, 1] }}
              transition={{ duration: 0.5, times: [0, 0.6, 0.8, 1], delay: 1.6 }}
              className="mt-3 flex h-10 items-center justify-center rounded-xl bg-[#5aa7e8] text-[14px] font-semibold text-white"
            >
              Создать
            </motion.span>
          </motion.div>
        </div>
      </div>
    );
  if (stage === 2)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-5 text-center">
        <motion.span
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.4, ease: EASE }}
          className="relative"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- static avatar */}
          <img src="/partners/northline-logo.jpg" alt="" className="size-20 rounded-full object-cover" />
          <span className="absolute -bottom-1 -right-1 grid size-7 place-items-center rounded-full bg-emerald-400 text-[#0a0b12] ring-4 ring-[#111219]">
            <Check className="size-4" strokeWidth={3} />
          </span>
        </motion.span>
        <p className="text-[17px] font-semibold">Northline Studio</p>
        <p className="-mt-2 text-[13.5px] text-[#5aa7e8]">@northline_studio_bot</p>
        <p className="max-w-[240px] text-[13px] text-white/45">Описание студии уже стоит</p>
      </div>
    );
  return (
    <div className="flex h-full flex-col justify-center gap-2.5 p-5">
      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/35">Кабинет · Telegram</p>
      <div className="rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.06] p-4">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- static avatar */}
          <img src="/partners/northline-logo.jpg" alt="" className="size-10 rounded-full object-cover" />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold">@northline_studio_bot</p>
            <p className="text-[13px] text-emerald-300">Подключён</p>
          </div>
        </div>
      </div>
      {["Запись на студию", "Сведение трека", "Мастеринг EP"].map((s, i) => (
        <motion.div
          key={s}
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE, delay: 0.3 + i * 0.35 }}
          className="flex items-center gap-2.5 rounded-xl bg-white/[0.04] px-3 py-2 text-[13.5px]"
        >
          <span className="grid size-5 place-items-center rounded-full bg-[#2AABEE] text-white">
            <Send className="size-2.5" />
          </span>
          Новая заявка · {s}
        </motion.div>
      ))}
    </div>
  );
}

/** «Создать бота студии»: the four steps from the cabinet button to the first requests, with captions. */
export function PartnerBotSetup() {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const reduce = useReducedMotion();
  const [stage, setStage] = React.useState(0);
  const [tick, setTick] = React.useState(0);
  const [mode, setMode] = React.useState<Mode>("telegram");
  const steps = MODES[mode].steps;

  React.useEffect(() => {
    if (!inView || reduce) return;
    const id = window.setTimeout(() => setStage((s) => (s + 1) % steps.length), STAGE_MS);
    return () => window.clearTimeout(id);
  }, [inView, reduce, stage, tick, steps.length]);

  const pick = (i: number) => {
    setStage(i);
    setTick((x) => x + 1);
  };

  return (
    <div
      ref={ref}
      className="grid items-center gap-8 rounded-[32px] border border-white/[0.08] bg-[linear-gradient(180deg,#12131c,#0b0c13)] p-5 sm:p-8 md:grid-cols-[minmax(0,1fr)_340px] md:gap-12 lg:p-10"
    >
      <div>
        <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#a78bfa]">Свой бот через нас</p>
        <h3 className="mt-3 text-[26px] font-bold leading-[1.1] tracking-[-0.03em] sm:text-[32px]">{MODES[mode].title}</h3>
        <div role="tablist" aria-label="Канал" className="mt-5 inline-flex rounded-full border border-white/[0.08] bg-white/[0.03] p-1">
          {(Object.keys(MODES) as Mode[]).map((key) => {
            const on = key === mode;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setMode(key);
                  pick(0);
                }}
                className={`relative rounded-full px-4 py-1.5 text-[13.5px] font-semibold transition-colors duration-200 active:scale-[0.97] ${on ? "text-[#0a0b12]" : "text-white/60 [@media(hover:hover)]:hover:text-white"}`}
              >
                {on ? (
                  <motion.span
                    layoutId="bot-setup-mode"
                    transition={{ duration: 0.3, ease: EASE }}
                    className="absolute inset-0 rounded-full bg-white"
                  />
                ) : null}
                <span className="relative">{MODES[key].label}</span>
              </button>
            );
          })}
        </div>
        <ol className="mt-5 space-y-1">
          {steps.map((step, i) => {
            const on = i === stage;
            return (
              <li key={step.title}>
                <button
                  type="button"
                  onClick={() => pick(i)}
                  className={`flex w-full gap-4 rounded-2xl px-3 py-3 text-left transition-colors duration-200 ${on ? "bg-white/[0.05]" : "[@media(hover:hover)]:hover:bg-white/[0.025]"}`}
                >
                  <span
                    className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-bold transition-colors duration-200 ${
                      on ? "bg-[#7b61ff] text-white" : "bg-white/[0.06] text-white/45"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span>
                    <span
                      className={`block text-[16px] font-semibold transition-colors duration-200 ${on ? "text-white" : "text-white/55"}`}
                    >
                      {step.title}
                    </span>
                    <span
                      className={`grid transition-[grid-template-rows,opacity] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)] ${on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
                    >
                      <span className="overflow-hidden">
                        <span className="block pt-1 text-[14.5px] font-normal leading-relaxed text-white/55">{step.text}</span>
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="relative mx-auto h-[380px] w-full max-w-[340px] overflow-hidden rounded-[30px] border border-white/[0.1] bg-[#111219] shadow-[0_40px_80px_-40px_rgba(123,97,255,0.45)]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${mode}${stage}`}
            initial={{ opacity: 0, filter: "blur(4px)", y: 8 }}
            animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
            exit={{ opacity: 0, filter: "blur(4px)", y: -8 }}
            transition={{ duration: 0.25, ease: EASE }}
            className="absolute inset-0"
          >
            {mode === "vk" ? <VkScreen stage={stage} /> : <Screen stage={stage} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
