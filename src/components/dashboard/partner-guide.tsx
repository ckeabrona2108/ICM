"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Action = { label: string; href: string };
const home = "/dashboard/partner";
const button = "min-h-10 rounded-xl border border-white/15 px-3 text-sm hover:bg-white/10";

export function PartnerGuide({ partnerId, actions, studio, legacy, analytics, requests, ready, interests }: {
  partnerId: string; actions: Action[]; studio: boolean; legacy: boolean; analytics: boolean; requests: boolean;
  ready: boolean; interests: string;
}) {
  const tips = [
    ["Обзор", "Здесь видны новые заявки и проекты в работе.", home],
    ["Моя витрина", "Подготовьте описание и отправьте страницу на проверку.", home + "/showcase"],
    ["Мои студии", "Добавьте адрес и настройте свободные часы для записи.", studio ? "/dashboard/studio" : home + "/settings#studio"],
    ["Услуги", "Укажите стоимость и сроки, чтобы клиент мог выбрать предложение.", home + "/showcase/services"],
    ...(requests ? [["Заявки", "Разберите новые обращения клиентов.", home + "/requests"]] : []),
    ["Сообщения", "В Partner Connect собраны диалоги с клиентами.", home + "/connect"],
    ["Мои работы", "Добавьте примеры работ в портфолио витрины.", home + "/showcase#showcase-portfolio"],
    ["Интеграции", "Управляйте подключением каналов Partner Connect.", home + "/settings#connect"],
    ["Дистрибуция", "Создавайте релизы и проверяйте статус модерации.", "/dashboard/releases"],
    ...(analytics ? [["Аналитика", "Следите за просмотрами витрины и обращениями.", home + "/analytics"]] : []),
    ...(legacy ? [
      ["Partner Legacy", "Отслеживайте карьерный уровень и достижения.", home + "/legacy"],
      ["Привилегии", "Проверьте, какие награды открыты за достижения.", home + "/legacy"]
    ] : []),
    ["Настройки", "Меняйте специализации и оформление кабинета.", home + "/settings"]
  ];
  const quickLinks = tips.filter(([title]) => {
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
  const [step, setStep] = useState(-1);
  const [paused, setPaused] = useState(0);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(key + ":hidden") === "1");
      const progress = Number(localStorage.getItem(key));
      setPaused(progress === -1 || (Number.isInteger(progress) && progress >= 0 && progress < tips.length) ? progress : 0);
    } catch { /* Storage is optional. */ }
  }, [key, tips.length]);

  function pause(at: number) {
    setStep(-1);
    setPaused(at);
    try { localStorage.setItem(key, String(at)); } catch { /* Keep in memory. */ }
  }
  const tip = tips[step];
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
      <div id="partner-help" className="flex scroll-mt-24 flex-wrap items-center gap-2 text-sm" aria-live="polite">
        {tip ? <>
          <span className="text-white/65">{step + 1} / {tips.length}</span>
          <Link className="font-semibold underline" href={tip[2]} onClick={() => pause(step)}>{tip[0]} ↗</Link>
          <span className="flex-1 basis-64">{tip[1]}</span>
          <button type="button" className={button} onClick={() => pause(step)}>Позже</button>
          <button type="button" className={button} onClick={() => step + 1 < tips.length ? setStep(step + 1) : pause(-1)}>
            {step + 1 < tips.length ? "Далее" : "Завершить"}
          </button>
        </> : <>
          <span className="text-white/60">Помощь</span>
          <button type="button" className="min-h-10 underline" onClick={() => setStep(Math.max(0, paused))}>
            {paused === -1 ? "Повторить тур" : paused ? "Продолжить тур" : "Познакомиться с кабинетом"}
          </button>
          {paused !== -1 && ready && <button type="button" className="min-h-10 px-2 text-white/60" onClick={() => pause(-1)}>Пропустить</button>}
          <div className="flex flex-wrap gap-3 sm:ml-auto">
            {quickLinks.map(([title,, href]) => <Link key={title} className="underline" href={href}>{title}</Link>)}
          </div>
        </>}
      </div>
    </div>
  );
}
