# Архитектура Legacy

Artist Legacy принадлежит существующему пользователю, Partner Legacy — активному партнёрскому аккаунту. Ключ в хранилище состоит из типа и UUID владельца.

Сборщики `metrics-artist.ts` и `metrics-partner.ts` преобразуют данные платформы в факты. `engine.ts` вычисляет прогресс по фиксированному реестру условий, `planner.ts` готовит начисления, а `store.ts` записывает их и журнал XP в транзакции. `view.ts` формирует ответ кабинета, `passport.ts` — снимок для выбранных публичных полей.

Миграция `20261215120000_legacy_core` добавляет `legacy_profiles`, `legacy_unlocks`, `legacy_xp_ledger`, `legacy_level_history`, `legacy_events`, `legacy_progress`, `legacy_definition_overrides`, `legacy_reward_settings`, `legacy_reward_grants`, `legacy_notifications`, `legacy_admin_audit`, `legacy_backfill_jobs` и `legacy_public_links` в схеме `icecream`.

Кабинет читает `GET /api/legacy?owner=ARTIST|PARTNER`. Отдельные маршруты управляют настройками, просмотренными уведомлениями и публичными ссылками. Админские маршруты живут в `/api/admin/legacy`. Публичный паспорт расположен по `/legacy/p/[token]`.

Для существующего AI предусмотрен компактный интерфейс `careerContextForAnalysis`. Он принимает серверный LegacyView, не включает финансовые достижения, исходники, имена и контакты. Передача этого контекста внешнему провайдеру требует отдельного подключения с согласием.
