"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

type Action = { label: string; href: string };
const home = "/dashboard/partner";
const button = "min-h-10 rounded-xl border border-white/15 px-3 text-sm hover:bg-white/10";

/** One stop of the tour: the element it lights up (a menu row or a block of the page) and what it is for. */
type Stop = { target: string; title: string; text: string };

const menu = (href: string) => `a[href="${href}"]`;

const STOPS: Stop[] = [
  { target: "#partner-site-link", title: "Страницы для клиентов",
    text: "Ваша витрина и страница каждой услуги. Пока витрина на проверке, нажмите «Посмотреть», чтобы увидеть их глазами клиента. После одобрения здесь появятся кнопки «Скопировать» и «Открыть»: эти ссылки и отправляйте клиентам." },
  { target: "#partner-workbench-stats", title: "Главные цифры",
    text: "Новые заявки, проекты в работе и просмотры витрины. Нажмите на карточку, чтобы перейти к списку." },
  { target: menu("/dashboard/news"), title: "Новости",
    text: "Обновления ICECREAMMUSIC: новые функции, площадки и изменения в правилах." },
  { target: menu(home + "/showcase"), title: "Витрина и услуги",
    text: "Страница, которую видят клиенты: описание, фото, портфолио и услуги с ценами. Отсюда она уходит на проверку." },
  { target: menu(home + "/appearance"), title: "Оформление",
    text: "Логотип и фон кабинета и витрины." },
  { target: menu(home + "/requests"), title: "Заявки",
    text: "Клиенты оставляют их на витрине. Примите заявку, и она станет проектом." },
  { target: menu(home + "/connect"), title: "Чаты с клиентами",
    text: "Сообщения из вашего Telegram-бота и сообщества VK. Отвечайте прямо отсюда, клиенту не нужна регистрация." },
  { target: menu("/dashboard/projects"), title: "Проекты",
    text: "Работа с клиентом от заявки до готового файла: сроки, файлы и переписка в одном месте." },
  { target: menu("/dashboard/studio"), title: "Моя студия",
    text: "Адрес, фото и расписание записи. Клиенты выбирают свободное время сами." },
  { target: menu("/dashboard/releases"), title: "Релизы",
    text: "Выпускайте музыку свою и клиентов на 150+ площадок и следите за модерацией." },
  { target: menu(home + "/legacy"), title: "Карьера партнёра",
    text: "Уровень и достижения: они растут от проектов, релизов и отзывов клиентов." },
  { target: menu(home + "/settings"), title: "Настройки",
    text: "Направления работы, каналы связи с клиентами и данные студии." }
];

/** The first element for a stop that is actually on screen: the desktop menu and the phone bar share links. */
function findTarget(selector: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    const box = element.getBoundingClientRect();
    if (box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== "hidden") return element;
  }
  return null;
}

const CARD = 340;
const GAP = 14;

/**
 * A guided tour over the real cabinet: the page dims, the item being explained stays lit,
 * and a card next to it says what it is for. Stops whose item is not on this screen are skipped.
 */
