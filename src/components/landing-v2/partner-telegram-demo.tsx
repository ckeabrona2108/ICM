"use client";

import * as React from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import {
  ArrowUpRight,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  Clock,
  FileArchive,
  FileAudio,
  FileText,
  Globe,
  Lock,
  Mic,
  Paperclip,
  Pause,
  Play,
  PlusCircle,
  Rocket,
  Send,
  Smile,
  Music2,
  X,
} from "lucide-react";

const EASE = [0.23, 1, 0.32, 1] as const;

/*
 * One story on a single timeline (ms): the client books the studio through its Telegram bot, sends
 * the stems, approves the master in the chat and releases the track from the same chat.
 */
const T = {
  // 1. Booking
  tapShowcase: 800,
  bookingOpen: 1100,
  pickDay: 2000,
  pickSlot: 2700,
  book: 3400,
  booked: 3800,
  bookingClose: 4500,
  bookingArrive: 4700,
  confirm: 6100,
  confirmed: 6300,
  confirmMsg: 6700,
  // 2. Mixing
  chapter2: 8500,
  // the client first says what they want, then sends the stems
  askMix: 8700,
  askMixArrive: 9000,
  stems: 9300,
  stemsArrive: 9600,
  master: 10900,
  sendMaster: 11800,
  masterMsg: 12300,
  approve: 13700,
  approved: 14000,
  offerMsg: 14800,
  // 3. Release through the studio: the client sends the data, the studio makes the release
  chapter3: 17000,
  tapRelease: 17600,
  formOpen: 17900,
  fioFrom: 18500,
  fioTo: 19500,
  dateFrom: 19700,
  dateTo: 20600,
  pickFile: 21000,
  lyricsFrom: 21400,
  lyricsTo: 23200,
  submit: 23600,
  sent: 24000,
  formClose: 24800,
  studioArrive: 24900,
  createRelease: 26300,
  releaseArrive: 26600,
  releaseMsg: 27100,
  // 4. Mastering an EP: request from the showcase, then the stems in the chat
  chapter4: 29500,
  tapServices: 30300,
  servicesOpen: 30600,
  pickMaster: 31400,
  sendOrder: 32400,
  orderSent: 32800,
  servicesClose: 33500,
  orderArrive: 33600,
  orderMsg: 34000,
  stemsEp: 35000,
  stemsAttach: 35500,
  takeOrder: 36800,
  orderTaken: 37000,
  // 5. Beats: licence picked on the showcase, paid to the studio, files sent by the bot
  chapter5: 38500,
  tapBeats: 39300,
  beatsOpen: 39600,
  pickBeat: 40500,
  pickLicence: 41400,
  buy: 42300,
  bought: 42700,
  beatsClose: 43500,
  saleArrive: 43600,
  beatAsk: 43800,
  clientPaid: 44900,
  paid: 46100,
  delivered: 46300,
  beatMsg: 46700,
  fadeOut: 50500,
  total: 51100,
};

export const PARTNER_STORY_CHAPTERS = [
  { at: 0, title: "Запись на студию", text: "Клиент записывается сам — запись появляется в диалоге с ним." },
  {
    at: T.chapter2,
    title: "Сведение",
    text: "Дорожки и мастер — в одной переписке, клиент подтверждает результат прямо в чате.",
  },
  { at: T.chapter3, title: "Выпуск", text: "Клиент выбирает выпуск через студию и присылает данные, вы создаёте релиз в один клик." },
  {
    at: T.chapter4,
    title: "Мастеринг",
    text: "Заявка со страницы студии, стемсы клиент присылает в чат — они прикрепляются к заявке.",
  },
  {
    at: T.chapter5,
    title: "Биты",
    text: "Клиент покупает лицензию, вы отмечаете оплату — бот сам отправляет файлы.",
  },
];

const BEATS = [
  { title: "Midnight", meta: "140 BPM · Am · trap", cover: "/partners/beat-cover-1.webp", price: "от 1 200 ₽" },
  { title: "Разлом", meta: "92 BPM · Fm · lo-fi", cover: "/partners/beat-cover-2.webp", price: "от 1 500 ₽" },
];
const LICENCES = [
  { title: "MP3", price: "1 200 ₽" },
  { title: "WAV", price: "2 000 ₽" },
  { title: "Эксклюзив", price: "15 000 ₽" },
];

const RELEASE_DATE = "10 января 2027";

type Channel = "telegram" | "vk" | "site";
/* How the client's side looks in each channel; the cabinet stays the same */
const CHANNELS: Record<
  Channel,
  { label: string; vars: React.CSSProperties; subtitle: string; input: string; via: string; badge: string; radius: string }
> = {
  telegram: {
    label: "Telegram",
    subtitle: "бот студии",
    input: "Сообщение",
    via: "Telegram, через бота студии",
    badge: "#2AABEE",
    radius: "rounded-[26px]",
    vars: {
      "--c-bg": "#0e1621",
      "--c-head": "#17212b",
      "--c-in": "#182533",
      "--c-out": "#2b5278",
      "--c-btn": "rgba(43,82,120,0.6)",
      "--c-accent": "#5aa7e8",
      "--c-muted": "#6c7883",
      "--c-meta": "#7eb6e6",
      "--c-sheet": "#101119",
    } as React.CSSProperties,
  },
  vk: {
    label: "ВКонтакте",
    subtitle: "сообщество студии · онлайн",
    input: "Напишите сообщение…",
    via: "ВКонтакте, через сообщество студии",
    badge: "#0077FF",
    radius: "rounded-[26px]",
    vars: {
      "--c-bg": "#141414",
      "--c-head": "#222222",
      "--c-in": "#2c2d2e",
      "--c-out": "#2a4a73",
      "--c-btn": "#2c2d2e",
      "--c-accent": "#0077ff",
      "--c-muted": "#828282",
      "--c-meta": "#9fbbe0",
      "--c-sheet": "#19191a",
    } as React.CSSProperties,
  },
  site: {
    label: "Сайт студии",
    subtitle: "northline.icecreammusic.net",
    input: "Написать студии…",
    via: "с сайта студии, дальше в Telegram",
    badge: "#7b61ff",
    radius: "rounded-[18px]",
    vars: {
      "--c-bg": "#0b0c12",
      "--c-head": "#15161f",
      "--c-in": "#1c1d29",
      "--c-out": "#4b3bb0",
      "--c-btn": "rgba(123,97,255,0.16)",
      "--c-accent": "#7b61ff",
      "--c-muted": "#7c7f93",
      "--c-meta": "#cfc6ff",
      "--c-sheet": "#101119",
    } as React.CSSProperties,
  },
};
const ChannelContext = React.createContext<Channel>("telegram");

type Who = "client" | "you" | "bot";
/* What is happening right now, said in plain words under the demo */
const CAPTIONS: { at: number; who: Who; text: string; vk?: string; site?: string }[] = [
  {
    at: 0,
    who: "client",
    text: "Клиент пишет боту студии в Telegram и открывает витрину",
    vk: "Клиент пишет сообществу студии ВКонтакте, нажимает «Начать» и открывает витрину",
    site: "Клиент заходит на сайт студии и нажимает «Записаться на студию»",
  },
  {
    at: T.bookingOpen,
    who: "client",
    text: "На странице студии выбирает день и свободное окно и записывается",
    site: "Выбирает день и окно и оставляет Telegram для связи",
  },
  { at: T.bookingArrive, who: "you", text: "Запись сразу появляется у вас в кабинете: кто, когда и на сколько" },
  {
    at: T.confirm,
    who: "you",
    text: "Вы подтверждаете запись — клиент сразу получает ответ",
    site: "Вы подтверждаете запись — ответ приходит клиенту в Telegram",
  },
  {
    at: T.chapter2,
    who: "client",
    text: "После записи клиент пишет «Хочу свести трек» и присылает дорожки — они ложатся в проект",
    site: "Дальше клиент пишет студии в Telegram: «Хочу свести трек» — и присылает дорожки",
  },
  { at: T.master, who: "you", text: "Вы загружаете мастер и отправляете его клиенту на согласование" },
  {
    at: T.masterMsg,
    who: "client",
    text: "Клиент слушает мастер прямо в чате и нажимает «Подтвердить результат»",
    vk: "Клиент слушает мастер в сообщениях сообщества и нажимает «Подтвердить результат»",
  },
  { at: T.offerMsg, who: "bot", text: "Бот предлагает выпустить готовый трек на 150+ площадках" },
  { at: T.tapRelease, who: "client", text: "Клиент нажимает «Выпустить через Northline Studio»" },
  { at: T.fioFrom, who: "client", text: "Указывает ФИО, название и дату выхода — согласованный мастер уже выбран" },
  { at: T.lyricsFrom, who: "client", text: "Вставляет текст песни — он пойдёт в караоке на площадках" },
  { at: T.studioArrive, who: "you", text: "Данные приходят вам в диалог — вы в один клик создаёте релиз" },
  { at: T.releaseArrive, who: "you", text: "Релиз уходит на модерацию, клиент видит это в чате" },
  {
    at: T.chapter4,
    who: "client",
    text: "Другой клиент открывает витрину и выбирает «Мастеринг EP»",
    vk: "Другой клиент открывает витрину из сообщества и выбирает «Мастеринг EP»",
    site: "Другой клиент оставляет заявку на сайте и выбирает связь через Telegram",
  },
  {
    at: T.orderArrive,
    who: "bot",
    text: "Заявка приходит вам, а бот просит клиента прислать стемсы",
    site: "Заявка приходит вам, а бот студии в Telegram просит прислать стемсы",
  },
  { at: T.stemsEp, who: "client", text: "Клиент присылает стемсы в чат — они прикрепляются к заявке" },
  { at: T.takeOrder, who: "you", text: "Вы берёте заявку в работу, клиент сразу видит это в чате" },
  {
    at: T.chapter5,
    who: "client",
    text: "Ещё один клиент открывает витрину, раздел с битами",
    site: "Ещё один клиент слушает биты на сайте студии",
  },
  {
    at: T.pickBeat,
    who: "client",
    text: "Слушает бит, выбирает лицензию и оформляет покупку",
    site: "Слушает бит, выбирает лицензию и оставляет Telegram для связи",
  },
  { at: T.saleArrive, who: "you", text: "Вам приходит покупка: бит, лицензия и сумма" },
  { at: T.beatAsk, who: "you", text: "Вы присылаете реквизиты — клиент платит напрямую вам" },
  { at: T.paid, who: "you", text: "Вы отмечаете оплату — бот сам отправляет файлы и PDF-лицензию" },
];
const WHO: Record<Who, { label: string; className: string }> = {
  client: { label: "Клиент", className: "bg-[#2AABEE]/15 text-[#7cc8f5]" },
  you: { label: "Вы", className: "bg-[#7b61ff]/20 text-[#d6cbff]" },
  bot: { label: "Бот студии", className: "bg-white/[0.08] text-white/70" },
};

