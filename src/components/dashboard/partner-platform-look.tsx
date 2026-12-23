"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, ImageUp, Loader2, Trash2, Video } from "lucide-react";

import { call, cardClass, errorText, fieldText, inputClass, labelClass, Notice, primaryButton, uploadPlatformFile } from "@/components/dashboard/partner-platform-ui";
import type { PartnerPlatformTheme } from "@/lib/partner-platform";
import { PLATFORM_THEME_LIST, PLATFORM_THEME_SPECS } from "@/lib/partner-platform-themes";

export interface LookView {
  theme: PartnerPlatformTheme;
  loginTitle: string | null;
  loginText: string | null;
  backgroundUrl: string | null;
  backgroundVideoUrl: string | null;
  welcomeText: string | null;
}

function UploadButton({ label, accept, icon, onDone, onError }: { label: string; accept: string; icon: React.ReactNode; onDone: (url: string) => void; onError: (text: string) => void }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-2xl border border-white/10 px-4 text-[13.5px] text-white/85 hover:bg-white/[0.05]">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : icon} {label}
      <input
        type="file"
        accept={accept}
        className="sr-only"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setBusy(true);
          try {
            onDone(await uploadPlatformFile(file));
          } catch (error) {
            onError(error instanceof Error ? error.message : "Не удалось загрузить файл.");
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}

/** What the artist sees: the sign-in page and the cabinet, redrawn as the label clicks. */
function Preview({ look, brandName, logoUrl, accentColor }: { look: LookView; brandName: string; logoUrl: string | null; accentColor: string }) {
  const theme = PLATFORM_THEME_SPECS[look.theme];
  const ink = theme.light ? "#161828" : "#ffffff";
  const muted = theme.light ? "rgba(22,24,40,0.55)" : "rgba(255,255,255,0.55)";
  const panel = theme.light ? "rgba(255,255,255,0.92)" : "rgba(255,255,255,0.05)";
  const logo = logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- label logos live on any https host
    <img src={logoUrl} alt="" className="h-7 w-7 rounded-lg object-contain" />
  ) : (
    <span className="grid h-7 w-7 place-items-center rounded-lg text-[12px] font-bold text-white" style={{ background: accentColor }}>{brandName.slice(0, 1).toUpperCase()}</span>
  );
  return (
    <div className="grid gap-3">
      <div className="text-[12px] uppercase tracking-[0.14em] text-white/45">Страница входа</div>
      <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-white/10" style={{ background: theme.background }}>
        {look.backgroundVideoUrl ? (
          <video src={look.backgroundVideoUrl} autoPlay muted loop playsInline className="absolute inset-0 h-full w-full object-cover opacity-60" />
        ) : look.backgroundUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- uploaded background
          <img src={look.backgroundUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />
        ) : null}
        <div className="absolute inset-0" style={{ background: theme.light ? "linear-gradient(90deg,rgba(255,255,255,0.85),rgba(255,255,255,0.2))" : "linear-gradient(90deg,rgba(0,0,0,0.75),rgba(0,0,0,0.15))" }} />
        <div className="relative flex h-full flex-col justify-center gap-2 p-5">
          <div className="flex items-center gap-2 text-[12px] font-semibold" style={{ color: ink }}>{logo} {brandName}</div>
          <div className="text-[19px] font-semibold leading-tight" style={{ color: ink }}>{look.loginTitle || "Вход в кабинет артиста"}</div>
          <div className="max-w-[70%] text-[11.5px]" style={{ color: muted }}>{look.loginText || `Выпускайте музыку с ${brandName}`}</div>
          <div className="mt-1 grid w-[55%] gap-1.5">
            <div className="h-6 rounded-md" style={{ background: panel }} />
            <div className="h-6 rounded-md" style={{ background: panel }} />
            <div className="h-6 rounded-md text-center text-[10.5px] font-semibold leading-6" style={{ background: theme.light ? "#161828" : "#ffffff", color: theme.light ? "#ffffff" : "#000000" }}>Войти</div>
          </div>
        </div>
      </div>
      <div className="text-[12px] uppercase tracking-[0.14em] text-white/45">Кабинет артиста</div>
      <div className="relative aspect-[16/9] overflow-hidden rounded-2xl border border-white/10" style={{ background: theme.background }}>
        <div className="absolute right-0 top-0 h-40 w-40 rounded-full blur-3xl" style={{ background: theme.glow }} />
        <div className="relative flex h-full">
          <div className="grid w-[28%] min-w-0 content-start gap-1.5 overflow-hidden border-r p-3" style={{ borderColor: theme.light ? "rgba(22,24,40,0.08)" : "rgba(255,255,255,0.06)" }}>
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: ink }}>{logo}<span className="truncate">{brandName}</span></div>
            {["Главная", "Релизы", "Аналитика", "Смарт-ссылки", "Профиль"].map((item, index) => (
              <div key={item} className="rounded-md px-1.5 py-1 text-[9.5px]" style={{ color: index === 0 ? ink : muted, background: index === 0 ? panel : "transparent" }}>{item}</div>
            ))}
          </div>
          <div className="grid flex-1 content-start gap-2 p-3">
            <div className="text-[14px] font-semibold" style={{ color: ink }}>Привет, Иван</div>
            <div className="text-[9.5px]" style={{ color: muted }}>{look.welcomeText || `Ваш кабинет артиста ${brandName}: релизы, статусы и начисления.`}</div>
            <div className="grid gap-1 rounded-lg p-2" style={{ background: panel }}>
              {["Аккаунт создан", "Договор подписан", "Первый релиз"].map((step, index) => (
                <div key={step} className="flex items-center gap-1.5 text-[9.5px]" style={{ color: index < 2 ? muted : ink }}>
                  <span className="grid h-3 w-3 place-items-center rounded-full text-[7px]" style={{ background: index < 2 ? "#34d399" : ink, color: theme.light ? "#fff" : "#000" }}>{index < 2 ? "✓" : "3"}</span>
                  {step}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const ACCENT_PRESETS = ["#7c3aed", "#2563eb", "#0891b2", "#059669", "#d97706", "#e11d48", "#db2777", "#111827"];

/** Logo and brand colour: saved at once, shown on the sign-in page, in the artists' cabinet, letters and smart links. */
function BrandBlock({ brandName, logoUrl, accentColor, onMessage }: { brandName: string; logoUrl: string | null; accentColor: string; onMessage: (message: { tone: "ok" | "error"; text: string } | null) => void }) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState<"logo" | "remove" | "color" | null>(null);
  const [color, setColor] = React.useState(accentColor);
  React.useEffect(() => setColor(accentColor), [accentColor]);

  async function uploadLogo(file: File) {
    setBusy("logo");
    onMessage(null);
    const form = new FormData();
    form.append("file", file);
    const response = await fetch("/api/partner/branding", { method: "POST", body: form }).catch(() => null);
    const data = ((await response?.json().catch(() => null)) ?? {}) as { error?: string };
    setBusy(null);
    if (!response?.ok) return onMessage({ tone: "error", text: data.error ?? "Не удалось загрузить логотип." });
    onMessage({ tone: "ok", text: "Логотип обновлён — артисты уже видят его." });
    router.refresh();
  }

  async function removeLogo() {
    setBusy("remove");
    const result = await call("/api/partner/branding", "PATCH", { removeLogo: true });
    setBusy(null);
    onMessage(result.ok ? { tone: "ok", text: "Логотип убран — вместо него буква названия." } : { tone: "error", text: errorText(result.data, "Не получилось.") });
    router.refresh();
  }

  async function saveColor(next: string) {
    setColor(next);
    setBusy("color");
    const result = await call("/api/partner/platform/settings", "PATCH", { section: "accent", accentColor: next });
    setBusy(null);
    if (!result.ok) return onMessage({ tone: "error", text: errorText(result.data, "Не удалось сохранить цвет.") });
    router.refresh();
  }

  return (
    <>
      <h3 className="mt-6 text-[14px] font-semibold text-white">Логотип</h3>
      <p className="mt-1 text-[12.5px] text-white/45">Квадратный PNG, JPG или WebP, лучше на прозрачном фоне. Виден на входе, в кабинете артистов, в письмах и на смарт-ссылках.</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/10 bg-black/30">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- the label's own logo from our storage
            <img src={logoUrl} alt="" className="h-full w-full object-contain" />
          ) : (
            <span className="grid h-full w-full place-items-center text-[20px] font-bold text-white" style={{ background: color }}>{brandName.slice(0, 1).toUpperCase()}</span>
          )}
        </span>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void uploadLogo(file); }} />
        <button type="button" disabled={busy !== null} onClick={() => input.current?.click()} className="inline-flex h-11 items-center gap-2 rounded-2xl border border-white/10 px-4 text-[13.5px] text-white hover:bg-white/[0.06] disabled:opacity-50">
          {busy === "logo" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageUp className="h-4 w-4" />} {logoUrl ? "Заменить логотип" : "Загрузить логотип"}
        </button>
        {logoUrl ? (
          <button type="button" disabled={busy !== null} onClick={() => void removeLogo()} className="inline-flex h-11 items-center gap-2 rounded-2xl px-3 text-[13px] text-white/55 hover:text-white disabled:opacity-50">
            <Trash2 className="h-4 w-4" /> Убрать
          </button>
        ) : null}
      </div>

      <h3 className="mt-6 text-[14px] font-semibold text-white">Цвет бренда</h3>
      <p className="mt-1 text-[12.5px] text-white/45">Кнопки, выделения и плитка с буквой, если нет логотипа.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {ACCENT_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={busy !== null}
            onClick={() => void saveColor(preset)}
            aria-label={`Цвет ${preset}`}
            aria-pressed={color.toLowerCase() === preset}
            className={`h-9 w-9 rounded-full border-2 transition ${color.toLowerCase() === preset ? "border-white" : "border-transparent hover:border-white/40"}`}
            style={{ background: preset }}
          />
        ))}
        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-white/10 px-3 text-[12.5px] text-white/70 hover:bg-white/[0.06]">
          <input type="color" value={color} onChange={(event) => setColor(event.target.value)} onBlur={(event) => event.target.value !== accentColor && void saveColor(event.target.value)} className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0" />
          Свой
        </label>
        {busy === "color" ? <Loader2 className="h-4 w-4 animate-spin text-white/50" /> : null}
      </div>
    </>
  );
}

