import {
  ONBOARDING_RELEASE_OPTIONS,
  ONBOARDING_ARTIST_OPTIONS,
  PARTNER_RELEASE_MODES,
  PARTNER_RELEASE_CHANNELS,
} from "@/lib/partner-onboarding";
import type { Survey } from "@/lib/partner-experience";
import s from "./partner-setup.module.css";

export function PartnerSurvey({
  value,
  change,
  distribution,
}: {
  value: Survey;
  change: (v: Survey) => void;
  distribution: boolean;
}) {
  function select(
    key: keyof Survey,
    label: string,
    items: readonly (string | { id: string; label: string })[],
  ) {
    return (
      <label className={s.label}>
        {label}
        <select
          className={s.field}
          value={value[key] ?? ""}
          onChange={(e) =>
            change({ ...value, [key]: e.target.value || undefined })
          }
        >
          <option value="">Не указано</option>
          {items.map((item) =>
            typeof item === "string" ? (
              <option key={item}>{item}</option>
            ) : (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ),
          )}
        </select>
      </label>
    );
  }
  function multiple(
    key: "tools" | "distribution",
    title: string,
    items: string[],
  ) {
    const list = value[key]?.split(",").filter(Boolean) ?? [];
    return (
      <fieldset>
        <legend className="mb-3 font-semibold">{title}</legend>
        <div className="flex flex-wrap gap-2">
          {items.map((item) => (
            <button
              key={item}
              className={s.chip}
              aria-pressed={list.includes(item)}
              onClick={() =>
                change({
                  ...value,
                  [key]: (list.includes(item)
                    ? list.filter((x) => x !== item)
                    : [...list, item]
                  ).join(","),
                })
              }
            >
              {item}
            </button>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <div className="space-y-6">
      {distribution ? (
        <>
          {multiple("distribution", "С кем работаешь?", [
            "Свои артисты",
            "Клиенты",
            "Независимые артисты",
            "Собственный лейбл",
          ])}
          <div className="grid gap-5 sm:grid-cols-2">
            {select("catalogue", "Треков в каталоге", [
              "Пока нет",
              "1–50",
              "51–500",
              "Больше 500",
            ])}
            {select(
              "releaseChannel",
              "Где выпускаешь музыку?",
              PARTNER_RELEASE_CHANNELS,
            )}
          </div>
          <label className={s.label}>
            В чём нужна помощь?
            <textarea
              className={s.area}
              rows={3}
              maxLength={800}
              value={value.needs ?? ""}
              onChange={(e) => change({ ...value, needs: e.target.value })}
            />
          </label>
          <p className={s.note}>
            В разделе «Релизы» можно подготовить трек и отправить его на
            модерацию. Ответы не меняют тариф, лимиты бесплатных релизов или
            право на импринт.
          </p>
        </>
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2">
            {select("years", "Опыт в индустрии", [
              "Только начинаю",
              "Меньше года",
              "1–3 года",
              "3–5 лет",
              "Больше 5 лет",
            ])}
            {select("team", "Команда", [
              "Работаю самостоятельно",
              "Небольшая команда",
              "Профессиональная команда",
              "Музыкальная компания",
            ])}
            {select("artists", "Артистов в месяц", [
              "Пока нет",
              ...ONBOARDING_ARTIST_OPTIONS,
            ])}
            {select("orders", "Заказов в месяц", [
              "1–5",
              "6–10",
              "11–20",
              "21–50",
              "Больше 50",
            ])}
            {select("releaseMode", "Выпускаешь музыку?", PARTNER_RELEASE_MODES)}
            {select("releases", "Релизов в месяц", ONBOARDING_RELEASE_OPTIONS)}
          </div>
          {multiple("tools", "Что для тебя важнее всего?", [
            "Работа с клиентами",
            "Публичная витрина",
            "Дистрибуция",
            "Услуги",
            "Портфолио",
            "Telegram и VK",
            "Аналитика",
            "Развитие бренда",
          ])}
        </>
      )}
    </div>
  );
}