function useLoop(ref: React.RefObject<HTMLElement>) {
  const inView = useInView(ref, { amount: 0.3 });
  const reduce = useReducedMotion();
  const [elapsed, setElapsed] = React.useState(0);
  const startRef = React.useRef(0);
  React.useEffect(() => {
    if (reduce) {
      setElapsed(T.releaseMsg + 600);
      return;
    }
    if (!inView) return;
    startRef.current = performance.now() - elapsed;
    const id = window.setInterval(() => setElapsed(performance.now() - startRef.current), 50);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resume from the last moment
  }, [inView, reduce]);
  const jump = (ms: number) => {
    startRef.current = performance.now() - ms;
    setElapsed(ms);
  };
  return { t: elapsed % T.total, jump };
}

const tapped = (t: number, at: number) => t >= at && t < at + 220;

function Tap({ at, t, className, children }: { at: number; t: number; className: string; children: React.ReactNode }) {
  return (
    <span className={`transition-transform duration-150 ${tapped(t, at) ? "scale-[0.95]" : "scale-100"} ${className}`}>{children}</span>
  );
}

const pop = {
  initial: { opacity: 0, y: 10, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  transition: { duration: 0.35, ease: EASE },
};

function Bubble({ own, time, children, buttons }: { own?: boolean; time: string; children: React.ReactNode; buttons?: React.ReactNode }) {
  return (
    <motion.div {...pop} className={`flex max-w-[90%] flex-col gap-1 ${own ? "self-end" : "self-start"}`}>
      <div
        className={`rounded-[16px] px-3 pb-1.5 pt-2 text-[13.5px] leading-snug text-white ${own ? "rounded-br-[4px] bg-[var(--c-out)]" : "rounded-bl-[4px] bg-[var(--c-in)]"}`}
      >
        {children}
        <span className={`float-right ml-2 mt-1.5 text-[11px] ${own ? "text-[var(--c-meta)]" : "text-white/40"}`}>{time}</span>
      </div>
      {buttons}
    </motion.div>
  );
}

function BotButton({ label, at, t }: { label: string; at?: number; t: number }) {
  return (
    <Tap at={at ?? -1} t={t} className="block rounded-[10px] bg-[var(--c-btn)] px-2 py-2 text-center text-[12.5px] font-medium text-white">
      {label}
    </Tap>
  );
}

/** The sheet Telegram slides up over the chat for a page the bot opens. */
function Sheet({ title, host, children }: { title: string; host: string; children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      exit={{ y: "100%" }}
      transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
      className="absolute inset-x-0 bottom-0 top-10 z-10 flex flex-col overflow-hidden rounded-t-[18px] bg-[var(--c-sheet)] shadow-[0_-20px_40px_-10px_rgba(0,0,0,0.7)]"
    >
      <div className="flex items-center gap-2 border-b border-white/[0.06] bg-[var(--c-head)] px-3 py-2.5">
        <X className="size-4 text-[var(--c-muted)]" />
        <div className="min-w-0 flex-1 text-center">
          <p className="text-[13.5px] font-semibold leading-tight">{title}</p>
          <p className="text-[11px] text-[var(--c-muted)]">{host}</p>
        </div>
        <span className="size-4" />
      </div>
      <div className="relative flex-1 p-3">{children}</div>
    </motion.div>
  );
}

function Done({ title, text }: { title: string; text: string }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25 }}
      className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--c-sheet)] px-4 text-center"
    >
      <motion.span
        initial={{ scale: 0.7 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.4, ease: EASE }}
        className="grid size-14 place-items-center rounded-full bg-emerald-400/15 text-emerald-300"
      >
        <Check className="size-7" strokeWidth={2.5} />
      </motion.span>
      <p className="text-[15px] font-semibold">{title}</p>
      <p className="text-[12.5px] text-white/50">{text}</p>
    </motion.div>
  );
}

