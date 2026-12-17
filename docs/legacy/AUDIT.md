# ICECREAMMUSIC LEGACY — аудит репозитория

Дата: 2026-12-15. Ветка: `legacy/achievements` (создана от `codex/partners-v2` @ 5147e28; незакоммиченная
работа Partners 2.0 осталась в рабочей копии нетронутой).

## Архитектура

| Слой | Что есть | Как используется в Legacy |
|---|---|---|
| Frontend | Next.js App Router (`src/app`), React-клиенты в `src/components`, Tailwind, тёмная тема по умолчанию | Новые страницы `/dashboard/career`, `/dashboard/partner/legacy`, `/admin/legacy`, публичная `/legacy/p/[token]` |
| Backend | Route handlers `src/app/api/**`, бизнес-логика в `src/lib/*.ts` | Новый модуль `src/lib/legacy/*`, API `/api/legacy/*`, `/api/admin/legacy/*` |
| БД | PostgreSQL, схема `icecream`, Prisma 5 (`prisma/schema.prisma`). Новые таблицы последних месяцев (рефералы, рулетка, партнёры) создаются **сырыми SQL-миграциями «safe to run twice»** и читаются через `$queryRaw` | Legacy следует тому же паттерну: одна миграция `20261215120000_legacy_core`, без изменений `schema.prisma` |
| Авторизация | next-auth (`src/lib/auth.ts`), `session.user.id`, `session.user.role === "ADMIN"`; `requireAdminSession()` | Переиспользована без изменений |
| Планировщик | In-app таймеры в `src/instrumentation-node.ts` (только production, `DISABLE_IN_APP_CRON`) + `/api/cron/*` | Добавлен `startLegacyTimer()` (выключен, пока не включён флаг `LEGACY_ENABLED`) |
| Локальная БД | `localhost:5433` — **ssh-туннель к production** | Миграции и тестовые записи выполнялись в защищённых тестовых базах на 55443 и 55444. Рабочий пересчёт требует согласования |

## Пользователи, роли, артисты

* `user` — единая модель для артиста; **нет `createdAt`**. Дата регистрации в данных отсутствует; существующий код
  использует `emailVerified` как «joinedAt». Legacy берёт стаж от *самой ранней подтверждённой даты*
  (`emailVerified`, дата первого выпущенного релиза) — это никогда не раньше настоящей регистрации, поэтому стажевые
  награды не выдаются авансом.
* Роль администратора — `user.isAdmin` → `session.user.role`.
* Профиль артиста: `avatar`, `country`, соцсети (`telegram`, `vk`, `personalSiteUrl`).
* Telegram-привязка: `oauth_accounts(provider = 'telegram')`.

## Партнёры и студии

* `partner_accounts` (сырые SQL, `user_id` уникален) — партнёр-лейбл; статус `active|disabled`. Прогресс Partner Legacy
  принадлежит партнёрскому аккаунту (ключ — `user_id` владельца аккаунта; одна организация = один аккаунт).
* Partners 2.0 (**ещё не закоммичено**, таблицы созданы миграциями `20261213*`): `partner_showcases` (+ services,
  portfolio, moderation), `partner_requests` (+ history), `partner_showcase_views`, `partner_showcase_attributions`,
  `partner_projects` (+ messages, files, reviews). Legacy читает их только через `$queryRaw` с защитой от отсутствия
  таблицы: пока Partners 2.0 не выкачен, соответствующие показатели «недоступны», а не нули.
* `studios`/`partner_studio_slots` — студии (подключение настраивается в партнёрской студии).

## Релизы, модерация, дистрибуция

* `release` + `track`. Статус `verification_status` (`moderating|approved|rejected`) + `confirmed` (оплата) +
  жизненный цикл в `roles` JSON (`lifecycleState`, `timeline.{createdAt,submittedAt,approvedAt,rejectedAt,changesRequestedAt}`,
  `resubmission.sourceReleaseId`, копии — `readReleaseCopySourceId`, удаление — `release-deletion-state`).
* В Legacy для выпуска дополнительно требуется доказательство выхода: проверенная и доступная ссылка на площадку
  или положительные прослушивания в отчёте DSP после даты выпуска. Оплата, одобрение и прошедшая дата сами по себе
  XP за выпуск не дают. Legacy исключает скрытые, удалённые и повторно отправленные копии, дубли схлопываются по UPC.
* Копия одобренного релиза сливается в оригинал (`mergeResubmittedCopyIntoSource`) — обновление не считается новым релизом.
* `release_platform_matches(status='ok')` с отметкой проверки и отчёты DSP образуют набор площадок для A007.
  Коды и названия из справочника платформ нормализуются, неизвестные обозначения в счётчик не входят.
