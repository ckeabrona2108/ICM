import type { AchievementDefinition, LegacyModule } from "./types";

/**
 * Which platform modules give Legacy trustworthy data today. An achievement that needs a module that is
 * not live stays in the catalog, is never evaluated and is hidden from the main collection.
 * Partner modules are also checked at runtime: if a table of Partners 2.0 is missing, its metrics are
 * reported as unavailable instead of zero.
 */
export const MODULE_STATUS: Record<LegacyModule, { live: boolean; note: string }> = {
  core: { live: true, note: "Аккаунт и Legacy" },
  releases: { live: true, note: "release + track; подтверждение выпуска по проверенной ссылке или отчёту DSP" },
  analytics: { live: true, note: "analytics_report_snapshots, MAX по дню между окнами импорта" },
  analytics_tracks: { live: true, note: "analytics_track_snapshots по ISRC" },
  geography: { live: true, note: "страны из analytics_report_snapshots + справочник регионов" },
  finance: { live: true, note: "royalty_transactions, только RUB, без сторнированных" },
  payouts: { live: true, note: "payoutRequest/payouts со статусом PAID" },
  smart_links: { live: true, note: "promo_links + smart_link_events" },
  telegram: { live: true, note: "oauth_accounts provider=telegram" },
  pitching: { live: true, note: "promo_submissions" },
  playlists: { live: true, note: "playlist_placements" },
  platform_links: { live: true, note: "Проверенные ссылки release_platform_matches status=ok и положительные данные отчётов DSP" },
  release_check_events: { live: true, note: "событие успешной проверки /api/releases/check, только с запуска Legacy" },
  lyrics: { live: true, note: "track.text / track.text_sync" },
  partner_projects: { live: true, note: "partner_projects (Partners 2.0), проверяется наличие таблицы" },
  partner_connect: { live: true, note: "Проверенные каналы, заявки, заказы и публикации внешних клиентов Partner Connect" },
  partner_accounts: { live: true, note: "partner_accounts" },
  partner_showcases: { live: true, note: "partner_showcases (Partners 2.0)" },
  partner_requests: { live: true, note: "partner_requests (Partners 2.0)" },
  partner_studio: { live: true, note: "partner_studio_slots / настройки студии" },
  referrals: { live: true, note: "referrals + partner_showcase_attributions" },
  presence_tracking: { live: true, note: "legacy_profiles.last_seen_at, только с запуска Legacy" },
  easter_egg: { live: true, note: "скрытая пасхалка в разделе «Моя карьера»" },
  snippets_saved: { live: true, note: "Отметка готового сниппета из Snippet Studio (релиз + начало фрагмента), только с запуска Legacy" },
  ai_reports: { live: false, note: "История AI-анализа и AI-отчётов не хранится" },
  glaze_activations: { live: false, note: "Активации лицензий GLAZE не записываются" },
  editorial_playlists: { live: true, note: "playlist_placements: размещения вносит редакция ICECREAMMUSIC, считаются разные плейлисты" },
  promo_campaigns: { live: false, note: "Нет отдельной сущности промокампании" },
  collab_credits: { live: false, note: "Кредиты на чужих релизах хранятся именами, не пользователями" },
  collab_countries: { live: false, note: "Страна соавторов неизвестна" },
  user_timezone: { live: false, note: "Часовой пояс пользователя не хранится" },
  registration_date: { live: false, note: "У пользователя нет даты регистрации" },
  partner_reviews: { live: false, note: "Системы отзывов нет (вне рамок задачи)" },
  partner_schedule: { live: true, note: "График и срок ответа из витрины; время ответа = первое действие партнёра по заявке в кабинете, по рабочим часам" }
};

export function isModuleLive(module: LegacyModule): boolean {
  return MODULE_STATUS[module]?.live ?? false;
}

/**
 * Taken out by the owner on 2026-12-17: they stay in the catalogue (ids never change) but are never
 * counted or shown, even if their data appears later.
 */
export const DROPPED_ACHIEVEMENTS: ReadonlySet<string> = new Set(["A090", "A092", "A102", "A103", "A105", "A116", "A118"]);

/** Live = every module it needs is live and the owner kept it. An admin can still switch a live achievement off. */
export function isDefinitionLive(definition: Pick<AchievementDefinition, "modules"> & { id?: string }): boolean {
  if (definition.id && DROPPED_ACHIEVEMENTS.has(definition.id)) return false;
  return definition.modules.every(isModuleLive);
}