function BookingSheet({ t }: { t: number }) {
  const after = (ms: number) => t >= ms;
  const days = [
    { label: "Пт", date: "26" },
    { label: "Сб", date: "27" },
    { label: "Вс", date: "28" },
    { label: "Пн", date: "29" },
  ];
  const slots = ["11:00–13:00", "14:00–17:00", "18:00–20:00", "20:00–22:00"];
  return (
    <Sheet title="Northline Studio · запись" host="northline.icecreammusic.net/studio">
      <p className="text-[15px] font-semibold">Запись вокала</p>
      <p className="mt-0.5 text-[12.5px] text-white/45">1 500 ₽/час · Москва, Лесная 12</p>
      <p className="mt-3 flex items-center gap-1.5 text-[12px] text-white/45">
        <CalendarDays className="size-3.5" /> Свободные окна
      </p>
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {days.map((d) => {
          const on = after(T.pickDay) && d.date === "27";
          return (
            <Tap
              key={d.date}
              at={T.pickDay}
              t={on ? t : -1}
              className={`block rounded-xl border py-1.5 text-center ${on ? "border-[#7b61ff] bg-[#7b61ff]/20" : "border-white/[0.07] bg-white/[0.03]"}`}
            >
              <span className="block text-[11px] text-white/45">{d.label}</span>
              <span className="block text-[15px] font-semibold">{d.date}</span>
            </Tap>
          );
        })}
      </div>
      <div className={`mt-3 grid grid-cols-2 gap-1.5 transition-opacity duration-300 ${after(T.pickDay) ? "opacity-100" : "opacity-30"}`}>
        {slots.map((s, i) => {
          const on = after(T.pickSlot) && i === 1;
          const busy = i === 3;
          return (
            <Tap
              key={s}
              at={T.pickSlot}
              t={on ? t : -1}
              className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-[12.5px] font-medium ${
                on
                  ? "border-[#7b61ff] bg-[#7b61ff] text-white"
                  : busy
                    ? "border-white/[0.04] text-white/25 line-through"
                    : "border-white/[0.08] bg-white/[0.03] text-white/80"
              }`}
            >
              <Clock className="size-3" />
              {s}
            </Tap>
          );
        })}
      </div>
      <Tap
        at={T.book}
        t={t}
        className={`absolute inset-x-3 bottom-3 flex h-10 items-center justify-center rounded-xl text-[13.5px] font-semibold transition-colors duration-300 ${
          after(T.pickSlot) ? "bg-[var(--c-accent)] text-white" : "bg-white/[0.06] text-white/35"
        }`}
      >
        Записаться · 4 500 ₽
      </Tap>
      <AnimatePresence>{after(T.booked) ? <Done title="Вы записаны" text="Сб, 27 декабря · 14:00–17:00" /> : null}</AnimatePresence>
    </Sheet>
  );
}

const FIO = "Нуар Кира Андреевна";
const LYRICS = "Я смотрю на луну с крыши,\nгород спит, а я всё не слышу…";

function typed(t: number, from: number, to: number, text: string) {
  const p = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return text.slice(0, Math.round(p * text.length));
}

function Caret({ on }: { on: boolean }) {
  return on ? <span className="ml-px inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-[#c4b5fd]" /> : null;
}

function ReleaseSheet({ t }: { t: number }) {
  const after = (ms: number) => t >= ms;
  const fio = typed(t, T.fioFrom, T.fioTo, FIO);
  const date = typed(t, T.dateFrom, T.dateTo, RELEASE_DATE);
  const lyrics = typed(t, T.lyricsFrom, T.lyricsTo, LYRICS);
  const field = "rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-1.5";
  const label = "block text-[10.5px] uppercase tracking-[0.08em] text-white/35";
  return (
    <Sheet title="Выпуск через Northline Studio" host="данные для релиза">
      <div className="space-y-1.5 text-[12.5px]">
        <div className={field}>
          <span className={label}>ФИО для договора</span>
          {fio || <span className="text-white/25">Фамилия Имя Отчество</span>}
          <Caret on={t >= T.fioFrom && t < T.fioTo} />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div className={field}>
            <span className={label}>Название</span>Луна
          </div>
          <div className={field}>
            <span className={label}>Дата выхода</span>
            {date || <span className="text-white/25">Выбрать</span>}
            <Caret on={t >= T.dateFrom && t < T.dateTo} />
          </div>
        </div>
        <div className={`${field} space-y-1`}>
          <span className={label}>Аудио</span>
          <Tap
            at={T.pickFile}
            t={t}
            className={`flex items-center gap-2 rounded-lg px-2 py-1 transition-colors duration-300 ${after(T.pickFile) ? "bg-[#7b61ff]/20 text-white" : "text-white/70"}`}
          >
            <span
              className={`grid size-3.5 place-items-center rounded-full border ${after(T.pickFile) ? "border-[#a78bfa] bg-[#a78bfa]" : "border-white/30"}`}
            >
              {after(T.pickFile) ? <Check className="size-2.5 text-[#0a0b12]" strokeWidth={3} /> : null}
            </span>
            Луна — мастер v1
            <span className="ml-auto text-[11px] text-emerald-300">согласован</span>
          </Tap>
          <span className="flex items-center gap-2 px-2 text-white/35">
            <Paperclip className="size-3" /> Загрузить другой файл
          </span>
        </div>
        <div className={field}>
          <span className={label}>Текст песни и караоке</span>
          <span className="block min-h-[2.6em] whitespace-pre-line leading-snug">
            {lyrics || <span className="text-white/25">Вставьте текст — по желанию</span>}
            <Caret on={t >= T.lyricsFrom && t < T.lyricsTo} />
          </span>
        </div>
      </div>
      <Tap
        at={T.submit}
        t={t}
        className={`absolute inset-x-3 bottom-3 flex h-10 items-center justify-center gap-2 rounded-xl text-[13.5px] font-semibold transition-colors duration-300 ${
          after(T.lyricsTo) ? "bg-[#7b61ff] text-white" : "bg-white/[0.06] text-white/35"
        }`}
      >
        <Rocket className="size-4" /> Отправить студии
      </Tap>
      <AnimatePresence>
        {after(T.sent) ? <Done title="Данные у студии" text="Northline Studio оформит релиз и отправит его на модерацию" /> : null}
      </AnimatePresence>
    </Sheet>
  );
}

function ServicesSheet({ t }: { t: number }) {
  const after = (ms: number) => t >= ms;
  const services = [
    { title: "Сведение трека", price: "от 4 500 ₽" },
    { title: "Мастеринг EP", price: "от 6 000 ₽" },
    { title: "Запись вокала", price: "1 500 ₽/час" },
  ];
  return (
    <Sheet title="Northline Studio · услуги" host="northline.icecreammusic.net">
      <div className="space-y-1.5">
        {services.map((sv) => {
          const on = after(T.pickMaster) && sv.title === "Мастеринг EP";
          return (
            <Tap
              key={sv.title}
              at={T.pickMaster}
              t={on ? t : -1}
              className={`flex items-center justify-between rounded-xl border px-3 py-2.5 ${on ? "border-[#7b61ff] bg-[#7b61ff]/20" : "border-white/[0.07] bg-white/[0.03]"}`}
            >
              <span className="text-[13px] font-semibold">{sv.title}</span>
              <span className="text-[12px] text-white/50">{sv.price}</span>
            </Tap>
          );
        })}
      </div>
      <div
        className={`mt-3 space-y-1.5 text-[12.5px] transition-opacity duration-300 ${after(T.pickMaster) ? "opacity-100" : "opacity-0"}`}
      >
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2">
          <span className="block text-[11px] text-white/40">Опишите задачу</span>EP из 4 треков, мастеринг под стриминги
        </div>
      </div>
      <Tap
        at={T.sendOrder}
        t={t}
        className={`absolute inset-x-3 bottom-3 flex h-10 items-center justify-center rounded-xl text-[13.5px] font-semibold transition-colors duration-300 ${
          after(T.pickMaster + 400) ? "bg-[var(--c-accent)] text-white" : "bg-white/[0.06] text-white/35"
        }`}
      >
        Отправить заявку
      </Tap>
      <AnimatePresence>
        {after(T.orderSent) ? <Done title="Заявка отправлена" text="Продолжим в чате с ботом студии" /> : null}
      </AnimatePresence>
    </Sheet>
  );
}

function BeatsSheet({ t }: { t: number }) {
  const after = (ms: number) => t >= ms;
  return (
    <Sheet title="Northline Studio · биты" host="northline.icecreammusic.net/beats">
      <div className="space-y-1.5">
        {BEATS.map((b, i) => {
          const on = after(T.pickBeat) && i === 0;
          return (
            <Tap
              key={b.title}
              at={T.pickBeat}
              t={on ? t : -1}
              className={`flex items-center gap-2.5 rounded-xl border p-2 ${on ? "border-[#7b61ff] bg-[#7b61ff]/15" : "border-white/[0.07] bg-white/[0.03]"}`}
            >
              <span className="relative size-11 shrink-0 overflow-hidden rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element -- static cover */}
                <img src={b.cover} alt="" className="size-full object-cover" />
                <span className="absolute inset-0 grid place-items-center bg-black/30">
                  {on ? <Pause className="size-4 text-white" /> : <Play className="size-4 text-white" />}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{b.title}</span>
                <span className="block truncate text-[11.5px] text-white/45">{b.meta}</span>
              </span>
              <span className="shrink-0 text-[11.5px] text-white/55">{b.price}</span>
            </Tap>
          );
        })}
      </div>
      <div className={`mt-3 transition-opacity duration-300 ${after(T.pickBeat) ? "opacity-100" : "opacity-0"}`}>
        <p className="text-[11.5px] text-white/45">Лицензия на «Midnight»</p>
        <div className="mt-1.5 grid grid-cols-3 gap-1.5">
          {LICENCES.map((l, i) => {
            const on = after(T.pickLicence) && i === 1;
            return (
              <Tap
                key={l.title}
                at={T.pickLicence}
                t={on ? t : -1}
                className={`block rounded-xl border py-1.5 text-center ${on ? "border-[#7b61ff] bg-[#7b61ff] text-white" : "border-white/[0.08] bg-white/[0.03]"}`}
              >
                <span className="block text-[12.5px] font-semibold">{l.title}</span>
                <span className={`block text-[11px] ${on ? "text-white/80" : "text-white/45"}`}>{l.price}</span>
              </Tap>
            );
          })}
        </div>
      </div>
      <Tap
        at={T.buy}
        t={t}
        className={`absolute inset-x-3 bottom-3 flex h-10 items-center justify-center rounded-xl text-[13.5px] font-semibold transition-colors duration-300 ${
          after(T.pickLicence) ? "bg-[var(--c-accent)] text-white" : "bg-white/[0.06] text-white/35"
        }`}
      >
        Оформить покупку · 2 000 ₽
      </Tap>
      <AnimatePresence>
        {after(T.bought) ? (
          <Done title="Заявка на бит отправлена" text="Оплата — напрямую студии. Файлы и лицензия придут в этот чат" />
        ) : null}
      </AnimatePresence>
    </Sheet>
  );
}

function Pill({ tone, children }: { tone: "new" | "ok" | "wait"; children: React.ReactNode }) {
  const c =
    tone === "ok"
      ? "bg-emerald-400/15 text-emerald-300"
      : tone === "wait"
        ? "bg-amber-400/15 text-amber-200"
        : "bg-[#7b61ff]/25 text-[#d6cbff]";
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold transition-colors duration-300 ${c}`}>{children}</span>
  );
}

const CONTACTS = [
  { name: "Кира Нуар", avatar: "/partners/request-avatar-2.jpg", idle: "«Луна» на модерации" },
  { name: "Тимур Вэйв", avatar: "/partners/request-avatar-3.jpg", idle: "Мастеринг EP · в работе" },
  { name: "Лера Сноу", avatar: "/partners/request-avatar.jpg", idle: "«Midnight» · WAV" },
];

function In({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      {...pop}
      className="max-w-[88%] self-start rounded-[16px] rounded-bl-[4px] bg-white/[0.07] px-3 py-2 text-[13px] leading-snug text-white/90"
    >
      {children}
    </motion.div>
  );
}

function Out({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      {...pop}
      className="max-w-[88%] self-end rounded-[16px] rounded-br-[4px] bg-[#7b61ff] px-3 py-2 text-[13px] leading-snug text-white"
    >
      {children}
    </motion.div>
  );
}

function SystemLine({ children }: { children: React.ReactNode }) {
  return (
    <motion.p
      {...pop}
      className="flex items-center justify-center gap-1.5 self-center rounded-full bg-white/[0.04] px-3 py-1 text-[11.5px] text-white/50"
    >
      {children}
    </motion.p>
  );
}

/** An event the bot or the showcase put into the dialog: a booking, a request, a release, a sale. */
function EventCard({
  icon,
  title,
  pill,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  pill: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <motion.div {...pop} className="w-full rounded-2xl border border-[#7b61ff]/35 bg-[#7b61ff]/[0.09] p-3">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#7b61ff]/25 text-[#d6cbff]">{icon}</span>
        <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{title}</p>
        {pill}
      </div>
      {children}
    </motion.div>
  );
}

function FileRow({ icon, name, meta }: { icon: React.ReactNode; name: string; meta: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/[0.1]">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{name}</span>
        <span className="block text-[11.5px] opacity-60">{meta}</span>
      </span>
    </span>
  );
}

function Thread({ t, chat }: { t: number; chat: number }) {
  const after = (ms: number) => t >= ms;
  const btn = "flex h-8 items-center justify-center rounded-full text-[12.5px] font-semibold";
  if (chat === 0)
    return (
      <>
        {after(T.bookingArrive) ? (
          <EventCard
            icon={<CalendarDays className="size-4" />}
            title="Запись на студию"
            pill={<Pill tone={after(T.confirmed) ? "ok" : "new"}>{after(T.confirmed) ? "Подтверждена" : "Новая"}</Pill>}
          >
            <p className="mt-2 text-[12.5px] text-white/65">Запись вокала · сб, 27 дек · 14:00–17:00 · 4 500 ₽</p>
            {!after(T.confirmed) ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Tap at={T.confirm} t={t} className={`${btn} bg-[#7b61ff] text-white`}>
                  Подтвердить
                </Tap>
                <span className={`${btn} border border-white/[0.1] text-white/60`}>Перенести</span>
              </div>
            ) : null}
          </EventCard>
        ) : null}
        {after(T.confirmMsg) ? <Out>Подтвердили запись: сб, 27 декабря, 14:00–17:00. Ждём вас!</Out> : null}
        {after(T.askMixArrive) ? <In>Записали вокал — спасибо! Теперь хочу свести трек, скидываю дорожки 🙌</In> : null}
        {after(T.stemsArrive) ? (
          <In>
            <FileRow icon={<FileArchive className="size-4" />} name="stems.zip" meta="84 МБ · дорожки на сведение" />
          </In>
        ) : null}
        {after(T.master) ? (
          <Out>
            <FileRow icon={<FileAudio className="size-4" />} name="Луна — мастер v1" meta="WAV · 3:12" />
            {!after(T.masterMsg) ? (
              <Tap at={T.sendMaster} t={t} className={`${btn} mt-2 bg-white px-3 text-[#0a0b12]`}>
                Отправить результат на согласование
              </Tap>
            ) : (
              <span className="mt-1.5 block text-[11.5px] text-white/75">Отправлено на согласование</span>
            )}
          </Out>
        ) : null}
        {after(T.approved) ? (
          <SystemLine>
            <Check className="size-3.5 text-emerald-300" /> Клиент подтвердил результат
          </SystemLine>
        ) : null}
        {after(T.offerMsg) ? <SystemLine>Бот предложил клиенту выпустить трек</SystemLine> : null}
        {after(T.studioArrive) && !after(T.releaseArrive) ? (
          <EventCard icon={<Rocket className="size-4" />} title="Клиент просит выпустить трек" pill={<Pill tone="new">Новая</Pill>}>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-[12px] text-white/65">
              <span className="col-span-2 rounded-lg bg-white/[0.04] px-2.5 py-1">ФИО: {FIO}</span>
              <span className="rounded-lg bg-white/[0.04] px-2.5 py-1">«Луна» · {RELEASE_DATE}</span>
              <span className="rounded-lg bg-white/[0.04] px-2.5 py-1">мастер v1 · текст есть</span>
            </div>
            <Tap at={T.createRelease} t={t} className={`${btn} mt-2 bg-[#7b61ff] text-white`}>
              Создать релиз на моём лейбле
            </Tap>
          </EventCard>
        ) : null}
        {after(T.releaseArrive) ? (
          <motion.div {...pop} className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- static cover */}
            <img src="/partners/luna-cover.webp" alt="" className="size-11 shrink-0 rounded-lg object-cover" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-semibold">Кира Нуар — Луна</p>
              <p className="truncate text-[12px] text-white/50">Выход {RELEASE_DATE} · 150+ площадок</p>
            </div>
            <Pill tone="wait">На модерации</Pill>
          </motion.div>
        ) : null}
      </>
    );
  if (chat === 1)
    return (
      <>
        {after(T.orderArrive) ? (
          <EventCard
            icon={<Music2 className="size-4" />}
            title="Заявка · Мастеринг EP"
            pill={<Pill tone={after(T.orderTaken) ? "ok" : "new"}>{after(T.orderTaken) ? "В работе" : "Новая"}</Pill>}
          >
            <p className="mt-2 text-[12.5px] text-white/65">EP из 4 треков, мастеринг под стриминги · от 6 000 ₽</p>
            <p className={`mt-1.5 flex items-center gap-1.5 text-[12px] ${after(T.stemsAttach) ? "text-[#7cc8f5]" : "text-white/35"}`}>
              <Paperclip className="size-3.5" />
              {after(T.stemsAttach) ? "Стемсы прикреплены к заявке" : "Ждём стемсы от клиента"}
            </p>
            {!after(T.orderTaken) ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Tap at={T.takeOrder} t={t} className={`${btn} bg-[#7b61ff] text-white`}>
                  Взять в работу
                </Tap>
                <span className={`${btn} border border-white/[0.1] text-white/60`}>Уточнить</span>
              </div>
            ) : null}
          </EventCard>
        ) : null}
        {after(T.orderMsg) ? <SystemLine>Бот попросил клиента прислать стемсы</SystemLine> : null}
        {after(T.stemsAttach) ? (
          <In>
            <FileRow icon={<FileArchive className="size-4" />} name="EP_stems.zip" meta="212 МБ · стемсы 4 треков" />
          </In>
        ) : null}
        {after(T.orderTaken + 400) ? <Out>Взяли в работу! Готовый мастер пришлём сюда на согласование.</Out> : null}
      </>
    );
  return (
    <>
      {after(T.saleArrive) ? (
        <EventCard
          icon={<Music2 className="size-4" />}
          title="Покупка бита · «Midnight»"
          pill={<Pill tone={after(T.delivered) ? "ok" : "new"}>{after(T.delivered) ? "Продан · +2 000 ₽" : "Новая"}</Pill>}
        >
          <div className="mt-2 flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- static cover */}
            <img src={BEATS[0].cover} alt="" className="size-10 shrink-0 rounded-lg object-cover" />
            <p className="text-[12.5px] text-white/65">WAV-лицензия · 2 000 ₽ · оплата напрямую вам</p>
          </div>
          {after(T.clientPaid) && !after(T.delivered) ? (
            <Tap at={T.paid} t={t} className={`${btn} mt-2 bg-[#7b61ff] text-white`}>
              Оплата получена — выдать файлы
            </Tap>
          ) : null}
        </EventCard>
      ) : null}
      {after(T.beatAsk) ? <Out>Спасибо! Перевод 2 000 ₽ по СБП на номер студии, как оплатите — напишите сюда.</Out> : null}
      {after(T.clientPaid) ? <In>Оплатила ✅</In> : null}
      {after(T.delivered) ? (
        <SystemLine>
          <FileText className="size-3.5" /> Бот отправил файлы и PDF-лицензию
        </SystemLine>
      ) : null}
    </>
  );
}

