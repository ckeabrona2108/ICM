"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCircle2, Copy, FileUp, Loader2 } from "lucide-react";

import {
  call,
  cardClass,
  CopyField,
  errorText,
  fieldText,
  formatDate,
  ghostButton,
  inputClass,
  labelClass,
  Notice,
  primaryButton,
  Segmented,
  textareaClass,
  uploadPlatformFile
} from "@/components/dashboard/partner-platform-ui";

export interface ContractView {
  title: string;
  text: string;
  source: "template" | "text" | "file";
  terms: { artistShare: number; termYears: number; payoutPeriod: "quarter" | "half" | "year" };
  template: { companyName: string; companyDetails: string; city: string } | null;
  file: { url: string; name: string } | null;
  version: string;
  updatedAt: string;
  review: { status: "pending" | "approved" | "rejected"; note: string | null; at: string | null };
}

export interface CashierView {
  provider: "yookassa" | "tbank" | "robokassa" | "manual";
  login: string;
  instructions: string | null;
  connectedAt: string;
}

export interface MailView {
  replyTo: string | null;
  smtp: { host: string; port: number; secure: boolean; user: string; fromEmail: string } | null;
}

export interface DomainView {
  host: string;
  status: "requested" | "active";
  checkedAt: string | null;
  checkError: string | null;
}

type Section = "contract" | "cashier" | "mail" | "telegram" | "domain";

export interface LabelBotView {
  username: string;
  linked: number;
  connectedAt: string;
}

function useSaver() {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);
  async function save(kind: string, body: Record<string, unknown>, ok: string | ((data: Record<string, unknown>) => string)): Promise<boolean> {
    setBusy(kind);
    setMessage(null);
    const result = await call("/api/partner/platform/settings", "PATCH", body);
    setBusy(null);
    if (!result.ok) {
      setMessage({ tone: "error", text: errorText(result.data, "Не удалось сохранить.") });
      return false;
    }
    setMessage({ tone: "ok", text: typeof ok === "function" ? ok(result.data) : ok });
    router.refresh();
    return true;
  }
  return { busy, message, setMessage, save };
}

export function PlatformSettings(props: {
  brandName: string;
  contract: ContractView | null;
  liveVersion: string | null;
  cashier: CashierView | null;
  prices: { single: number; ep: number; album: number };
  webhookUrl: string;
  mail: MailView;
  partnerEmail: string;
  domain: DomainView | null;
  address: string;
  domainTarget: string;
  bot: LabelBotView | null;
}) {
  const [section, setSection] = React.useState<Section>("contract");
  return (
    <div className="grid gap-5">
      <Segmented
        value={section}
        onChange={setSection}
        options={[
          { id: "contract", label: "Договор" },
          { id: "cashier", label: "Касса и цены" },
          { id: "mail", label: "Почта" },
          { id: "telegram", label: "Telegram-бот" },
          { id: "domain", label: "Домен" }
        ]}
      />
      {section === "contract" ? <ContractSection brandName={props.brandName} contract={props.contract} liveVersion={props.liveVersion} /> : null}
      {section === "cashier" ? <CashierSection cashier={props.cashier} prices={props.prices} webhookUrl={props.webhookUrl} /> : null}
      {section === "mail" ? <MailSection mail={props.mail} partnerEmail={props.partnerEmail} brandName={props.brandName} /> : null}
      {section === "telegram" ? <TelegramSection bot={props.bot} brandName={props.brandName} /> : null}
      {section === "domain" ? <DomainSection domain={props.domain} address={props.address} target={props.domainTarget} /> : null}
    </div>
  );
}

// ---------- contract ----------

const REVIEW_LABEL = { pending: "На проверке у ICECREAMMUSIC", approved: "Согласован — артисты подписывают его", rejected: "Нужно поправить" } as const;

