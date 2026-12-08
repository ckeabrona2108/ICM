"use client";

import * as React from "react";
import { ExternalLink, Loader2, Search, Upload, X } from "lucide-react";

import { cn } from "@/lib/utils";
import type { AdminPartnerListItem } from "@/lib/partner-account";

/** Plus one line of the partner's welcome survey answers, null until they open the cabinet. */
type PartnerItem = AdminPartnerListItem & { survey?: string | null; wants?: string[] };

const cardClass = "rounded-2xl border border-white/[0.08] bg-[#15161d]/90 p-5";
const inputClass =
  "h-11 w-full rounded-xl border border-white/[0.12] bg-black/25 px-3 text-[14px] text-white outline-none placeholder:text-white/35 focus:border-white/30";
const thClass = "px-3 py-2 text-left text-[12px] font-medium uppercase tracking-wide text-white/45";
const tdClass = "px-3 py-2.5 align-top text-[13px] text-white/85";
const MINIMUM = 5;

type UserOption = { id: string; name: string; email: string; releaseCount: number };

type FormState = {
  partnerId: string | null;
  user: UserOption | null;
  slug: string;
  brandName: string;
  logoUrl: string;
  accentColor: string;
  tagline: string;
  theme: "dark" | "light";
  releaseCode: string;
  coverUrl: string;
  tier: "standard" | "label";
};

const emptyForm: FormState = {
  partnerId: null,
  user: null,
  slug: "",
  brandName: "",
  logoUrl: "",
  accentColor: "#7b3df5",
  tagline: "",
  theme: "dark",
  releaseCode: "",
  coverUrl: "",
  tier: "standard"
};