function Cabinet({ t, chat }: { t: number; chat: number }) {
  const channel = React.useContext(ChannelContext);
  const after = (ms: number) => t >= ms;
  const fresh = [T.bookingArrive, T.orderArrive, T.saleArrive][chat];
  const seen = [T.confirm, T.takeOrder, T.paid][chat];
  const me = CONTACTS[chat];
  return (
    <div className="grid h-full min-h-0 grid-cols-1 sm:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)]">
      <div className="hidden space-y-1 border-r border-white/[0.06] p-2 sm:block">
        {[chat, ...[0, 1, 2].filter((i) => i !== chat)].map((i) => {
          const c = CONTACTS[i];
          const on = i === chat;
          return (
            <div key={c.name} className={`flex items-center gap-2.5 rounded-xl px-2 py-2 ${on ? "bg-white/[0.06]" : "opacity-60"}`}>
              <span className="relative shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element -- static avatar */}
                <img src={c.avatar} alt="" className="size-9 rounded-full object-cover" />
                <span
                  className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full ring-2 ring-[#111219]"
                  style={{ background: CHANNELS[channel].badge }}
                >
                  <Send className="size-2 text-white" />
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{c.name}</span>
                <span className="block truncate text-[11.5px] text-white/45">
                  {on ? (after(fresh) ? "Новое событие" : CHANNELS[channel].label) : c.idle}
                </span>
              </span>
              {on && after(fresh) && !after(seen) ? <span className="size-2 shrink-0 rounded-full bg-[#a78bfa]" /> : null}
            </div>
          );
        })}
      </div>
      <div className="flex min-h-0 flex-col">
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2 text-[12.5px]">
          {/* eslint-disable-next-line @next/next/no-img-element -- static avatar */}
          <img src={me.avatar} alt="" className="size-6 rounded-full object-cover" />
          <span className="font-semibold">{me.name}</span>
          <span className="hidden truncate text-white/40 sm:inline">· {CHANNELS[channel].via}</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden p-3">
          {!after(fresh) ? <p className="m-auto text-center text-[12.5px] text-white/30">Ждём сообщений от клиента…</p> : null}
          <Thread t={t} chat={chat} />
        </div>
        <div className="mx-3 mb-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[12.5px] text-white/30">
          Написать клиенту…
        </div>
      </div>
    </div>
  );
}

const TOASTS = [
  { at: T.bookingArrive, until: T.confirm, text: "Кира Нуар записалась на сб, 14:00" },
  { at: T.askMixArrive, until: T.master, text: "Кира Нуар: хочет свести трек, прислала дорожки" },
  { at: T.approved, until: T.offerMsg + 800, text: "Мастер «Луна» утверждён" },
  { at: T.studioArrive, until: T.createRelease, text: "Кира Нуар просит выпустить «Луну»" },
  { at: T.releaseArrive, until: T.chapter4 - 300, text: "«Луна» отправлена на модерацию" },
  { at: T.orderArrive, until: T.stemsEp, text: "Новая заявка: мастеринг EP" },
  { at: T.stemsAttach, until: T.takeOrder, text: "К заявке прикреплены стемсы" },
  { at: T.saleArrive, until: T.beatAsk, text: "Лера Сноу покупает «Midnight» · WAV" },
  { at: T.clientPaid, until: T.paid, text: "Лера Сноу: «Оплатила»" },
  { at: T.delivered, until: T.fadeOut - 1200, text: "Бит «Midnight» продан · +2 000 ₽" },
];

/** Booking → mixing → release, all through the studio's Telegram bot, with the cabinet beside it. */
/** The client's side in Telegram: the studio bot's chat, with its pages opening as sheets. */
function TelegramClient({ t, chat, scene, note }: { t: number; chat: number; scene: React.CSSProperties; note?: string }) {
  const after = (ms: number) => t >= ms;
  return (
    <div
      style={CHANNELS.telegram.vars}
      className={`relative flex h-[460px] flex-col overflow-hidden rounded-[26px] border border-white/[0.08] bg-[var(--c-bg)] shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)] transition-colors duration-300`}
    >
      {note ? (
        <div className="flex items-center gap-2 bg-[#7b61ff]/15 px-3 py-1.5 text-[11.5px] font-medium text-[#d6cbff]">
          <Globe className="size-3.5 shrink-0" />
          <span className="truncate">{note}</span>
        </div>
      ) : null}
      <div className="flex items-center gap-3 bg-[var(--c-head)] px-3 py-2.5">
        <ChevronLeft className="size-5 text-[var(--c-muted)]" />
        {/* eslint-disable-next-line @next/next/no-img-element -- static avatar */}
        <img src="/partners/northline-logo.jpg" alt="" className="size-9 rounded-full object-cover" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14.5px] font-semibold text-white">Northline Studio</p>
          <p className="truncate text-[12px] text-[var(--c-muted)]">бот студии</p>
        </div>
      </div>
      <div className="relative min-h-0 flex-1" style={scene}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={chat}
            initial={{ opacity: 0, filter: "blur(4px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, filter: "blur(4px)" }}
            transition={{ duration: 0.25 }}
            className="absolute inset-0 flex flex-col justify-end gap-1.5 overflow-hidden px-3 py-3"
          >
            {chat === 0 ? (
              <>
                <Bubble
                  time="12:40"
                  buttons={
                    <div className="grid gap-1">
                      <BotButton label="Открыть витрину" at={T.tapShowcase} t={t} />
                      <BotButton label="Услуги и цены" t={t} />
                    </div>
                  }
                >
                  Привет! Добро пожаловать в Northline Studio. Здесь можно заказать услугу, прислать материалы и связаться со специалистом.
                </Bubble>
                {after(T.confirmMsg) ? <Bubble time="12:42">✅ Запись подтверждена: сб, 27 декабря, 14:00–17:00. Ждём вас!</Bubble> : null}
                {after(T.askMix) ? <Bubble own time="18:04">Записали вокал — спасибо! Теперь хочу свести трек, скидываю дорожки 🙌</Bubble> : null}
                {after(T.stems) ? (
                  <Bubble own time="18:05">
                    <span className="flex items-center gap-2.5 pr-1">
                      <span className="grid size-9 place-items-center rounded-full bg-[var(--c-accent)]">
                        <FileArchive className="size-4" />
                      </span>
                      <span>
                        <span className="block font-semibold">stems.zip</span>
                        <span className="block text-[11.5px] text-[var(--c-meta)]">84 МБ · дорожки на сведение</span>
                      </span>
                    </span>
                  </Bubble>
                ) : null}
                {after(T.masterMsg) ? (
                  <Bubble
                    time="19:30"
                    buttons={
                      <div className="grid grid-cols-2 gap-1">
                        <BotButton label="Подтвердить результат" at={T.approve} t={t} />
                        <BotButton label="Запросить изменения" t={t} />
                      </div>
                    }
                  >
                    <span className="flex items-center gap-2.5 pr-1">
                      <span className="grid size-9 place-items-center rounded-full bg-[var(--c-accent)]">
                        <Pause className="size-4" />
                      </span>
                      <span>
                        <span className="block font-semibold">Луна — мастер v1</span>
                        <span className="block text-[11.5px] text-white/45">3:12</span>
                      </span>
                    </span>
                  </Bubble>
                ) : null}
                {after(T.offerMsg) ? (
                  <Bubble
                    time="19:41"
                    buttons={
                      <div className="grid gap-1">
                        <BotButton label="Выпустить через Northline Studio" at={T.tapRelease} t={t} />
                        <BotButton label="Хочу выпустить сам" t={t} />
                      </div>
                    }
                  >
                    Твой трек готов! Northline Studio может выпустить его на 150+ музыкальных площадках.
                  </Bubble>
                ) : null}
                {after(T.releaseMsg) ? (
                  <Bubble time="19:52">🚀 Northline Studio отправила «Луну» на модерацию. Выход — {RELEASE_DATE}.</Bubble>
                ) : null}
              </>
            ) : chat === 1 ? (
              <>
                <Bubble
                  time="10:12"
                  buttons={
                    <div className="grid gap-1">
                      <BotButton label="Открыть витрину" at={T.tapServices} t={t} />
                      <BotButton label="Услуги и цены" t={t} />
                      <BotButton label="Связаться со специалистом" t={t} />
                    </div>
                  }
                >
                  Привет! Добро пожаловать в Northline Studio. Здесь можно заказать услугу, прислать материалы и связаться со специалистом.
                </Bubble>
                {after(T.orderMsg) ? (
                  <Bubble time="10:14">Заявка «Мастеринг EP» у студии. Пришлите сюда стемсы — они прикрепятся к заявке.</Bubble>
                ) : null}
                {after(T.stemsEp) ? (
                  <Bubble own time="10:16">
                    <span className="flex items-center gap-2.5 pr-1">
                      <span className="grid size-9 place-items-center rounded-full bg-[var(--c-accent)]">
                        <FileArchive className="size-4" />
                      </span>
                      <span>
                        <span className="block font-semibold">EP_stems.zip</span>
                        <span className="block text-[11.5px] text-[var(--c-meta)]">212 МБ · стемсы 4 треков</span>
                      </span>
                    </span>
                  </Bubble>
                ) : null}
                {after(T.orderTaken + 400) ? (
                  <Bubble time="10:21">Взяли в работу! Готовый мастер пришлём сюда на согласование.</Bubble>
                ) : null}
              </>
            ) : (
              <>
                <Bubble
                  time="21:03"
                  buttons={
                    <div className="grid gap-1">
                      <BotButton label="Открыть витрину" at={T.tapBeats} t={t} />
                      <BotButton label="Услуги и цены" t={t} />
                      <BotButton label="Связаться со специалистом" t={t} />
                    </div>
                  }
                >
                  Привет! Добро пожаловать в Northline Studio. Здесь можно заказать услугу, прислать материалы и связаться со специалистом.
                </Bubble>
                {after(T.beatAsk) ? (
                  <Bubble time="21:04">Спасибо! Перевод 2 000 ₽ по СБП на номер студии, как оплатите — напишите сюда.</Bubble>
                ) : null}
                {after(T.clientPaid) ? (
                  <Bubble own time="21:05">
                    Оплатила ✅
                  </Bubble>
                ) : null}
                {after(T.beatMsg) ? (
                  <Bubble time="21:06">
                    Спасибо за покупку! Бит «Midnight», WAV-лицензия:
                    <span className="mt-2 grid gap-1">
                      {[
                        { icon: <FileArchive className="size-3.5" />, name: "Midnight_WAV.zip" },
                        { icon: <FileText className="size-3.5" />, name: "Лицензия_Midnight.pdf" },
                      ].map((f) => (
                        <span key={f.name} className="flex items-center gap-2 rounded-lg bg-white/[0.05] px-2 py-1.5 text-[12.5px]">
                          <span className="grid size-6 place-items-center rounded-full bg-[var(--c-accent)]">{f.icon}</span>
                          {f.name}
                        </span>
                      ))}
                    </span>
                  </Bubble>
                ) : null}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="bg-[var(--c-head)] px-3.5 py-3 text-[14px] text-[var(--c-muted)]">Сообщение</div>

      <AnimatePresence>
        {after(T.bookingOpen) && t < T.bookingClose ? <BookingSheet key="booking" t={t} /> : null}
        {after(T.formOpen) && t < T.formClose ? <ReleaseSheet key="release" t={t} /> : null}
        {after(T.servicesOpen) && t < T.servicesClose ? <ServicesSheet key="services" t={t} /> : null}
        {after(T.beatsOpen) && t < T.beatsClose ? <BeatsSheet key="beats" t={t} /> : null}
      </AnimatePresence>
    </div>
  );
}

/* ---------- ВКонтакте: the studio's community, its bot answering in community messages ---------- */

function VkMsg({ own, time, children, kb }: { own?: boolean; time: string; children: React.ReactNode; kb?: React.ReactNode }) {
  return (
    <motion.div {...pop} className={`flex max-w-[88%] flex-col ${own ? "self-end" : "self-start"}`}>
      <div
        className={`rounded-[18px] px-3 py-2 text-[13.5px] leading-snug text-[#e1e3e6] ${own ? "bg-[var(--c-out)]" : "bg-[var(--c-in)]"}`}
      >
        {children}
        <span className="float-right ml-2 mt-1.5 text-[11px] text-white/40">{time}</span>
        {kb ? <span className="clear-both mt-2 grid gap-1.5 pt-1">{kb}</span> : null}
      </div>
    </motion.div>
  );
}

/** A VK inline keyboard button: grey, full width, a link one marked with an arrow in the corner. */
function VkKey({ label, at, t, link }: { label: string; at?: number; t: number; link?: boolean }) {
  return (
    <Tap
      at={at ?? -1}
      t={t}
      className="relative block rounded-[10px] bg-white/[0.1] px-6 py-2 text-center text-[12.5px] font-medium text-[#e1e3e6]"
    >
      {label}
      {link ? <ArrowUpRight className="absolute right-1.5 top-1.5 size-3 text-white/50" /> : null}
    </Tap>
  );
}

function VkDoc({ name, meta, audio }: { name: string; meta: string; audio?: boolean }) {
  return (
    <span className="flex items-center gap-2.5 pr-1">
      <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-[var(--c-accent)]">
        {audio ? <FileAudio className="size-4" /> : <FileArchive className="size-4" />}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{name}</span>
        <span className="block text-[11.5px] text-white/45">{meta}</span>
      </span>
    </span>
  );
}

const VK_GREETING =
  "Привет! Добро пожаловать в Northline Studio. Здесь можно заказать услугу, прислать материалы и связаться со специалистом.";

function VkGreeting({ t, at, time }: { t: number; at: number; time: string }) {
  return (
    <>
      <VkMsg own time={time}>
        Начать
      </VkMsg>
      <VkMsg
        time={time}
        kb={
          <>
            <VkKey label="Открыть витрину" link at={at} t={t} />
            <VkKey label="Услуги и цены" t={t} />
            <VkKey label="Связаться со специалистом" t={t} />
          </>
        }
      >
        {VK_GREETING}
      </VkMsg>
    </>
  );
}

/** The client's side in VK: the community chat; a tapped text button is sent as the client's own message. */
function VkClient({ t, chat, scene }: { t: number; chat: number; scene: React.CSSProperties }) {
  const after = (ms: number) => t >= ms;
  return (
    <div
      style={CHANNELS.vk.vars}
      className="relative flex h-[460px] flex-col overflow-hidden rounded-[26px] border border-white/[0.08] bg-[var(--c-bg)] shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)]"
    >
      <div className="flex items-center gap-3 bg-[var(--c-head)] px-3 py-2.5">
        <ChevronLeft className="size-5 text-[var(--c-accent)]" />
        {/* eslint-disable-next-line @next/next/no-img-element -- static avatar */}
        <img src="/partners/northline-logo.jpg" alt="" className="size-9 rounded-full object-cover" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 truncate text-[14.5px] font-semibold text-[#e1e3e6]">
            Northline Studio <ChevronDown className="size-3.5 text-[var(--c-muted)]" />
          </p>
          <p className="truncate text-[12px] text-[var(--c-muted)]">сообщество</p>
        </div>
      </div>
      <div className="relative min-h-0 flex-1" style={scene}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={chat}
            initial={{ opacity: 0, filter: "blur(4px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, filter: "blur(4px)" }}
            transition={{ duration: 0.25 }}
            className="absolute inset-0 flex flex-col justify-end gap-1.5 overflow-hidden px-3 py-3"
          >
            {chat === 0 ? (
              <>
                <VkGreeting t={t} at={T.tapShowcase} time="12:40" />
                {after(T.confirmMsg) ? <VkMsg time="12:42">✅ Запись подтверждена: сб, 27 декабря, 14:00–17:00. Ждём вас!</VkMsg> : null}
                {after(T.askMix) ? <VkMsg own time="18:04">Записали вокал — спасибо! Теперь хочу свести трек, скидываю дорожки 🙌</VkMsg> : null}
                {after(T.stems) ? (
                  <VkMsg own time="18:05">
                    <VkDoc name="stems.zip" meta="Документ · 84 МБ" />
                  </VkMsg>
                ) : null}
                {after(T.masterMsg) ? (
                  <VkMsg
                    time="19:30"
                    kb={
                      <>
                        <VkKey label="Подтвердить результат" at={T.approve} t={t} />
                        <VkKey label="Запросить изменения" t={t} />
                      </>
                    }
                  >
                    <span className="mb-1 block">Мастер готов — послушайте и подтвердите результат.</span>
                    <VkDoc audio name="Луна_мастер_v1.wav" meta="Документ · 41 МБ" />
                  </VkMsg>
                ) : null}
                {after(T.approve + 250) ? (
                  <VkMsg own time="19:33">
                    Подтвердить результат
                  </VkMsg>
                ) : null}
                {after(T.offerMsg) ? (
                  <VkMsg
                    time="19:41"
                    kb={
                      <>
                        <VkKey label="Выпустить через Northline Studio" at={T.tapRelease} t={t} />
                        <VkKey label="Хочу выпустить сам" link t={t} />
                      </>
                    }
                  >
                    Твой трек готов! Northline Studio может выпустить его на 150+ музыкальных площадках.
                  </VkMsg>
                ) : null}
                {after(T.releaseMsg) ? (
                  <VkMsg time="19:52">🚀 Northline Studio отправила «Луну» на модерацию. Выход — {RELEASE_DATE}.</VkMsg>
                ) : null}
              </>
            ) : chat === 1 ? (
              <>
                <VkGreeting t={t} at={T.tapServices} time="10:12" />
                {after(T.orderMsg) ? (
                  <VkMsg time="10:14">Заявка «Мастеринг EP» у студии. Пришлите сюда стемсы — они прикрепятся к заявке.</VkMsg>
                ) : null}
                {after(T.stemsEp) ? (
                  <VkMsg own time="10:16">
                    <VkDoc name="EP_stems.zip" meta="Документ · 212 МБ" />
                  </VkMsg>
                ) : null}
                {after(T.orderTaken + 400) ? (
                  <VkMsg time="10:21">Взяли в работу! Готовый мастер пришлём сюда на согласование.</VkMsg>
                ) : null}
              </>
            ) : (
              <>
                <VkGreeting t={t} at={T.tapBeats} time="21:03" />
                {after(T.beatAsk) ? (
                  <VkMsg time="21:04">Спасибо! Перевод 2 000 ₽ по СБП на номер студии, как оплатите — напишите сюда.</VkMsg>
                ) : null}
                {after(T.clientPaid) ? (
                  <VkMsg own time="21:05">
                    Оплатила ✅
                  </VkMsg>
                ) : null}
                {after(T.beatMsg) ? (
                  <VkMsg time="21:06">
                    <span className="mb-1.5 block">Бит «Midnight» — WAV. Файлы и PDF-лицензия готовы:</span>
                    <span className="grid gap-1.5">
                      <VkDoc name="Midnight_WAV.zip" meta="Документ · 96 МБ" />
                      <VkDoc name="Лицензия_Midnight.pdf" meta="Документ · 180 КБ" />
                    </span>
                  </VkMsg>
                ) : null}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="flex items-center gap-2.5 bg-[var(--c-head)] px-3 py-2.5 text-[var(--c-muted)]">
        <PlusCircle className="size-6 shrink-0" strokeWidth={1.6} />
        <span className="flex h-9 min-w-0 flex-1 items-center justify-between rounded-full bg-white/[0.06] px-3.5 text-[14px]">
          Сообщение <Smile className="size-5" strokeWidth={1.6} />
        </span>
        <Mic className="size-6 shrink-0" strokeWidth={1.6} />
      </div>

      {/* Link buttons open the studio's pages in VK's browser */}
      <AnimatePresence>
        {after(T.bookingOpen) && t < T.bookingClose ? <BookingSheet key="booking" t={t} /> : null}
        {after(T.formOpen) && t < T.formClose ? <ReleaseSheet key="release" t={t} /> : null}
        {after(T.servicesOpen) && t < T.servicesClose ? <ServicesSheet key="services" t={t} /> : null}
        {after(T.beatsOpen) && t < T.beatsClose ? <BeatsSheet key="beats" t={t} /> : null}
      </AnimatePresence>
    </div>
  );
}

/* ---------- The studio's own site: real pages in a browser; the chat then carries on in Telegram ---------- */

function SiteField({
  label,
  value,
  placeholder,
  typing,
  hint,
}: {
  label: string;
  value: string;
  placeholder: string;
  typing?: boolean;
  hint?: string;
}) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-medium text-white/50">{label}</p>
      <div className="flex h-8 items-center rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-[12.5px]">
        {value ? <span className="truncate text-white">{value}</span> : <span className="truncate text-white/25">{placeholder}</span>}
        <Caret on={!!typing} />
      </div>
      {hint ? <p className="mt-1 text-[10.5px] leading-snug text-white/40">{hint}</p> : null}
    </div>
  );
}

function SiteButton({ at, t, on = true, children }: { at: number; t: number; on?: boolean; children: React.ReactNode }) {
  return (
    <Tap
      at={at}
      t={t}
      className={`flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold transition-colors duration-300 ${
        on ? "bg-[#7b61ff] text-white" : "bg-white/[0.06] text-white/35"
      }`}
    >
      {children}
    </Tap>
  );
}

function SiteSuccess({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.3, ease: EASE }}
      className="rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.07] p-3.5"
    >
      <p className="flex items-center gap-2 text-[14px] font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-emerald-400/20 text-emerald-300">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
        {title}
      </p>
      <p className="mt-1.5 text-[12px] leading-snug text-white/60">{text}</p>
      {children}
    </motion.div>
  );
}

/** Home of the studio's site with one call to action. */
function SiteHome({ t, at, cta }: { t: number; at: number; cta: string }) {
  return (
    <div className="flex h-full flex-col justify-center gap-3 px-1">
      <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[radial-gradient(80%_120%_at_20%_0%,rgba(123,97,255,0.35),transparent),#11121c] p-4">
        <p className="text-[11px] uppercase tracking-[0.16em] text-white/40">Студия звукозаписи · Москва</p>
        <p className="mt-1 text-[20px] font-bold leading-tight">Northline Studio</p>
        <p className="mt-1 text-[12.5px] text-white/55">Запись вокала, сведение, мастеринг и биты</p>
        <div className="mt-3 flex gap-2">
          <Tap at={at} t={t} className="rounded-lg bg-[#7b61ff] px-3 py-1.5 text-[12.5px] font-semibold">
            {cta}
          </Tap>
          <span className="rounded-lg border border-white/[0.12] px-3 py-1.5 text-[12.5px] text-white/70">Услуги и цены</span>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-center text-[11.5px] text-white/60">
        {["Запись · 1 500 ₽/ч", "Сведение · 5 000 ₽", "Мастеринг · 2 500 ₽"].map((x) => (
          <span key={x} className="rounded-lg bg-white/[0.04] px-1 py-2">
            {x}
          </span>
        ))}
      </div>
    </div>
  );
}

function SiteBooking({ t }: { t: number }) {
  const after = (ms: number) => t >= ms;
  if (!after(T.bookingOpen)) return <SiteHome t={t} at={T.tapShowcase} cta="Записаться на студию" />;
  const days = ["Пт 26", "Сб 27", "Вс 28", "Пн 29"];
  const slots = ["11:00–13:00", "14:00–17:00", "18:00–20:00"];
  const name = typed(t, T.pickSlot + 150, T.pickSlot + 450, "Кира Нуар");
  const tg = typed(t, T.pickSlot + 450, T.book - 150, "@kira_noir");
  return (
    <div className="space-y-2.5">
      <div>
        <p className="text-[16px] font-bold">Запись на студию</p>
        <p className="text-[11.5px] text-white/45">Выберите время — и останется оставить контакт.</p>
      </div>
      {after(T.booked) ? (
        <SiteSuccess
          title="Заявка отправлена"
          text="Студия получила уведомление и свяжется с вами, чтобы подтвердить запись. Оплата и детали — напрямую со студией после подтверждения."
        />
      ) : (
        <>
          <div className="grid grid-cols-4 gap-1.5">
            {days.map((d) => {
              const on = after(T.pickDay) && d === "Сб 27";
              return (
                <Tap
                  key={d}
                  at={T.pickDay}
                  t={on ? t : -1}
                  className={`block rounded-lg border py-1.5 text-center text-[12px] font-semibold ${on ? "border-[#7b61ff] bg-[#7b61ff]/20" : "border-white/[0.08] bg-white/[0.03] text-white/70"}`}
                >
                  {d}
                </Tap>
              );
            })}
          </div>
          <div className={`grid grid-cols-3 gap-1.5 transition-opacity duration-300 ${after(T.pickDay) ? "opacity-100" : "opacity-30"}`}>
            {slots.map((x, i) => {
              const on = after(T.pickSlot) && i === 1;
              return (
                <Tap
                  key={x}
                  at={T.pickSlot}
                  t={on ? t : -1}
                  className={`block rounded-lg border py-1.5 text-center text-[11.5px] font-medium ${on ? "border-[#7b61ff] bg-[#7b61ff] text-white" : "border-white/[0.08] bg-white/[0.03] text-white/75"}`}
                >
                  {x}
                </Tap>
              );
            })}
          </div>
          <div
            className={`space-y-2 rounded-xl border border-white/[0.07] p-2.5 transition-opacity duration-300 ${after(T.pickSlot) ? "opacity-100" : "opacity-30"}`}
          >
            <p className="text-[12px] font-semibold">Как с вами связаться</p>
            <div className="grid grid-cols-2 gap-2">
              <SiteField label="Ваше имя" value={name} placeholder="Имя" typing={t > T.pickSlot + 150 && t < T.pickSlot + 450} />
              <SiteField label="Telegram" value={tg} placeholder="@username" typing={t > T.pickSlot + 450 && t < T.book - 150} />
            </div>
            <SiteButton at={T.book} t={t} on={after(T.pickSlot)}>
              Записаться · сб, 14:00–17:00
            </SiteButton>
          </div>
        </>
      )}
    </div>
  );
}

function SiteRequest({ t }: { t: number }) {
  const after = (ms: number) => t >= ms;
  if (!after(T.servicesOpen)) return <SiteHome t={t} at={T.tapServices} cta="Оставить заявку" />;
  const task = typed(t, T.servicesOpen + 500, T.pickMaster + 500, "EP из 4 треков, мастеринг под стриминг");
  const chosen = after(T.pickMaster + 700);
  return (
    <div className="space-y-2.5">
      <p className="text-[16px] font-bold">Оставить заявку</p>
      {after(T.orderSent) ? (
        <SiteSuccess title="Заявка отправлена" text="Откройте Telegram и нажмите «Запустить» — заявка привяжется к чату со студией.">
          <div className="mt-3">
            <SiteButton at={T.orderSent + 400} t={t}>
              <Send className="size-3.5" /> Перейти в Telegram
            </SiteButton>
          </div>
        </SiteSuccess>
      ) : (
        <>
          <SiteField label="Услуга" value={after(T.servicesOpen + 300) ? "Мастеринг EP" : ""} placeholder="Без конкретной услуги" />
          <SiteField
            label="Задача"
            value={task}
            placeholder="Например, нужен трек-аут к пятнице"
            typing={t > T.servicesOpen + 500 && t < T.pickMaster + 500}
          />
          <SiteField
            label="Как с вами связаться?"
            value={chosen ? "Telegram" : "Email"}
            placeholder=""
            hint={chosen ? "Код на почту не нужен: после отправки откроется Telegram, нажмите там «Запустить»." : undefined}
          />
          <SiteButton at={T.sendOrder} t={t} on={chosen}>
            Отправить и открыть Telegram
          </SiteButton>
        </>
      )}
    </div>
  );
}

function SiteBeats({ t }: { t: number }) {
  const after = (ms: number) => t >= ms;
  if (!after(T.beatsOpen)) return <SiteHome t={t} at={T.tapBeats} cta="Слушать биты" />;
  return (
    <div className="space-y-2.5">
      <p className="text-[16px] font-bold">Биты</p>
      {after(T.bought) ? (
        <SiteSuccess
          title="Заявка на бит отправлена"
          text="Оплата — напрямую студии. Файлы и PDF-лицензия придут в Telegram, как только студия отметит оплату."
        />
      ) : (
        <>
          <div className="grid gap-1.5">
            {BEATS.map((b, i) => {
              const playing = i === 0 && after(T.pickBeat);
              return (
                <div
                  key={b.title}
                  className={`flex items-center gap-2.5 rounded-xl border p-1.5 ${playing ? "border-[#7b61ff]/60 bg-[#7b61ff]/10" : "border-white/[0.07] bg-white/[0.03]"}`}
                >
                  <span className="relative size-10 shrink-0 overflow-hidden rounded-lg">
                    {/* eslint-disable-next-line @next/next/no-img-element -- static cover */}
                    <img src={b.cover} alt="" className="size-full object-cover" />
                    <span className="absolute inset-0 grid place-items-center bg-black/35">
                      {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold">{b.title}</span>
                    <span className="block text-[11px] text-white/45">{b.meta}</span>
                  </span>
                  <span className="pr-1 text-[11.5px] text-white/60">{b.price}</span>
                </div>
              );
            })}
          </div>
          <div className={`transition-opacity duration-300 ${after(T.pickBeat) ? "opacity-100" : "opacity-30"}`}>
            <p className="mb-1 text-[11px] font-medium text-white/50">Выберите лицензию</p>
            <div className="grid grid-cols-3 gap-1.5">
              {LICENCES.map((l) => {
                const on = after(T.pickLicence) && l.title === "WAV";
                return (
                  <Tap
                    key={l.title}
                    at={T.pickLicence}
                    t={on ? t : -1}
                    className={`block rounded-lg border py-1.5 text-center ${on ? "border-[#7b61ff] bg-[#7b61ff]/20" : "border-white/[0.08] bg-white/[0.03]"}`}
                  >
                    <span className="block text-[12px] font-semibold">{l.title}</span>
                    <span className="block text-[10.5px] text-white/45">{l.price}</span>
                  </Tap>
                );
              })}
            </div>
          </div>
          <SiteButton at={T.buy} t={t} on={after(T.pickLicence)}>
            Купить · 2 000 ₽ · связь в Telegram
          </SiteButton>
        </>
      )}
    </div>
  );
}

/** Which part of the story happens on the site and which in the Telegram chat the client chose there. */
function sitePhase(t: number) {
  if (t < T.chapter2) return { page: "booking", path: t < T.bookingOpen ? "/" : "/studio" } as const;
  if (t < T.chapter4) return { page: "telegram" } as const;
  if (t < T.servicesClose) return { page: "request", path: t < T.servicesOpen ? "/" : "/#request" } as const;
  if (t < T.chapter5) return { page: "telegram" } as const;
  if (t < T.beatsClose) return { page: "beats", path: t < T.beatsOpen ? "/" : "/#beats" } as const;
  return { page: "telegram" } as const;
}

function SiteClient({ t, chat, scene }: { t: number; chat: number; scene: React.CSSProperties }) {
  const phase = sitePhase(t);
  if (phase.page === "telegram") {
    return <TelegramClient t={t} chat={chat} scene={scene} note="Клиент указал на сайте Telegram — дальше общение в боте студии" />;
  }
  return (
    <div className="relative flex h-[460px] flex-col overflow-hidden rounded-[18px] border border-white/[0.08] bg-[#0b0c12] shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)]">
      <div className="flex items-center gap-2 border-b border-white/[0.06] bg-[#15161f] px-3 py-2">
        <span className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="size-2.5 rounded-full bg-white/15" />
        </span>
        <span className="mx-auto flex min-w-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1 text-[11.5px] text-white/60">
          <Lock className="size-3 shrink-0" />
          <span className="truncate">
            northline.icecreammusic.net<span className="text-white/35">{phase.path === "/" ? "" : phase.path}</span>
          </span>
        </span>
      </div>
      <div className="flex items-center justify-between border-b border-white/[0.05] px-3.5 py-2">
        <span className="flex items-center gap-2 text-[13px] font-semibold">
          {/* eslint-disable-next-line @next/next/no-img-element -- static avatar */}
          <img src="/partners/northline-logo.jpg" alt="" className="size-6 rounded-full object-cover" />
          Northline Studio
        </span>
        <span className="hidden gap-3 text-[11.5px] text-white/45 sm:flex">
          <span>Услуги</span>
          <span>Студия</span>
          <span>Биты</span>
        </span>
      </div>
      <div className="relative min-h-0 flex-1 px-3.5 py-3" style={scene}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${phase.page}${phase.path}`}
            initial={{ opacity: 0, filter: "blur(4px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, filter: "blur(4px)" }}
            transition={{ duration: 0.25 }}
            className="h-full"
          >
            {phase.page === "booking" ? <SiteBooking t={t} /> : phase.page === "request" ? <SiteRequest t={t} /> : <SiteBeats t={t} />}
          </motion.div>
        </AnimatePresence>
        {/* The studio's answer reaches the contact the client left on the site */}
        <AnimatePresence>
          {phase.page === "booking" && t >= T.confirmMsg ? (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35, ease: EASE }}
              className="absolute inset-x-3 bottom-3 flex items-start gap-2.5 rounded-2xl border border-white/[0.1] bg-[#1b1c27]/95 p-2.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.9)] backdrop-blur"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#2AABEE]">
                <Send className="size-4" />
              </span>
              <span className="min-w-0 text-[12px] leading-snug">
                <span className="block font-semibold">Telegram · Northline Studio</span>
                <span className="block text-white/60">✅ Запись подтверждена: сб, 27 декабря, 14:00–17:00. Ждём вас!</span>
              </span>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}

function ClientPanel({ t, chat, channel, scene }: { t: number; chat: number; channel: Channel; scene: React.CSSProperties }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={channel}
        initial={{ opacity: 0, filter: "blur(6px)" }}
        animate={{ opacity: 1, filter: "blur(0px)" }}
        exit={{ opacity: 0, filter: "blur(6px)" }}
        transition={{ duration: 0.25 }}
      >
        {channel === "vk" ? (
          <VkClient t={t} chat={chat} scene={scene} />
        ) : channel === "site" ? (
          <SiteClient t={t} chat={chat} scene={scene} />
        ) : (
          <TelegramClient t={t} chat={chat} scene={scene} />
        )}
      </motion.div>
    </AnimatePresence>
  );
}

export function PartnerTelegramDemo() {
  const ref = React.useRef<HTMLDivElement>(null);
  const { t, jump } = useLoop(ref);
  const [channel, setChannel] = React.useState<Channel>("telegram");
  const after = (ms: number) => t >= ms;
  const chapter = t >= T.chapter5 ? 4 : t >= T.chapter4 ? 3 : t >= T.chapter3 ? 2 : t >= T.chapter2 ? 1 : 0;
  /* Chapters 1–3 are one client's chat; the mastering and the beat are other clients' chats */
  const chat = chapter <= 2 ? 0 : chapter - 2;
  const fading = after(T.fadeOut);
  const scene: React.CSSProperties = {
    opacity: fading ? 0 : 1,
    filter: fading ? "blur(4px)" : "blur(0px)",
    transition: "opacity 500ms ease, filter 500ms ease",
  };
  const flights = [
    T.booked + 100,
    T.stems + 100,
    T.sendMaster + 100,
    T.approve + 100,
    T.sent,
    T.orderSent,
    T.stemsEp + 100,
    T.bought,
    T.paid + 100,
  ];
  const flight = flights.find((s) => t >= s && t < s + 600);
  const toCabinet = flight !== T.sendMaster + 100 && flight !== T.paid + 100;
  const flyP = flight !== undefined ? (t - flight) / 600 : 0;
  const caption = [...CAPTIONS].reverse().find((c) => t >= c.at) ?? CAPTIONS[0];
  const captionText = (channel === "vk" ? caption.vk : channel === "site" ? caption.site : undefined) ?? caption.text;
  const toast = TOASTS.find((x) => t >= x.at && t < x.until);
  const chapterEnd = [T.chapter2, T.chapter3, T.chapter4, T.chapter5, T.fadeOut];

  return (
    <div ref={ref}>
      {/* Chapters: each one lights up while it plays and can be picked */}
      <ol className="-mx-3 flex gap-4 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-x-5 sm:gap-y-5 sm:overflow-visible sm:px-0 lg:grid-cols-5 [&::-webkit-scrollbar]:hidden">
        {PARTNER_STORY_CHAPTERS.map((c, i) => {
          const on = i === chapter;
          const p = on ? Math.min(1, (t - c.at) / (chapterEnd[i] - c.at)) : i < chapter ? 1 : 0;
          return (
            <li key={c.title} className="w-[140px] shrink-0 sm:w-auto">
              <button type="button" onClick={() => jump(c.at)} className="block w-full text-left">
                <span className="relative block h-[2px] overflow-hidden rounded-full bg-white/[0.1]">
                  <span
                    className="absolute inset-0 origin-left rounded-full bg-[#a78bfa]"
                    style={{ transform: `scaleX(${p})`, opacity: i < chapter ? 0.35 : 1 }}
                  />
                </span>
                <span className="mt-4 flex items-center gap-2.5">
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-bold transition-colors duration-300 ${
                      on ? "bg-[#7b61ff] text-white" : "bg-white/[0.07] text-white/45"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span
                    className={`text-[17px] font-semibold tracking-[-0.02em] transition-colors duration-300 ${on ? "text-white" : "text-white/45"}`}
                  >
                    {c.title}
                  </span>
                </span>
                <span
                  className={`mt-1.5 hidden text-[14.5px] font-normal leading-relaxed transition-colors duration-300 sm:block ${on ? "text-white/60" : "text-white/30"}`}
                >
                  {c.text}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <AnimatePresence mode="wait" initial={false}>
        <motion.p
          key={chapter}
          initial={{ opacity: 0, filter: "blur(4px)" }}
          animate={{ opacity: 1, filter: "blur(0px)" }}
          exit={{ opacity: 0, filter: "blur(4px)" }}
          transition={{ duration: 0.2 }}
          className="mt-3 text-[15px] font-normal leading-relaxed text-white/60 sm:hidden"
        >
          {PARTNER_STORY_CHAPTERS[chapter].text}
        </motion.p>
      </AnimatePresence>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <span className="text-[14px] text-white/45">Как это видит клиент:</span>
        <div
          role="tablist"
          aria-label="Канал клиента"
          className="relative flex rounded-full border border-white/[0.08] bg-white/[0.03] p-1"
        >
          {(Object.keys(CHANNELS) as Channel[]).map((key) => {
            const on = key === channel;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setChannel(key)}
                className={`relative rounded-full px-4 py-1.5 text-[13.5px] font-semibold transition-colors duration-200 active:scale-[0.97] ${on ? "text-[#0a0b12]" : "text-white/60 [@media(hover:hover)]:hover:text-white"}`}
              >
                {on ? (
                  <motion.span
                    layoutId="partner-demo-channel"
                    transition={{ duration: 0.3, ease: EASE }}
                    className="absolute inset-0 rounded-full bg-white"
                  />
                ) : null}
                <span className="relative">{CHANNELS[key].label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <ChannelContext.Provider value={channel}>
        <div className="relative mt-5 overflow-hidden rounded-[32px] border border-white/[0.08] bg-[radial-gradient(60%_70%_at_50%_55%,rgba(123,97,255,0.16),transparent_70%),linear-gradient(180deg,#0f1019,#09090f)] p-3 sm:p-8">
          <div className="relative grid gap-4 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-10">
            <ClientPanel t={t} chat={chat} channel={channel} scene={scene} />

            {/* Each message travels across the gap between the chat and the cabinet */}
            <div aria-hidden className="pointer-events-none absolute inset-0 hidden md:block">
              <span className="absolute left-[calc(40%-16px)] top-1/2 h-px w-10 bg-gradient-to-r from-white/0 via-white/15 to-white/0" />
              {flight !== undefined ? (
                <span
                  className="absolute top-1/2 size-2.5 -translate-y-1/2 rounded-full bg-[#a78bfa] shadow-[0_0_18px_5px_rgba(167,139,250,0.55)]"
                  style={{ left: `calc(40% - 21px + ${(toCabinet ? flyP : 1 - flyP) * 40}px)`, opacity: Math.sin(flyP * Math.PI) }}
                />
              ) : null}
            </div>

            {/* Partner cabinet */}
            <div className="relative flex h-[460px] flex-col overflow-hidden rounded-[26px] border border-white/[0.08] bg-[#111219] shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)]">
              {/* The header holds the latest notification, so it never covers the dialog */}
              <div className="flex h-[49px] items-center justify-between gap-3 border-b border-white/[0.06] px-4">
                <p className="shrink-0 text-[14.5px] font-semibold">Сообщения</p>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.p
                    key={toast && !fading ? toast.text : "idle"}
                    initial={{ opacity: 0, y: -8, filter: "blur(4px)" }}
                    animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                    exit={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                    transition={{ duration: 0.25, ease: EASE }}
                    className={`flex min-w-0 items-center gap-1.5 truncate text-[12.5px] ${
                      toast && !fading ? "rounded-full bg-[#7b61ff]/15 px-3 py-1 font-medium text-[#d6cbff]" : "text-white/40"
                    }`}
                  >
                    {toast && !fading ? (
                      <>
                        <Bell className="size-3.5 shrink-0" />
                        <span className="truncate">{toast.text}</span>
                      </>
                    ) : (
                      "Кабинет партнёра"
                    )}
                  </motion.p>
                </AnimatePresence>
              </div>
              <div className="relative min-h-0 flex-1" style={scene}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={chat}
                    initial={{ opacity: 0, filter: "blur(4px)" }}
                    animate={{ opacity: 1, filter: "blur(0px)" }}
                    exit={{ opacity: 0, filter: "blur(4px)" }}
                    transition={{ duration: 0.25 }}
                    className="absolute inset-0"
                  >
                    <Cabinet t={t} chat={chat} />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </ChannelContext.Provider>

      <div className="mt-4 flex min-h-[52px] items-center justify-center px-2" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={captionText}
            initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
            transition={{ duration: 0.25, ease: EASE }}
            className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center text-[15.5px] font-normal leading-snug text-white/75 sm:text-[17px]"
          >
            <span className={`rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold ${WHO[caption.who].className}`}>
              {WHO[caption.who].label}
            </span>
            {captionText}
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
}