* Доставка на площадку (`dspDeliveryConfirmation`) не записывается — доставку как публикацию не считаем.

## Аналитика прослушиваний и география

* `analytics_report_snapshots` (release × день × страна × платформа). Одна строка на день; разные окна импорта
  (7/30/180/365) различаются **часом** `report_date` (`applyAnalyticsPeriodVariant`). Чтобы не считать один день
  дважды, Legacy берёт `MAX(streams)` по (релиз, день, страна, платформа).
* `analytics_track_snapshots` — по ISRC (треки), `analytics_daily_summaries`, `analytics_platform_summaries`.
* Аннулированные/накрученные прослушивания отдельно не помечаются: используется то, что лежит в подтверждённых отчётах.
* Страны: `src/lib/countries.ts` (ISO + русские названия). Справочник регионов добавлен в `src/lib/legacy/regions.ts`.

## Финансы и выплаты

* `royalty_transactions` (net_amount, currency, `reversed_at`) — подтверждённые начисления из импортов; Legacy суммирует
  только `reversed_at IS NULL` и только `RUB` (нормализации валют в проекте нет — суммы в разных валютах не складываются).
* `payoutRequest` / `payouts` со статусом `PAID` — завершённые выплаты.
* Комиссия — только для админа (правило проекта); Legacy комиссию не показывает и не использует.

## Продвижение

* Питчинг: `promo_submissions` (A077). Плейлисты: `playlist_placements` (без признака «редакторский» → A079/A080 ждут модуля).
* Смарт-ссылки: `promo_links` (shortName) + `smart_link_events(type view|click, visitor_hash)`.
* Snippet Studio (`/dashboard/video-snippets`) рендерит в браузере и **ничего не сохраняет** → A081/A082 ждут модуля.

## Профессиональные инструменты

* Проверка релиза `/api/releases/check` (`checkReleaseOnServer`) — «Nothing is saved». Legacy записывает событие
  успешной проверки с этого момента (без исторического пересчёта).
* Тексты: `track.text`, синхронизированные TTML: `track.text_sync`.
* AI: `ai_generations`, `analytics-ai-service` — история AI-анализа треков/отчётов не сохраняется → A102/A103 ждут модуля.
* GLAZE: `plugin_trials` + лицензия, выдаваемая при входе плагина (не хранится как «активация») → A105 ждёт модуля.
* Рабочие проекты Partners 2.0 → `partner_projects.release_id` (A104, P031–P040).

## Рефералы

* `referral_codes`, `referrals` (CHECK `referrer_id <> referred_id`, `revoked_at`), бонусы, лестница.
* Партнёрская атрибуция: `partner_showcase_attributions`.

## Уведомления и Telegram

* Кабинетный бот `@icecreammusictrackbot` (`src/lib/telegram-app-bot.ts`, webhook `/api/telegram/app-bot`), отправка
  через relay (`TELEGRAM_API_BASE`, `X-Relay-Secret`). Legacy добавляет команду `/career` и собственную отправку
  уведомлений через тот же relay и ту же привязку `oauth_accounts`.
* Дашборд-уведомления (`dashboard-notification-service.ts`) изменены незакоммиченной работой Partners 2.0 — Legacy их
  не трогает и ведёт свою очередь `legacy_notifications`.

## Админ-панель

* `/admin/*` с `admin-sidebar.tsx`; аудит `adminLog` в схеме отсутствует (`createAdminLog` — no-op) → у Legacy свой
  журнал `legacy_admin_audit`.

## Дизайн-система

* Тёмный интерфейс, фиолетовый акцент `#7b3df5`, карточки `rounded-2xl` с полупрозрачными рамками, `lucide-react`.
  Legacy-эмблемы — собственная SVG-библиотека (`src/components/legacy/emblem.tsx`), не эмодзи и не иконки Lucide.

## Отсутствующие модули (ачивки хранятся в каталоге, но неактивны)

| Модуль | Ачивки |
|---|---|
| Сохранённые сниппеты | A081, A082 |
| Сохранённый AI-анализ / AI-отчёты | A102, A103 |
| Учёт активаций лицензий GLAZE | A105 |
| Редакторские плейлисты (признак) | A079, A080 |
| Промокампании (отдельная сущность) | A076 |
| Кредиты на чужих релизах по user id | A092, A093 |
| Страна соавторов | A090 |
| Часовой пояс пользователя | A116 |
| Дата регистрации | A118 |
| Отзывы/оценки партнёров | P056 |
| Рабочий график партнёра / срок ответа | P051, P052 |