function ContractSection({ brandName, contract, liveVersion }: { brandName: string; contract: ContractView | null; liveVersion: string | null }) {
  const { busy, message, setMessage, save } = useSaver();
  const [source, setSource] = React.useState<ContractView["source"]>(contract?.source ?? "template");
  const [share, setShare] = React.useState(String(contract?.terms.artistShare ?? 70));
  const [years, setYears] = React.useState(String(contract?.terms.termYears ?? 3));
  const [period, setPeriod] = React.useState<ContractView["terms"]["payoutPeriod"]>(contract?.terms.payoutPeriod ?? "quarter");
  const [companyName, setCompanyName] = React.useState(contract?.template?.companyName ?? "");
  const [companyDetails, setCompanyDetails] = React.useState(contract?.template?.companyDetails ?? "");
  const [city, setCity] = React.useState(contract?.template?.city ?? "");
  const [title, setTitle] = React.useState(contract?.source === "text" ? contract.title : "Лицензионный договор");
  const [text, setText] = React.useState(contract?.source === "text" ? contract.text : "");
  const [file, setFile] = React.useState<{ url: string; name: string } | null>(contract?.file ?? null);
  const [uploading, setUploading] = React.useState(false);

  async function submit() {
    if (liveVersion && !window.confirm("Новая редакция уйдёт к нам на проверку (обычно до одного рабочего дня). После согласования все артисты подпишут её заново. Отправить?")) return;
    await save(
      "contract",
      {
        section: "contract",
        source,
        title,
        text,
        terms: { artistShare: Number(share), termYears: Number(years), payoutPeriod: period },
        template: { companyName, companyDetails, city },
        file
      },
      "Договор отправлен на проверку. Мы напишем, как только согласуем."
    );
  }

  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-white">Договор с артистами</h2>
          <p className="mt-1 max-w-[620px] text-[13px] leading-relaxed text-white/50">
            Артист видит короткую карточку с главными условиями, полный текст и подписывает в кабинете (ФИО + согласие, мы храним версию, время и IP).
            Каждую новую редакцию мы проверяем — пока она на проверке, действует прошлая.
          </p>
        </div>
        {contract ? (
          <span
            className={`rounded-full px-3 py-1 text-[12.5px] ${
              contract.review.status === "approved" ? "bg-emerald-400/15 text-emerald-200" : contract.review.status === "rejected" ? "bg-rose-400/15 text-rose-200" : "bg-[color-mix(in_srgb,var(--ux-accent)_20%,transparent)] text-white/85"
            }`}
          >
            {REVIEW_LABEL[contract.review.status]}
          </span>
        ) : null}
      </div>
      {contract?.review.status === "rejected" && contract.review.note ? <div className="mt-3"><Notice tone="warn">Комментарий ICECREAMMUSIC: {contract.review.note}</Notice></div> : null}

      <h3 className="mt-6 text-[14px] font-semibold text-white">1. Главные условия</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <label className={labelClass}>
          Доля артиста, %
          <input value={share} onChange={(event) => setShare(event.target.value.replace(/\D/gu, "").slice(0, 3))} inputMode="numeric" className={`${inputClass} ${fieldText}`} />
        </label>
        <label className={labelClass}>
          Срок, лет
          <input value={years} onChange={(event) => setYears(event.target.value.replace(/\D/gu, "").slice(0, 2))} inputMode="numeric" className={`${inputClass} ${fieldText}`} />
        </label>
        <label className={labelClass}>
          Выплаты
          <select value={period} onChange={(event) => setPeriod(event.target.value as typeof period)} className={`${inputClass} ${fieldText}`}>
            <option value="quarter">Раз в квартал</option>
            <option value="half">Раз в полгода</option>
            <option value="year">Раз в год</option>
          </select>
        </label>
      </div>
      <p className="mt-2 text-[12.5px] text-white/40">По доле мы считаем, сколько вы должны каждому артисту, в разделе «Выплаты артистам».</p>

      <h3 className="mt-6 text-[14px] font-semibold text-white">2. Текст договора</h3>
      <div className="mt-2">
        <Segmented
          value={source}
          onChange={setSource}
          options={[
            { id: "template", label: "Наш шаблон" },
            { id: "file", label: "Свой файл PDF" },
            { id: "text", label: "Свой текст" }
          ]}
        />
      </div>
      {source === "template" ? (
        <div className="mt-3 grid gap-3">
          <p className="text-[13px] text-white/55">
            Лицензионный договор-оферта для цифровой дистрибуции: права остаются у артиста, ваша доля и срок подставятся сами. Впишите только данные компании — договор с ними
            согласовывается быстрее всего.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>
              Сторона договора
              <input value={companyName} onChange={(event) => setCompanyName(event.target.value)} placeholder={`ИП Иванов Иван Иванович или ООО «${brandName}»`} className={`${inputClass} ${fieldText}`} />
            </label>
            <label className={labelClass}>
              Город
              <input value={city} onChange={(event) => setCity(event.target.value)} placeholder="г. Москва" className={`${inputClass} ${fieldText}`} />
            </label>
          </div>
          <label className={labelClass}>
            Реквизиты
            <textarea value={companyDetails} onChange={(event) => setCompanyDetails(event.target.value)} placeholder={"ИНН, ОГРН / ОГРНИП\nАдрес\nПочта для связи"} className={`${textareaClass} ${fieldText}`} />
          </label>
        </div>
      ) : null}
      {source === "file" ? (
        <div className="mt-3 grid gap-2">
          <label className={`${ghostButton} w-fit cursor-pointer`}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} {file ? "Заменить файл" : "Загрузить PDF"}
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              onChange={async (event) => {
                const picked = event.target.files?.[0];
                event.target.value = "";
                if (!picked) return;
                setUploading(true);
                setMessage(null);
                try {
                  setFile({ url: await uploadPlatformFile(picked), name: picked.name });
                } catch (error) {
                  setMessage({ tone: "error", text: error instanceof Error ? error.message : "Не удалось загрузить файл." });
                } finally {
                  setUploading(false);
                }
              }}
            />
          </label>
          {file ? (
            <a href={file.url} target="_blank" rel="noreferrer" className="text-[13px] text-white/70 underline underline-offset-4">
              {file.name}
            </a>
          ) : (
            <p className="text-[12.5px] text-white/40">PDF до 15 МБ. Артист увидит его прямо в кабинете и сможет скачать.</p>
          )}
        </div>
      ) : null}
      {source === "text" ? (
        <div className="mt-3 grid gap-3">
          <label className={labelClass}>
            Название
            <input value={title} onChange={(event) => setTitle(event.target.value)} className={`${inputClass} ${fieldText}`} maxLength={160} />
          </label>
          <label className={labelClass}>
            Текст
            <textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="Вставьте договор целиком" className={`${textareaClass} ${fieldText} min-h-[320px]`} />
          </label>
        </div>
      ) : null}

      {message ? <div className="mt-4"><Notice tone={message.tone}>{message.text}</Notice></div> : null}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={submit} disabled={busy !== null || uploading} className={primaryButton}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Отправить на согласование
        </button>
        {contract ? <span className="text-[12.5px] text-white/40">Последняя редакция {formatDate(contract.updatedAt)}{liveVersion && liveVersion !== contract.version ? " · артисты пока подписывают прошлую" : ""}</span> : null}
      </div>
    </section>
  );
}