function Spotlight({ start, onClose }: { start: number; onClose: (at: number) => void }) {
  const [stops] = useState(() => STOPS.filter((stop) => findTarget(stop.target)));
  const [index, setIndex] = useState(() => Math.min(Math.max(0, start), Math.max(0, stops.length - 1)));
  const [box, setBox] = useState<DOMRect | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = useState(200);
  const stop = stops[index];

  const measure = useCallback(() => {
    const element = stop && findTarget(stop.target);
    setBox(element ? element.getBoundingClientRect() : null);
  }, [stop]);

  useEffect(() => {
    const element = stop && findTarget(stop.target);
    element?.scrollIntoView({ block: "center", behavior: "smooth" });
    // Follows the item while the page glides to it, so the light never lags behind.
    const until = performance.now() + 900;
    let frame = 0;
    const follow = () => { measure(); if (performance.now() < until) frame = requestAnimationFrame(follow); };
    follow();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [stop, measure]);

  useLayoutEffect(() => {
    if (card.current) setCardHeight(card.current.offsetHeight);
  }, [index, box]);

  const last = index + 1 >= stops.length;
  const next = useCallback(() => (last ? onClose(-1) : setIndex(index + 1)), [last, index, onClose]);
  const back = useCallback(() => setIndex(Math.max(0, index - 1)), [index]);

  useEffect(() => {
    card.current?.focus({ preventScroll: true });
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") onClose(index);
      if (event.key === "ArrowRight") next();
      if (event.key === "ArrowLeft") back();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [index, next, back, onClose]);

  if (!stop) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(CARD, vw - 24);
  // The card goes to the right of a menu row, otherwise under the block, or above it when there is no room.
  let left = (vw - width) / 2;
  let top = (vh - cardHeight) / 2;
  if (box) {
    if (box.right + GAP + width <= vw - 12 && box.width < vw / 2) {
      left = box.right + GAP;
      top = Math.min(Math.max(12, box.top + box.height / 2 - cardHeight / 2), vh - cardHeight - 12);
    } else {
      left = Math.min(Math.max(12, box.left), vw - width - 12);
      top = box.bottom + GAP + cardHeight <= vh - 12 ? box.bottom + GAP : Math.max(12, box.top - GAP - cardHeight);
    }
  }
  const pad = 6;

  return createPortal(
    <div className="fixed inset-0 z-[95]" role="dialog" aria-modal="true" aria-label="Знакомство с кабинетом">
      {/* A click on the dimmed page does nothing: the tour closes only with its own buttons or Escape. */}
      <div className="absolute inset-0" />
      <div aria-hidden className="pointer-events-none absolute rounded-2xl border-2 border-[#b5a5ff] transition-all duration-300 ease-out motion-reduce:transition-none"
        style={box ? {
          left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2,
          boxShadow: "0 0 0 9999px rgba(5,6,12,0.74), 0 0 32px 4px rgba(181,165,255,0.35)"
        } : { left: vw / 2, top: vh / 2, width: 0, height: 0, boxShadow: "0 0 0 9999px rgba(5,6,12,0.74)" }} />
      <div ref={card} tabIndex={-1} aria-live="polite"
        className="absolute rounded-2xl border border-white/10 bg-[#171826] p-5 text-white shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] outline-none transition-[left,top] duration-300 ease-out motion-reduce:transition-none"
        style={{ left, top, width }}>
        <div className="flex items-start gap-3">
          <p className="flex-1 text-xs font-medium text-[#c9bdff]">{index + 1} из {stops.length}</p>
          <button type="button" aria-label="Закрыть тур" onClick={() => onClose(index)}
            className="-m-2 grid size-9 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <h2 className="mt-1 text-lg font-semibold leading-6">{stop.title}</h2>
        <p className="mt-2 text-sm leading-6 text-white/75">{stop.text}</p>
        <div className="mt-4 flex items-center gap-1.5" aria-hidden>
          {stops.map((item, at) => (
            <span key={item.target} className={`h-1 rounded-full transition-all ${at === index ? "w-5 bg-[#b5a5ff]" : "w-1.5 bg-white/20"}`} />
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2">
          <button type="button" onClick={() => onClose(-1)} className="mr-auto min-h-10 px-1 text-sm text-white/55 hover:text-white">Пропустить</button>
          {index > 0 && <button type="button" onClick={back} className={button}>Назад</button>}
          <button type="button" onClick={next}
            className="min-h-10 rounded-xl bg-[#ad99ff] px-4 text-sm font-semibold text-[#19142d] hover:bg-[#c3b4ff]">
            {last ? "Готово" : "Далее"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function PartnerGuide({ partnerId, actions, studio, analytics, requests, ready, interests }: {
  partnerId: string; actions: Action[]; studio: boolean; legacy: boolean; analytics: boolean; requests: boolean;
  ready: boolean; interests: string;
}) {
  const quickLinks = [
    ["Мои студии", studio ? "/dashboard/studio" : home + "/settings#studio"],
    ...(requests ? [["Заявки", home + "/requests"]] : []),
    ["Сообщения", home + "/connect"],
    ["Мои работы", home + "/showcase#showcase-portfolio"],
    ["Дистрибуция", "/dashboard/releases"],
    ...(analytics ? [["Аналитика", home + "/analytics"]] : []),
    ["Услуги", home + "/showcase/services"]
  ].filter(([title]) => {
    switch (title) {
      case "Мои студии": return studio || /студи|запис/iu.test(interests);
      case "Дистрибуция": return /лейбл|дистриб|релиз/iu.test(interests);
      case "Мои работы": return /портфолио|дизайн|сведени|продюс|битмейкер|аранжиров|звукорежисс/iu.test(interests);
      case "Сообщения": return /connect|сообщения|telegram|vk/iu.test(interests);
      case "Аналитика": return /аналитик/iu.test(interests);
      case "Заявки": return /заявк/iu.test(interests);
      case "Услуги": return /услуг/iu.test(interests);
      default: return false;
    }
  });
  const key = "partner-guide:" + partnerId;
  const [hidden, setHidden] = useState(false);
  const [touring, setTouring] = useState(false);
  const [paused, setPaused] = useState(0);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(key + ":hidden") === "1");
      const progress = Number(localStorage.getItem(key));
      setPaused(progress === -1 || (Number.isInteger(progress) && progress >= 0 && progress < STOPS.length) ? progress : 0);
    } catch { /* Storage is optional. */ }
  }, [key]);

  const pause = useCallback((at: number) => {
    setTouring(false);
    setPaused(at);
    try { localStorage.setItem(key, String(at)); } catch { /* Keep in memory. */ }
  }, [key]);

  return (
    <div className="space-y-3">
      {!hidden && actions.length > 0 && (
        <div className="rounded-2xl border border-white/10 p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">{ready ? "Твоё пространство готово" : "Настройка кабинета"}</h2>
            <button type="button" className={button} onClick={() => {
              setHidden(true);
              try { localStorage.setItem(key + ":hidden", "1"); } catch { /* Keep in memory. */ }
            }}>Скрыть</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {actions.map(action => <Link key={action.label} href={action.href} className="rounded-xl bg-white/[0.06] px-3 py-3 text-sm hover:underline">{action.label} →</Link>)}
          </div>
        </div>
      )}
      <div id="partner-help" className="flex scroll-mt-24 flex-wrap items-center gap-2 text-sm">
        <span className="text-white/60">Помощь</span>
        <button type="button" className="min-h-10 rounded-full px-3 font-medium text-[#c4b5fd] transition-colors hover:bg-white/[0.05] hover:text-white" onClick={() => setTouring(true)}>
          {paused === -1 ? "Повторить тур по кабинету" : paused ? "Продолжить тур по кабинету" : "Тур по кабинету · 1 минута"}
        </button>
        <div className="flex flex-wrap gap-3 sm:ml-auto">
          {quickLinks.map(([title, href]) => <Link key={title} className="text-white/60 transition-colors hover:text-white" href={href}>{title}</Link>)}
        </div>
      </div>
      {touring && <Spotlight start={paused === -1 ? 0 : paused} onClose={pause} />}
    </div>
  );
}
