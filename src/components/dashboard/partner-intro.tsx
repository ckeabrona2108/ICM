import Image from "next/image";
import { ArrowRight, AudioLines, Check, Send } from "lucide-react";
import { LegacyEmblem } from "@/components/legacy/emblem";
import { PARTNER_ACHIEVEMENTS } from "@/lib/legacy/catalog";
import s from "./partner-setup.module.css";

const slides = [
  [
    "Добро пожаловать в твоё новое пространство.",
    "Здесь начинается новая глава твоего музыкального бизнеса. Давай настроим всё так, как удобно именно тебе.",
  ],
  [
    "Покажи миру, чем ты занимаешься",
    "На личной странице клиенты увидят твои услуги, фотографии, портфолио и контакты.",
  ],
  [
    "Общайся там, где удобно твоим клиентам",
    "Собери заявки ICECREAMMUSIC в одном месте. Telegram и VK требуют отдельного подключения.",
  ],
  [
    "Управляй музыкальными заказами",
    "Согласуй условия, обменивайся материалами и подтверждай готовый результат.",
  ],
  [
    "Помогай музыке звучать",
    "Предлагай клиентам выпуск готовых треков через дистрибуцию ICECREAMMUSIC.",
  ],
  [
    "Каждый профессиональный результат имеет значение",
    "Собирай достижения Partner Legacy, повышай карьерный уровень и открывай привилегии.",
  ],
  [
    "Сделай кабинет своим",
    "Выбери логотип, фон и акцентный цвет. Публичную витрину можно оформить отдельно.",
  ],
];

export function Medals({ compact = false }: { compact?: boolean }) {
  return (
    <div className={s.medals}>
      {PARTNER_ACHIEVEMENTS.filter((a) =>
        ["P011", "P015", "P020", "P029", "P036", "P059", "P060"].includes(a.id),
      )
        .slice(0, compact ? 3 : 7)
        .map((a) => (
          <div key={a.id}>
            <LegacyEmblem
              icon={a.icon}
              title={a.title}
              size={80}
              rarity={a.rarity}
            />
            {a.title}
            {!compact && <small>{a.xp} XP</small>}
          </div>
        ))}
    </div>
  );
}

export function RecordArt() {
  return (
    <div className={s.recordArt} aria-hidden>
      {/* A plain record: grooves, a soft light sweeping over them, the logo in the middle of the label. */}
      <div className={s.vinyl}>
        <i className={s.sheen} />
        <span>
          <Image alt="" width={120} height={120} src="/icon-192.png" />
        </span>
      </div>
    </div>
  );
}

export function PartnerIntro({
  slide,
  go,
  resume,
  start,
  later,
}: {
  slide: number;
  go: (n: number) => void;
  resume?: string;
  start: () => void;
  later: () => void;
}) {
  return (
    <section className={s.welcome}>
      <header>
        <span>
          <Image alt="" width={34} height={34} src="/icon-192.png" />
          ICECREAMMUSIC
        </span>
        <button onClick={later}>Позже</button>
      </header>
      <div key={slide} className={s.stage}>
        <div>
          <div className={s.eyebrow}>
            {slide
              ? "Знакомство  /  0" + slide + " из 06"
              : "Partner Experience"}
          </div>
          <h1 id="partner-setup-title">{slides[slide][0]}</h1>
          <p>{slides[slide][1]}</p>
          {resume && !slide && <p>Сохранён черновик · {resume}</p>}
          <div className={s.actions}>
            <button
              className={s.primary}
              onClick={slide && slide < 6 ? () => go(slide + 1) : start}
            >
              {slide && slide < 6
                ? "Дальше"
                : resume
                  ? "Продолжить настройку"
                  : "Создать своё пространство"}{" "}
              <ArrowRight size={19} />
            </button>
            {slide ? (
              <button onClick={() => go(slide - 1)}>Назад</button>
            ) : (
              <button onClick={() => go(1)}>Узнать больше</button>
            )}
            {slide > 0 && slide < 6 && (
              <button onClick={start}>Пропустить</button>
            )}
          </div>
        </div>
        {!slide ? (
          <RecordArt />
        ) : slide === 5 ? (
          <Medals compact />
        ) : (
          <div className={s.sample} data-style={slide}>
            <small>
              Пример ·{" "}
              {
                [
                  "",
                  "Витрина",
                  "Partner Connect",
                  "Заказ",
                  "Дистрибуция",
                  "",
                  "Кабинет",
                ][slide]
              }
            </small>
            {slide === 2 ? (
              <>
                <span>
                  <Send /> Telegram · Анна
                </span>
                <strong>Есть время на запись в пятницу?</strong>
                <span>Входящие · Новая заявка</span>
              </>
            ) : slide === 3 ? (
              <>
                <strong>Сведение сингла</strong>
                {["Заявка принята", "В работе", "Готово"].map((x) => (
                  <span key={x}>
                    <Check />
                    {x}
                  </span>
                ))}
              </>
            ) : slide === 4 ? (
              <>
                <strong>
                  <AudioLines /> Midnight.wav
                </strong>
                <span>Сингл → Релиз</span>
                <span>Музыкальные площадки</span>
              </>
            ) : (
              <>
                <strong>
                  <AudioLines /> Studio 01
                </strong>
                <span>Запись вокала · Сведение</span>
                <span>
                  {slide === 1 ? "Оставить заявку →" : "Мои проекты · Заявки"}
                </span>
              </>
            )}
          </div>
        )}
      </div>
      <footer>Твоё дело. Твои клиенты. Твои возможности.</footer>
    </section>
  );
}