// ---------- cashier and prices ----------

const PROVIDERS: Array<{ id: CashierView["provider"]; label: string; hint: string }> = [
  { id: "yookassa", label: "ЮKassa", hint: "Карты, СБП, SberPay, ЮMoney" },
  { id: "tbank", label: "Т-Касса", hint: "Интернет-эквайринг Т-Банка" },
  { id: "robokassa", label: "Robokassa", hint: "Подходит самозанятым и ИП" },
  { id: "manual", label: "Свои реквизиты", hint: "Любой банк и любая страна: перевод, карта, своя ссылка на оплату. Вы подтверждаете" }
];

function CashierSection({ cashier, prices, webhookUrl }: { cashier: CashierView | null; prices: { single: number; ep: number; album: number }; webhookUrl: string }) {
  const { busy, message, save } = useSaver();
  const [provider, setProvider] = React.useState<CashierView["provider"]>(cashier?.provider ?? "yookassa");
  const [login, setLogin] = React.useState(cashier?.provider === provider ? cashier.login : "");
  const [secret, setSecret] = React.useState("");
  const [secret2, setSecret2] = React.useState("");
  const [instructions, setInstructions] = React.useState(cashier?.instructions ?? "");
  const [single, setSingle] = React.useState(String(prices.single));
  const [ep, setEp] = React.useState(String(prices.ep));
  const [album, setAlbum] = React.useState(String(prices.album));
  const connected = cashier?.provider === provider;

  const fields =
    provider === "yookassa"
      ? { login: "shopId", secret: "Секретный ключ (live_… или test_…)", secret2: null, where: "ЮKassa → Интеграция → Ключи API; уведомления: Интеграция → HTTP-уведомления, событие payment.succeeded" }
      : provider === "tbank"
        ? { login: "TerminalKey", secret: "Пароль терминала", secret2: null, where: "Т-Бизнес → Интернет-эквайринг → Магазины → Терминалы. Адрес уведомлений мы передаём с каждым платежом сами" }
        : provider === "robokassa"
          ? { login: "Идентификатор магазина", secret: "Пароль №1", secret2: "Пароль №2", where: "Robokassa → Мои магазины → Технические настройки; Result URL — адрес ниже, метод POST, алгоритм MD5" }
          : null;

  return (
    <div className="grid gap-5">
      <section className={cardClass}>
        <h2 className="text-[18px] font-semibold text-white">Касса</h2>
        <p className="mt-1 text-[13px] text-white/50">
          Артисты платят вам напрямую — мы эти деньги не видим и не держим. Есть ЮKassa, Т-Касса или Robokassa — подключите ключи, и оплата будет картой прямо в кабинете. Нет российской кассы (например, вы в Армении или Казахстане) — выберите «Свои реквизиты»: впишите свой банк, карту или ссылку на свою страницу оплаты, а поступление подтверждаете сами.
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-4">
          {PROVIDERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setProvider(item.id);
                setLogin(cashier?.provider === item.id ? cashier.login : "");
              }}
              className={`rounded-2xl border p-3 text-left transition ${provider === item.id ? "border-white/60 bg-white/[0.08]" : "border-white/[0.08] hover:bg-white/[0.04]"}`}
            >
              <div className="flex items-center justify-between text-[14px] font-semibold text-white">
                {item.label}
                {cashier?.provider === item.id ? <span className="rounded-full bg-emerald-400/20 px-2 text-[11px] text-emerald-200">подключена</span> : null}
              </div>
              <div className="mt-1 text-[12px] leading-snug text-white/50">{item.hint}</div>
            </button>
          ))}
        </div>

        {fields ? (
          <div className="mt-5 grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>
                {fields.login}
                <input value={login} onChange={(event) => setLogin(event.target.value)} className={`${inputClass} ${fieldText}`} autoComplete="off" />
              </label>
              <label className={labelClass}>
                {fields.secret}
                <input value={secret} onChange={(event) => setSecret(event.target.value)} type="password" placeholder={connected ? "сохранён — впишите, чтобы заменить" : ""} className={`${inputClass} ${fieldText}`} autoComplete="new-password" />
              </label>
              {fields.secret2 ? (
                <label className={labelClass}>
                  {fields.secret2}
                  <input value={secret2} onChange={(event) => setSecret2(event.target.value)} type="password" className={`${inputClass} ${fieldText}`} autoComplete="new-password" />
                </label>
              ) : null}
            </div>
            <p className="text-[12.5px] leading-relaxed text-white/45">Где взять: {fields.where}.</p>
            <div className="grid gap-1.5">
              <span className="text-[12px] uppercase tracking-[0.14em] text-white/45">Адрес для уведомлений кассы</span>
              <div className="max-w-[640px]"><CopyField value={webhookUrl} /></div>
            </div>
          </div>
        ) : (
          <div className="mt-5 grid gap-2">
            <label className={labelClass}>
              Как заплатить
              <textarea
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                placeholder={"Например:\nПеревод на карту 4000 0000 0000 0000 (Ameriabank, Ivan I.)\nили оплата на https://vashlabel.am/pay\nВ комментарии — название релиза"}
                className={`${textareaClass} ${fieldText}`}
              />
            </label>
            <p className="text-[12.5px] text-white/45">Любой банк, валюта и способ — как вам удобно. Ссылки с https:// у артиста будут кликабельными. Артист видит этот текст и кнопку «Я оплатил», вам приходит уведомление: проверьте поступление и нажмите «Оплата получена» во вкладке «Проверка».</p>
          </div>
        )}
        {message ? <div className="mt-4"><Notice tone={message.tone}>{message.text}</Notice></div> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void save(
                "cashier",
                { section: "cashier", provider, login, secret, secret2, instructions },
                provider === "manual" ? "Сохранено: артисты увидят ваши реквизиты." : "Касса подключена — проверили ключи."
              ).then((ok) => ok && (setSecret(""), setSecret2("")))
            }
            className={primaryButton}
          >
            {busy === "cashier" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {provider === "manual" ? "Сохранить" : "Проверить и подключить"}
          </button>
          {cashier ? (
            <button type="button" disabled={busy !== null} onClick={() => window.confirm("Отключить приём оплаты? Платные релизы нельзя будет оплатить.") && void save("off", { section: "cashier_off" }, "Касса отключена.")} className={ghostButton}>
              Отключить
            </button>
          ) : null}
        </div>
      </section>

      <section className={cardClass}>
        <h2 className="text-[18px] font-semibold text-white">Цены для артистов</h2>
        <p className="mt-1 text-[13px] text-white/50">Сколько артист платит вам за выпуск. 0 — бесплатно. Возвращённый на правки релиз повторно не оплачивается.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[
            ["Сингл", single, setSingle],
            ["EP", ep, setEp],
            ["Альбом", album, setAlbum]
          ].map(([label, value, set]) => (
            <label key={label as string} className={labelClass}>
              {label as string}, ₽
              <input value={value as string} onChange={(event) => (set as (next: string) => void)(event.target.value.replace(/\D/gu, "").slice(0, 6))} inputMode="numeric" className={`${inputClass} ${fieldText}`} />
            </label>
          ))}
        </div>
        <div className="mt-4">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void save("prices", { section: "prices", prices: { single: Number(single || 0), ep: Number(ep || 0), album: Number(album || 0) } }, "Цены сохранены.")}
            className={primaryButton}
          >
            Сохранить цены
          </button>
        </div>
      </section>
    </div>
  );
}