function UserPicker({ value, onChange }: { value: UserOption | null; onChange: (user: UserOption | null) => void }) {
  const [query, setQuery] = React.useState("");
  const [options, setOptions] = React.useState<UserOption[]>([]);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    const text = query.trim();
    if (value || text.length < 2) {
      setOptions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/admin/users?perPage=8&q=${encodeURIComponent(text)}`, { signal: controller.signal });
        const payload = (await response.json().catch(() => null)) as { items?: UserOption[] } | null;
        setOptions(payload?.items ?? []);
      } catch {
        // aborted
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, value]);

  if (value) {
    return (
      <div className="flex h-11 items-center justify-between gap-2 rounded-xl border border-white/[0.12] bg-black/25 px-3 text-[14px] text-white">
        <span className="truncate">
          {value.name || "Без имени"} <span className="text-white/45">· {value.email}</span>
        </span>
        <button type="button" onClick={() => onChange(null)} className="text-white/50 hover:text-white" aria-label="Сменить аккаунт">
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }
  return (
    <div className="relative">
      <div className="flex h-11 items-center gap-2 rounded-xl border border-white/[0.12] bg-black/25 px-3">
        {loading ? <Loader2 className="h-4 w-4 animate-spin text-white/50" /> : <Search className="h-4 w-4 text-white/50" />}
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Имя или email аккаунта"
          className="h-full w-full bg-transparent text-[14px] text-white outline-none placeholder:text-white/35"
        />
      </div>
      {options.length > 0 ? (
        <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-white/[0.12] bg-[#1b1c24] shadow-xl">
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onChange(option)}
              className="block w-full px-3 py-2 text-left text-[13px] text-white/85 hover:bg-white/[0.06]"
            >
              {option.name || "Без имени"}
              <span className="block text-[11px] text-white/45">
                {option.email} · релизов: {option.releaseCount}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function AdminPartnersClient() {
  const [partners, setPartners] = React.useState<PartnerItem[] | null>(null);
  const [form, setForm] = React.useState<FormState>(emptyForm);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const response = await fetch("/api/admin/partners", { cache: "no-store" });
    const payload = (await response.json().catch(() => null)) as { partners?: PartnerItem[] } | null;
    setPartners(payload?.partners ?? []);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const [uploading, setUploading] = React.useState<"logo" | "cover" | null>(null);

  const uploadImage = async (file: File, kind: "logo" | "cover") => {
    setUploading(kind);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("kind", kind);
      const response = await fetch("/api/admin/partners/logo", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!response.ok || !payload?.url) throw new Error(payload?.error ?? "Не удалось загрузить картинку.");
      setForm((prev) => ({ ...prev, [kind === "logo" ? "logoUrl" : "coverUrl"]: payload.url ?? "" }));
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Не удалось загрузить картинку.");
    } finally {
      setUploading(null);
    }
  };
  const uploadingLogo = uploading === "logo";
  const defaultCode = form.slug.trim().toUpperCase();

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const brand = {
        slug: form.slug,
        brandName: form.brandName,
        logoUrl: form.logoUrl,
        accentColor: form.accentColor,
        tagline: form.tagline,
        theme: form.theme,
        releaseCode: form.releaseCode,
        coverUrl: form.coverUrl,
        tier: form.tier
      };
      const response = form.partnerId
        ? await fetch(`/api/admin/partners/${form.partnerId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "update", ...brand })
          })
        : await fetch("/api/admin/partners", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: form.user?.id, ...brand })
          });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить.");
      setNotice(form.partnerId ? "Сохранено." : `Партнёр подключён: ${form.slug}.icecreammusic.net`);
      setForm(emptyForm);
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Не удалось сохранить.");
    } finally {
      setSaving(false);
    }
  };

  const disable = async (partner: PartnerItem) => {
    if (!window.confirm(`Выключить партнёрский кабинет «${partner.brandName}»? Релизы останутся, новые станут платными.`)) return;
    const response = await fetch(`/api/admin/partners/${partner.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "disable" })
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      setError(payload?.error ?? "Не удалось выключить.");
      return;
    }
    await load();
  };

  const edit = (partner: PartnerItem) => {
    setForm({
      partnerId: partner.status === "active" ? partner.id : null,
      user: { id: partner.userId, name: partner.userName, email: partner.userEmail, releaseCount: 0 },
      slug: partner.slug,
      brandName: partner.brandName,
      logoUrl: partner.logoUrl ?? "",
      accentColor: partner.accentColor,
      tagline: partner.tagline ?? "",
      theme: partner.theme,
      releaseCode: partner.customReleaseCode ?? "",
      coverUrl: partner.coverUrl ?? "",
      tier: partner.tier
    });
    setError(null);
    setNotice(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const canSave = Boolean(form.user && form.slug.trim() && form.brandName.trim());

  return (
    <div className="space-y-5">
      <section className={cardClass}>
        <h2 className="text-[17px] font-semibold text-white">
          {form.partnerId ? `Настройки «${form.brandName || "партнёра"}»` : "Подключить партнёра"}
        </h2>
        <p className="mt-1 text-[13px] text-white/55">
          Партнёр грузит релизы бесплатно, мы оставляем 10% роялти (Лейбл — 0%). Нужно не меньше {MINIMUM} принятых
          релизов в месяц: первый пропуск — предупреждение, второй подряд — кабинет становится обычным.
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[12px] text-white/55">Аккаунт партнёра</span>
            {form.partnerId ? (
              <div className={cn(inputClass, "flex items-center text-white/70")}>{form.user?.email}</div>
            ) : (
              <UserPicker value={form.user} onChange={(user) => set("user", user)} />
            )}
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-white/55">Адрес</span>
            <div className="flex items-center gap-2">
              <input
                value={form.slug}
                onChange={(event) => set("slug", event.target.value.toLowerCase())}
                placeholder="pupkin"
                className={inputClass}
              />
              <span className="shrink-0 text-[13px] text-white/45">.icecreammusic.net</span>
            </div>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-white/55">Название</span>
            <input value={form.brandName} onChange={(event) => set("brandName", event.target.value)} placeholder="Пупкин Рекордс" className={inputClass} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-white/55">Подпись на странице входа</span>
            <input value={form.tagline} onChange={(event) => set("tagline", event.target.value)} placeholder="Дистрибуция для своих" className={inputClass} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-white/55">Код партнёра</span>
            <input
              value={form.releaseCode}
              onChange={(event) => set("releaseCode", event.target.value.toUpperCase().replace(/[^A-Z0-9-]/gu, ""))}
              placeholder={defaultCode || "PUPKIN"}
              maxLength={20}
              className={cn(inputClass, "font-mono tracking-wider")}
            />
            <span className="mt-1 block text-[11px] text-white/40">
              Ставится на каждый релиз партнёра, он его не меняет.{" "}
              {form.releaseCode ? null : defaultCode ? `Пусто — будет ${defaultCode}.` : "Пусто — адрес заглавными."}
            </span>
          </label>
          <div className="block">
            <span className="mb-1 block text-[12px] text-white/55">Фон кабинета</span>
            <div className="flex items-center gap-3">
              {form.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- preview of the uploaded background
                <img src={form.coverUrl} alt="" className="h-11 w-20 shrink-0 rounded-xl border border-white/[0.12] object-cover" />
              ) : (
                <span className="h-11 w-20 shrink-0 rounded-xl border border-dashed border-white/[0.16]" />
              )}
              <label
                className={cn(
                  "flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.12] bg-black/25 px-4 text-[14px] text-white/85 hover:border-white/25",
                  uploading === "cover" && "pointer-events-none opacity-60"
                )}
              >
                {uploading === "cover" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {form.coverUrl ? "Заменить" : "Загрузить"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void uploadImage(file, "cover");
                  }}
                />
              </label>
              {form.coverUrl ? (
                <button type="button" onClick={() => set("coverUrl", "")} className="text-[13px] text-white/50 hover:text-white">
                  Убрать
                </button>
              ) : null}
            </div>
            <p className="mt-1 text-[11px] text-white/40">Широкая картинка до 8 MB: затемнённо лежит за заголовками страниц.</p>
          </div>
          <div className="block">
            <span className="mb-1 block text-[12px] text-white/55">Логотип</span>
            <div className="flex items-center gap-3">
              {form.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- preview of the uploaded logo
                <img src={form.logoUrl} alt="" className="h-11 w-11 shrink-0 rounded-xl border border-white/[0.12] object-contain" />
              ) : (
                <span
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[16px] font-semibold text-white"
                  style={{ background: /^#[0-9a-f]{6}$/iu.test(form.accentColor) ? form.accentColor : "#7b3df5" }}
                >
                  {(form.brandName.trim() || "P").slice(0, 1).toUpperCase()}
                </span>
              )}
              <label
                className={cn(
                  "flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.12] bg-black/25 px-4 text-[14px] text-white/85 hover:border-white/25",
                  uploadingLogo && "pointer-events-none opacity-60"
                )}
              >
                {uploadingLogo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {form.logoUrl ? "Заменить" : "Загрузить с компьютера"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void uploadImage(file, "logo");
                  }}
                />
              </label>
              {form.logoUrl ? (
                <button type="button" onClick={() => set("logoUrl", "")} className="text-[13px] text-white/50 hover:text-white">
                  Убрать
                </button>
              ) : null}
            </div>
            <p className="mt-1 text-[11px] text-white/40">PNG, JPG или WEBP до 3 MB, лучше квадратный.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-[12px] text-white/55">Цвет</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/iu.test(form.accentColor) ? form.accentColor : "#7b3df5"}
                  onChange={(event) => set("accentColor", event.target.value)}
                  className="h-11 w-12 cursor-pointer rounded-lg border border-white/[0.12] bg-transparent"
                />
                <input value={form.accentColor} onChange={(event) => set("accentColor", event.target.value)} className={inputClass} />
              </div>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] text-white/55">Тариф</span>
              <select
                value={form.tier}
                onChange={(event) => set("tier", event.target.value === "label" ? "label" : "standard")}
                className={inputClass}
              >
                <option value="standard">Стандарт · 10%</option>
                <option value="label">Лейбл · 0%</option>
              </select>
            </label>
            <label className="col-span-2 block">
              <span className="mb-1 block text-[12px] text-white/55">Тема кабинета</span>
              <div className="grid grid-cols-2 gap-2">
                {(["dark", "light"] as const).map((theme) => (
                  <button
                    key={theme}
                    type="button"
                    onClick={() => set("theme", theme)}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[13px] font-semibold transition ${
                      form.theme === theme ? "border-white/40 bg-white/[0.08] text-white" : "border-white/[0.1] text-white/60 hover:text-white"
                    }`}
                  >
                    <span
                      className="h-6 w-9 shrink-0 rounded-md border border-black/20"
                      style={{
                        background:
                          theme === "dark"
                            ? `linear-gradient(135deg, #101322 60%, ${form.accentColor} 60%)`
                            : `linear-gradient(135deg, #f5f6fa 60%, ${form.accentColor} 60%)`
                      }}
                    />
                    {theme === "dark" ? "Тёмная" : "Светлая"}
                  </button>
                ))}
              </div>
            </label>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || !canSave}
            className="flex h-11 items-center gap-2 rounded-xl bg-[#7b3df5] px-5 text-[14px] font-semibold text-white hover:bg-[#8a52ff] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {form.partnerId ? "Сохранить" : "Подключить"}
          </button>
          {form !== emptyForm ? (
            <button type="button" onClick={() => setForm(emptyForm)} className="text-[13px] text-white/55 hover:text-white">
              Очистить
            </button>
          ) : null}
          {error ? <p className="text-[13px] text-rose-300">{error}</p> : null}
          {notice ? <p className="text-[13px] text-emerald-300">{notice}</p> : null}
        </div>
      </section>

      <section className={cardClass}>
        <h2 className="text-[17px] font-semibold text-white">Партнёры</h2>
        {partners === null ? (
          <p className="mt-4 flex items-center gap-2 text-[14px] text-white/55">
            <Loader2 className="h-4 w-4 animate-spin" /> Загружаем…
          </p>
        ) : partners.length === 0 ? (
          <p className="mt-4 text-[14px] text-white/55">Партнёров пока нет.</p>
        ) : (
          <div className="mt-4 overflow-auto rounded-xl border border-white/[0.06]">
            <table className="w-full min-w-[820px]">
              <thead>
                <tr>
                  <th className={thClass}>Партнёр</th>
                  <th className={thClass}>Аккаунт</th>
                  <th className={thClass}>Тариф</th>
                  <th className={thClass}>Принято в этом месяце</th>
                  <th className={thClass}>Статус</th>
                  <th className={thClass} />
                </tr>
              </thead>
              <tbody>
                {partners.map((partner) => (
                  <tr key={partner.id} className="border-t border-white/[0.05]">
                    <td className={tdClass}>
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: partner.accentColor }} />
                        <span className="font-medium text-white">{partner.brandName}</span>
                      </div>
                      <a
                        href={`https://${partner.slug}.icecreammusic.net/dashboard`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-[#b79bff] hover:text-white"
                      >
                        {partner.slug}.icecreammusic.net <ExternalLink className="h-3 w-3" />
                      </a>
                      <p className="mt-0.5 font-mono text-[11px] tracking-wider text-white/50">код {partner.releaseCode}</p>
                      <p className="mt-0.5 max-w-[260px] text-[11px] leading-snug text-white/45">
                        {partner.survey ? `Опрос: ${partner.survey}` : "Ещё не заходил в кабинет"}
                      </p>
                      {partner.wants && partner.wants.length > 0 ? (
                        <p className="mt-0.5 text-[11px] font-semibold text-amber-200">Хочет первым: {partner.wants.join(", ")}</p>
                      ) : null}
                    </td>
                    <td className={tdClass}>
                      {partner.userName || "Без имени"}
                      <p className="text-[11px] text-white/45">{partner.userEmail}</p>
                    </td>
                    <td className={tdClass}>{partner.tier === "label" ? "Лейбл · 0%" : "Стандарт · 10%"}</td>
                    <td className={tdClass}>
                      <span className={partner.acceptedThisMonth >= MINIMUM ? "text-emerald-300" : "text-white/85"}>
                        {partner.acceptedThisMonth} из {MINIMUM}
                      </span>
                      {partner.warnedMonth ? (
                        <p className="text-[11px] text-amber-300">предупреждён за {partner.warnedMonth}</p>
                      ) : null}
                    </td>
                    <td className={tdClass}>
                      {partner.status === "active" ? (
                        <span className="text-emerald-300">включён</span>
                      ) : (
                        <span className="text-white/50">
                          выключен
                          {partner.disabledReason === "monthly_minimum" ? " (план)" : ""}
                        </span>
                      )}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap text-right")}>
                      <button type="button" onClick={() => edit(partner)} className="text-[13px] text-[#b79bff] hover:text-white">
                        {partner.status === "active" ? "Изменить" : "Включить снова"}
                      </button>
                      {partner.status === "active" ? (
                        <button type="button" onClick={() => void disable(partner)} className="ml-3 text-[13px] text-rose-300 hover:text-rose-200">
                          Выключить
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