export function PlatformLook({ look: initial, brandName, logoUrl, accentColor, address }: { look: LookView; brandName: string; logoUrl: string | null; accentColor: string; address: string }) {
  const router = useRouter();
  const [look, setLook] = React.useState<LookView>(initial);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const change = (patch: Partial<LookView>) => setLook((current) => ({ ...current, ...patch }));
  const dirty = JSON.stringify(look) !== JSON.stringify(initial);

  async function save() {
    setBusy(true);
    setMessage(null);
    const result = await call("/api/partner/platform/settings", "PATCH", { section: "look", look });
    setBusy(false);
    if (!result.ok) return setMessage({ tone: "error", text: errorText(result.data, "Не удалось сохранить.") });
    setMessage({ tone: "ok", text: "Сохранено — артисты уже видят новое оформление." });
    router.refresh();
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_420px]">
      <section className={cardClass}>
        <h2 className="text-[18px] font-semibold text-white">Оформление платформы</h2>
        <p className="mt-1 text-[13px] text-white/50">
          Логотип, цвет, тема и фон — справа сразу видно, как это увидят артисты. Посмотреть вживую: <b className="text-white/75">{address}/login</b>
        </p>

        <BrandBlock brandName={brandName} logoUrl={logoUrl} accentColor={accentColor} onMessage={setMessage} />

        <h3 className="mt-6 text-[14px] font-semibold text-white">Тема</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {PLATFORM_THEME_LIST.map((theme) => (
            <button
              key={theme.id}
              type="button"
              onClick={() => change({ theme: theme.id })}
              className={`rounded-2xl border p-3 text-left transition ${look.theme === theme.id ? "border-white/60 bg-white/[0.08]" : "border-white/[0.08] hover:bg-white/[0.04]"}`}
            >
              <div className="flex items-center gap-2">
                <span className="flex overflow-hidden rounded-full border border-white/15">
                  {theme.swatches.map((color) => <span key={color} className="h-5 w-4" style={{ background: color }} />)}
                </span>
                <span className="text-[14px] font-semibold text-white">{theme.label}</span>
                {look.theme === theme.id ? <Check className="ml-auto h-4 w-4 text-white" /> : null}
              </div>
              <div className="mt-1.5 text-[12px] leading-snug text-white/50">{theme.hint}</div>
            </button>
          ))}
        </div>

        <h3 className="mt-6 text-[14px] font-semibold text-white">Фон страницы входа</h3>
        <p className="mt-1 text-[12.5px] text-white/45">Картинка JPEG/PNG/WebP до 8 МБ или короткое видео MP4/WebM до 40 МБ без звука. Видео важнее картинки.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <UploadButton label={look.backgroundUrl ? "Заменить картинку" : "Загрузить картинку"} accept="image/jpeg,image/png,image/webp" icon={<ImageUp className="h-4 w-4" />} onDone={(url) => change({ backgroundUrl: url })} onError={(text) => setMessage({ tone: "error", text })} />
          <UploadButton label={look.backgroundVideoUrl ? "Заменить видео" : "Загрузить видео"} accept="video/mp4,video/webm" icon={<Video className="h-4 w-4" />} onDone={(url) => change({ backgroundVideoUrl: url })} onError={(text) => setMessage({ tone: "error", text })} />
          {look.backgroundUrl || look.backgroundVideoUrl ? (
            <button type="button" onClick={() => change({ backgroundUrl: null, backgroundVideoUrl: null })} className="inline-flex h-11 items-center gap-2 rounded-2xl px-3 text-[13px] text-white/55 hover:text-white">
              <Trash2 className="h-4 w-4" /> Убрать фон
            </button>
          ) : null}
        </div>

        <h3 className="mt-6 text-[14px] font-semibold text-white">Тексты</h3>
        <div className="mt-2 grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>
              Заголовок входа
              <input value={look.loginTitle ?? ""} onChange={(event) => change({ loginTitle: event.target.value || null })} placeholder="Вход в кабинет артиста" maxLength={60} className={`${inputClass} ${fieldText}`} />
            </label>
            <label className={labelClass}>
              Подзаголовок
              <input value={look.loginText ?? ""} onChange={(event) => change({ loginText: event.target.value || null })} placeholder={`Выпускайте музыку с ${brandName}`} maxLength={200} className={`${inputClass} ${fieldText}`} />
            </label>
          </div>
          <label className={labelClass}>
            Приветствие на главной артиста
            <input value={look.welcomeText ?? ""} onChange={(event) => change({ welcomeText: event.target.value || null })} placeholder="Ваш кабинет артиста: релизы, статусы и начисления" maxLength={300} className={`${inputClass} ${fieldText}`} />
          </label>
        </div>
        {message ? <div className="mt-4"><Notice tone={message.tone}>{message.text}</Notice></div> : null}
        <div className="mt-5">
          <button type="button" onClick={save} disabled={busy || !dirty} className={primaryButton}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Сохранить оформление
          </button>
        </div>
      </section>
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <Preview look={look} brandName={brandName} logoUrl={logoUrl} accentColor={accentColor} />
      </aside>
    </div>
  );
}