// ---------- mail ----------

function MailSection({ mail, partnerEmail, brandName }: { mail: MailView; partnerEmail: string; brandName: string }) {
  const { busy, message, setMessage, save } = useSaver();
  const [replyTo, setReplyTo] = React.useState(mail.replyTo ?? "");
  const [own, setOwn] = React.useState(Boolean(mail.smtp));
  const [host, setHost] = React.useState(mail.smtp?.host ?? "");
  const [port, setPort] = React.useState(String(mail.smtp?.port ?? 465));
  const [user, setUser] = React.useState(mail.smtp?.user ?? "");
  const [password, setPassword] = React.useState("");
  const [fromEmail, setFromEmail] = React.useState(mail.smtp?.fromEmail ?? "");
  const [testTo, setTestTo] = React.useState(partnerEmail);

  const presets: Array<[string, string, string]> = [
    ["Яндекс", "smtp.yandex.ru", "465"],
    ["Mail.ru", "smtp.mail.ru", "465"],
    ["Gmail", "smtp.gmail.com", "465"]
  ];

  return (
    <section className={cardClass}>
      <h2 className="text-[18px] font-semibold text-white">Письма артистам</h2>
      <p className="mt-1 max-w-[680px] text-[13px] leading-relaxed text-white/50">
        Все письма вашим артистам — восстановление пароля, коды, статусы релизов — приходят от «{brandName}». В тексте ваше название и ваш адрес кабинета, нашего имени нет.
        Подключите свою почту, чтобы письма шли с вашего адреса.
      </p>
      <div className="mt-4 grid gap-3">
        <label className={`${labelClass} max-w-[420px]`}>
          Почта для ответов артистов
          <input value={replyTo} onChange={(event) => setReplyTo(event.target.value)} placeholder={partnerEmail} className={`${inputClass} ${fieldText}`} />
        </label>
        <label className="flex items-center gap-2.5 text-[14px] text-white/80">
          <input type="checkbox" checked={own} onChange={(event) => setOwn(event.target.checked)} className="h-4 w-4 accent-white" />
          Отправлять с моей почты (SMTP)
        </label>
        {own ? (
          <div className="grid gap-3 rounded-2xl border border-white/[0.07] bg-black/15 p-4">
            <div className="flex flex-wrap gap-2">
              {presets.map(([label, presetHost, presetPort]) => (
                <button key={label} type="button" onClick={() => (setHost(presetHost), setPort(presetPort))} className="h-8 rounded-lg border border-white/10 px-3 text-[12.5px] text-white/75 hover:bg-white/[0.05]">
                  {label}
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
              <label className={labelClass}>
                Сервер
                <input value={host} onChange={(event) => setHost(event.target.value)} placeholder="smtp.yandex.ru" className={`${inputClass} ${fieldText}`} />
              </label>
              <label className={labelClass}>
                Порт
                <input value={port} onChange={(event) => setPort(event.target.value.replace(/\D/gu, "").slice(0, 5))} className={`${inputClass} ${fieldText}`} />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={labelClass}>
                Логин
                <input value={user} onChange={(event) => setUser(event.target.value)} placeholder="info@vashlabel.ru" className={`${inputClass} ${fieldText}`} autoComplete="off" />
              </label>
              <label className={labelClass}>
                Пароль приложения
                <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" placeholder={mail.smtp ? "сохранён" : ""} className={`${inputClass} ${fieldText}`} autoComplete="new-password" />
              </label>
              <label className={labelClass}>
                Адрес отправителя
                <input value={fromEmail} onChange={(event) => setFromEmail(event.target.value)} placeholder="info@vashlabel.ru" className={`${inputClass} ${fieldText}`} />
              </label>
            </div>
            <p className="text-[12.5px] text-white/45">Для Яндекса и Mail.ru нужен не обычный пароль, а «пароль приложения» из настроек безопасности почты.</p>
          </div>
        ) : null}
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void save(
                "mail",
                { section: "mail", mail: { replyTo, smtp: own ? { host, port: Number(port), user, password, fromEmail, secure: Number(port) === 465 } : null } },
                own ? "Сохранено. Отправьте тестовое письмо, чтобы проверить почту." : "Сохранено."
              ).then((ok) => ok && setPassword(""))
            }
            className={primaryButton}
          >
            Сохранить
          </button>
          <input value={testTo} onChange={(event) => setTestTo(event.target.value)} className={`${inputClass} max-w-[260px]`} aria-label="Куда прислать тест" />
          <button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              setMessage(null);
              await save("test", { section: "mail_test", to: testTo }, `Тестовое письмо отправлено на ${testTo}.`);
            }}
            className={ghostButton}
          >
            {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Отправить тест
          </button>
        </div>
      </div>
    </section>
  );
}

// ---------- domain ----------

function DomainSection({ domain, address, target }: { domain: DomainView | null; address: string; target: string }) {
  const { busy, message, save } = useSaver();
  const [host, setHost] = React.useState(domain?.host ?? "");
  const record = dnsRecordName(host);
  return (
    <section className={cardClass}>
      <h2 className="text-[18px] font-semibold text-white">Свой домен</h2>
      <p className="mt-1 max-w-[680px] text-[13px] leading-relaxed text-white/50">
        Сейчас кабинет работает на <b className="text-white/80">{address}</b>. Перенесите его на свой адрес — тогда артисты нигде не увидят чужого имени.
      </p>
      {domain?.status === "active" ? (
        <div className="mt-4"><Notice tone="ok">Подключён: кабинет открывается на https://{domain.host}. Сертификат продлевается сам.</Notice></div>
      ) : (
        <ol className="mt-4 grid gap-3 text-[13.5px] text-white/80">
          <li className="rounded-2xl border border-white/[0.07] bg-black/15 p-4">
            <b className="text-white">1.</b> Впишите адрес — поддомен вашего сайта, например <code>music.vashlabel.ru</code>.
            <div className="mt-3 flex flex-wrap gap-2">
              <input value={host} onChange={(event) => setHost(event.target.value)} placeholder="music.vashlabel.ru" className={`${inputClass} max-w-[360px]`} />
            </div>
          </li>
          <li className="rounded-2xl border border-white/[0.07] bg-black/15 p-4">
            <b className="text-white">2.</b> У регистратора домена (REG.RU, Timeweb, Beget, Cloudflare…) добавьте одну запись:
            {record.apex ? (
              <div className="mt-3"><Notice tone="info">Для основного домена такая запись не сработает — возьмите поддомен, например music.{record.zone}.</Notice></div>
            ) : (
              <>
                <div className="mt-3 grid max-w-[640px] overflow-hidden rounded-xl border border-white/[0.08] sm:grid-cols-[96px_minmax(0,1fr)_minmax(0,1.6fr)]">
                  <DnsCell label="Тип" value="CNAME" />
                  <DnsCell label="Имя" value={record.name} copy />
                  <DnsCell label="Значение" value={target} copy />
                </div>
                <p className="mt-2.5 max-w-[640px] text-[12.5px] leading-relaxed text-white/45">
                  Значение одно и то же у всех лейблов — так и задумано: адрес кабинета мы узнаём по вашему домену. Если регистратор просит имя целиком, впишите {record.host}. В Cloudflare выключите проксирование (серое облако, «DNS only»).
                </p>
              </>
            )}
          </li>
          <li className="rounded-2xl border border-white/[0.07] bg-black/15 p-4">
            <b className="text-white">3.</b> Нажмите «Проверить». Мы увидим запись, выпустим сертификат и включим домен — сами, без заявок. Если запись только добавили, DNS может обновляться до пары часов.
          </li>
        </ol>
      )}
      {domain && domain.status !== "active" && domain.checkError ? <div className="mt-3"><Notice tone="info">{domain.checkError}{domain.checkedAt ? ` (проверено ${formatDate(domain.checkedAt, true)})` : ""}</Notice></div> : null}
      {message ? <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {domain?.status !== "active" ? (
          <button
            type="button"
            disabled={busy !== null || !host.trim()}
            onClick={() =>
              void save(host.trim() === domain?.host ? "check" : "domain", host.trim() === domain?.host ? { section: "domain_check" } : { section: "domain", host }, (data) =>
                typeof data.message === "string" ? data.message : "Сохранено."
              )
            }
            className={primaryButton}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Проверить
          </button>
        ) : null}
        {domain ? (
          <button type="button" disabled={busy !== null} onClick={() => window.confirm("Убрать свой домен? Кабинет вернётся на прежний адрес.") && void save("off", { section: "domain", host: null }, "Домен убран.")} className={ghostButton}>
            Убрать домен
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** The record's name as registrars want it: music.label.ru → «music»; label.ru itself can't take a CNAME. */
const SECOND_LEVEL_ZONES = new Set(["com.ru", "net.ru", "org.ru", "msk.ru", "spb.ru", "com.ua", "co.uk", "com.kz"]);
function dnsRecordName(input: string): { name: string; host: string; zone: string; apex: boolean } {
  const host = input.trim().toLowerCase().replace(/^https?:\/\//u, "").replace(/[/?#].*$/u, "").replace(/\.$/u, "") || "music.vashlabel.ru";
  const labels = host.split(".").filter(Boolean);
  const zoneSize = labels.length > 2 && SECOND_LEVEL_ZONES.has(labels.slice(-2).join(".")) ? 3 : 2;
  const zone = labels.slice(-zoneSize).join(".");
  if (labels.length <= zoneSize) return { name: "@", host, zone, apex: true };
  return { name: labels.slice(0, -zoneSize).join("."), host, zone, apex: false };
}

function DnsCell({ label, value, copy = false }: { label: string; value: string; copy?: boolean }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-1 border-white/[0.08] bg-black/25 px-3.5 py-2.5 [&:not(:first-child)]:border-t sm:[&:not(:first-child)]:border-l sm:[&:not(:first-child)]:border-t-0">
      <span className="text-[11px] uppercase tracking-[0.12em] text-white/40">{label}</span>
      <div className="flex min-h-7 min-w-0 items-center gap-2">
        <code className="min-w-0 flex-1 break-all font-mono text-[12.5px] leading-snug sm:text-[13.5px] text-white">{value}</code>
        {copy ? (
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(value).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              });
            }}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/55 transition-[background-color,transform] duration-150 ease-out hover:bg-white/[0.07] hover:text-white active:scale-[0.94]"
            aria-label={`Скопировать: ${label.toLowerCase()}`}
          >
            {copied ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
          </button>
        ) : null}
      </div>
    </div>
  );
}

// ---------- telegram ----------

function TelegramSection({ bot, brandName }: { bot: LabelBotView | null; brandName: string }) {
  const router = useRouter();
  const [token, setToken] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function send(body: Record<string, unknown>, key: string, ok: (data: Record<string, unknown>) => string) {
    setBusy(key);
    setMessage(null);
    const result = await call("/api/partner/platform/telegram", "POST", body);
    setBusy(null);
    if (!result.ok) return setMessage({ tone: "error", text: errorText(result.data, "Не удалось сохранить.") });
    setMessage({ tone: "ok", text: ok(result.data) });
    setToken("");
    router.refresh();
  }

  return (
    <section className={cardClass}>
      <h2 className="text-[18px] font-semibold text-white">Свой Telegram-бот</h2>
      <p className="mt-1 max-w-[680px] text-[13px] leading-relaxed text-white/50">
        Артисты получают уведомления о релизах, выплатах и сообщениях от вашего бота — с названием {brandName}. Без бота уведомления приходят только на почту и в кабинет.
      </p>
      {message ? <div className="mt-4"><Notice tone={message.tone}>{message.text}</Notice></div> : null}
      {bot ? (
        <div className="mt-5 grid gap-3 rounded-2xl bg-white/[0.04] p-4">
          <div className="flex flex-wrap items-center gap-2 text-[14px] text-white">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Подключён: <a href={`https://t.me/${bot.username}`} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">@{bot.username}</a>
          </div>
          <p className="text-[13px] text-white/55">Подключили уведомления: {bot.linked} {bot.linked % 10 === 1 && bot.linked % 100 !== 11 ? "артист" : bot.linked % 10 >= 2 && bot.linked % 10 <= 4 && (bot.linked % 100 < 12 || bot.linked % 100 > 14) ? "артиста" : "артистов"}. Артист включает их в своём кабинете кнопкой «Подключить Telegram».</p>
          <div>
            <button type="button" disabled={busy !== null} onClick={() => void send({ action: "disconnect" }, "disconnect", () => "Бот отключён. Уведомления снова идут только на почту и в кабинет.")} className={ghostButton}>
              {busy === "disconnect" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Отключить бота
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 grid gap-4">
          <ol className="grid gap-2 text-[13.5px] text-white/75">
            <li><span className="text-white/45">1.</span> Откройте <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">@BotFather</a> в Telegram и отправьте <code className="rounded bg-white/[0.08] px-1.5">/newbot</code>.</li>
            <li><span className="text-white/45">2.</span> Придумайте имя (например, «{brandName}») и адрес бота, который заканчивается на <code className="rounded bg-white/[0.08] px-1.5">bot</code>.</li>
            <li><span className="text-white/45">3.</span> BotFather пришлёт токен — длинную строку вида <code className="rounded bg-white/[0.08] px-1.5">1234567890:AAH…</code>. Вставьте её сюда.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <input value={token} onChange={(event) => setToken(event.target.value)} placeholder="Токен бота от @BotFather" aria-label="Токен бота" autoComplete="off" spellCheck={false} className={`${inputClass} h-11 min-w-0 flex-1 font-mono text-[13px]`} />
            <button type="button" disabled={busy !== null || token.trim().length < 20} onClick={() => void send({ action: "connect", token }, "connect", (data) => `Готово: @${String(data.username ?? "")} подключён. Теперь артисты могут включить уведомления.`)} className={primaryButton}>
              {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Подключить
            </button>
          </div>
          <p className="text-[12px] text-white/40">Токен хранится в зашифрованном виде и нужен только для отправки уведомлений.</p>
        </div>
      )}
    </section>
  );
}
