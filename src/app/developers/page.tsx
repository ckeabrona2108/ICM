import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "API для партнёров — ICECREAMMUSIC",
  description: "API White Label: артисты, релизы, статистика, отчёты, заявки и вебхуки.",
  robots: { index: false, follow: false }
};

const BASE = "https://www.icecreammusic.net/api/v1";

function Code({ children }: { children: string }) {
  return <pre className="mt-3 overflow-x-auto rounded-2xl bg-black/40 p-4 text-[12.5px] leading-relaxed text-white/85">{children}</pre>;
}

function Endpoint({ method, path, text, example }: { method: string; path: string; text: string; example?: string }) {
  return (
    <section className="rounded-[22px] border border-white/[0.07] bg-white/[0.03] p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-lg px-2 py-0.5 text-[12px] font-bold ${method === "GET" ? "bg-emerald-400/15 text-emerald-200" : "bg-sky-400/15 text-sky-200"}`}>{method}</span>
        <code className="text-[14px] text-white">{path}</code>
      </div>
      <p className="mt-2 text-[14px] leading-relaxed text-white/65">{text}</p>
      {example ? <Code>{example}</Code> : null}
    </section>
  );
}

/** Public reference of the partner API (not in the sitemap: partners get the link in their cabinet). */
export default function DevelopersPage() {
  return (
    <main className="min-h-screen bg-[#0b0c12] px-4 py-12 text-white sm:px-8">
      <div className="mx-auto grid max-w-[880px] gap-6">
        <header>
          <p className="text-[13px] uppercase tracking-[0.2em] text-white/40">API и White Label</p>
          <h1 className="mt-2 text-[34px] font-semibold tracking-tight">API для партнёров</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-white/65">
            Ваш сайт получает артистов, релизы со статусами, UPC, ISRC и смарт-ссылками, статистику, квартальные отчёты и принимает заявки. Ключ создаётся в кабинете партнёра: «Моя платформа → API и сайт».
          </p>
        </header>

        <section className="rounded-[22px] border border-white/[0.07] bg-white/[0.03] p-5">
          <h2 className="text-[18px] font-semibold">Как подключиться</h2>
          <ul className="mt-3 grid gap-2 text-[14px] leading-relaxed text-white/70">
            <li>Адрес: <code>{BASE}</code></li>
            <li>Ключ — в заголовке <code>Authorization: Bearer icm_live_…</code>. Храните его только на сервере, не в коде страницы.</li>
            <li>Тестовый ключ <code>icm_test_…</code> читает всё, а запись (POST) только проверяет данные и ничего не сохраняет — в ответе будет <code>&quot;test&quot;: true</code>.</li>
            <li>До 120 запросов в минуту на ключ. Ошибки: <code>{`{ "error": { "code": "...", "message": "..." } }`}</code>.</li>
            <li>Подписка не оплачена дольше трёх дней — работает только чтение, запись отвечает <code>402 subscription_inactive</code>.</li>
            <li>Списки: <code>?limit=50&amp;offset=0</code> (до 200).</li>
          </ul>
          <Code>{`curl ${BASE}/me \\\n  -H "Authorization: Bearer icm_live_ВАШ_КЛЮЧ"`}</Code>
        </section>

        <Endpoint method="GET" path="/me" text="Ваш кабинет: название, адрес, ссылка регистрации артистов, тариф и до какого числа оплачен, цены для артистов." />
        <Endpoint method="GET" path="/artists" text="Артисты, зарегистрированные на вашем адресе: имя, email, дата регистрации, подписан ли текущий договор, сколько релизов." />
        <Endpoint
          method="GET"
          path="/releases?status=approved"
          text="Релизы ваших артистов. status: awaiting_payment — ждёт оплаты артистом, review — ждёт вашей проверки, returned — вы вернули артисту, moderation — на нашей модерации, approved — принят, changes_required — модерация просит правки, rejected — отклонён. Без status — все."
          example={`{
  "total": 1,
  "items": [{
    "id": "…", "title": "Лёд", "performer": "Artist", "type": "single",
    "releaseDate": "2027-01-20", "coverUrl": "https://…", "status": "approved",
    "upc": "0123456789012", "smartLink": "https://www.icecreammusic.net/l/…",
    "artist": { "id": "…", "name": "…" }, "priceRub": 500, "paid": true
  }]
}`}
        />
        <Endpoint method="GET" path="/releases/{id}" text="Один релиз и его треки: название, позиция, ISRC." />
        <Endpoint
          method="GET"
          path="/stats?from=2026-11-01&to=2026-11-30&releaseId=…"
          text="Прослушивания из отчётов площадок по вашим релизам: всего, по дням, площадкам, странам и релизам. Период — до года; без дат — последние 30 дней. Площадки присылают данные с задержкой."
        />
        <Endpoint method="GET" path="/reports" text="Квартальные отчёты о роялти, которые мы начисляем вам: квартал, сумма, статус, разбивка по площадкам." />
        <Endpoint
          method="POST"
          path="/applications"
          text="Заявка с вашего сайта (форма «Хочу выпуститься»). Появится в кабинете во вкладке «Артисты» и придёт вебхуком application.created."
          example={`curl -X POST ${BASE}/applications \\
  -H "Authorization: Bearer icm_live_ВАШ_КЛЮЧ" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"Иван","contact":"@ivan","message":"Хочу выпустить EP","source":"tilda"}'`}
        />
        <Endpoint method="GET" path="/applications" text="Заявки с сайта, новые сверху." />

        <section className="rounded-[22px] border border-white/[0.07] bg-white/[0.03] p-5">
          <h2 className="text-[18px] font-semibold">Вебхуки</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-white/65">
            Укажите адрес в кабинете — мы пришлём POST с JSON <code>{`{ event, createdAt, data }`}</code>. События: artist.joined, release.submitted, release.paid, release.sent, release.returned, release.approved, release.changes_required, release.rejected, application.created, test.
          </p>
          <p className="mt-2 text-[14px] leading-relaxed text-white/65">
            Заголовок <code>X-ICM-Signature: t=…,v1=…</code>: v1 — HMAC-SHA256 от строки <code>t + &quot;.&quot; + тело</code> вашим секретом. Сравните и отбросьте запросы старше 5 минут.
          </p>
          <Code>{`// Node.js
const crypto = require("crypto");
function verify(header, body, secret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const expected = crypto.createHmac("sha256", secret).update(t + "." + body).digest("hex");
  const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300;
  return fresh && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}`}</Code>
        </section>

        <section className="rounded-[22px] border border-white/[0.07] bg-white/[0.03] p-5">
          <h2 className="text-[18px] font-semibold">Виджет для Tilda</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-white/65">
            Без ключа и программиста: вставьте в блок «HTML-код» (T123). Покажет ваши вышедшие релизы со смарт-ссылками и кнопки «Войти» и «Стать артистом».
          </p>
          <Code>{`<div data-icm-label="ваш-адрес" data-show="releases,buttons" data-theme="dark" data-limit="12"></div>
<script src="https://www.icecreammusic.net/widgets/label.js" async></script>`}</Code>
        </section>

        <p className="text-[13px] text-white/40">
          Загрузка релизов идёт через кабинет артиста на вашем адресе — с проверкой аудио, обложки и метаданных. <Link href="/dashboard/partner/platform?tab=api" className="underline-offset-4 hover:underline">Ключи и вебхуки</Link>
        </p>
      </div>
    </main>
  );
}
