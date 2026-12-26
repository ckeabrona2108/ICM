"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { PartnerCover } from "./partner-cabinet-guard";
import { Button } from "@/components/ui/button";
import { appearancePresets, STUDIO_BACKGROUND, type CabinetAppearance } from "@/lib/partner-appearance";
import { PARTNER_PHOTO_ACCEPT, uploadPartnerPhoto } from "@/lib/partner-photo-client";

const endpoint = "/api/partner/appearance";
type Settings = { appearance: CabinetAppearance; defaults: CabinetAppearance; brand: string };
const sliders = [
  ["shade", "Затемнение", 45, 95, "%"],
  ["blur", "Размытие", 0, 20, " пкс"],
  ["glow", "Интенсивность свечения", 0, 100, "%"]
] as const;

function AppearancePreview({ appearance, brand }: Pick<Settings, "appearance" | "brand">) {
  const { logoUrl, coverUrl, accentColor, position, shade, blur, glow } = appearance;
  return (
      <div className="relative isolate flex min-h-36 items-center gap-4 overflow-hidden rounded-2xl border border-white/10 p-5"
        style={{ backgroundColor: "#151516", color: "#fff" }}>
        {coverUrl && <PartnerCover preview url={coverUrl} light={false} shade={shade} blur={blur} position={position} />}
        <span aria-hidden className="absolute -right-10 -top-20 -z-10 size-56 rounded-full blur-3xl" style={{ background: "#7b61ff", opacity: glow / 350 }} />
        {logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- same authenticated logo as the dashboard sidebar
          <img alt="" src={logoUrl} className="size-14 rounded-xl object-contain" />
        )}
        <div className="min-w-0"><span className="text-xs">Предпросмотр кабинета</span>
          <strong className="mt-1 block break-words text-xl">{brand}</strong>
          <span className="mt-3 block h-1 w-20 rounded-full" style={{ backgroundColor: accentColor }} />
        </div>
      </div>
  );
}

export function PartnerAppearancePreview({ brand }: { brand: string }) {
  return <PartnerAppearance previewOnly previewBrand={brand} />;
}

export function appearanceWarning(dialog: HTMLDialogElement | null) {
  if (dialog?.querySelector("[data-appearance-busy]")) return "Дождись завершения загрузки или сохранения оформления.";
  if (dialog?.querySelector("[data-appearance-dirty]")) return "Сохрани оформление или отмени изменения перед переходом.";
  return null;
}

export function PartnerAppearance({ previewOnly, previewBrand }: { previewOnly?: boolean; previewBrand?: string } = {}) {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings>();
  const [baseline, setBaseline] = useState<CabinetAppearance>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal, cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data: Settings = await response.json();
      setBaseline(data.appearance);
      setSettings(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Не удалось загрузить оформление.");
    });
    return () => controller.abort();
  }, [retry]);

  const dirty = Boolean(baseline && settings && Object.keys(baseline).some(key =>
    baseline[key as keyof CabinetAppearance] !== settings.appearance[key as keyof CabinetAppearance]
  ));
  useEffect(() => {
    if (!dirty && !busy) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  if (!settings) return error ? (
    <p role="alert">{error} <button type="button" className="underline" onClick={() => { setError(""); setRetry(retry + 1); }}>Повторить</button></p>
  ) : <p role="status">Загружаем оформление…</p>;

  const { appearance, defaults, brand } = settings;
  if (previewOnly) return <AppearancePreview appearance={appearance} brand={previewBrand || brand} />;
  const { coverUrl, accentColor, position } = appearance;
  function change(patch: Partial<CabinetAppearance>) {
    setSettings(current => current && ({ ...current, appearance: { ...current.appearance, ...patch } }));
    setError("");
    setSaved(false);
  }

  async function upload(key: "coverUrl" | "logoUrl", file: File) {
    setBusy("Загружаем фото…");
    setSaved(false);
    setError("");
    try {
      change({ [key]: await uploadPartnerPhoto(file) });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось загрузить фото.");
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setBusy("Сохраняем…");
    setError("");
    setSaved(false);
    try {
      const response = await fetch(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(appearance)
      });
      if (!response.ok) throw new Error();
      setBaseline(appearance);
      setSaved(true);
      router.refresh();
    } catch {
      setError("Не удалось сохранить оформление. Попробуйте ещё раз.");
    } finally {
      setBusy("");
    }
  }

  return (
    <fieldset data-appearance-busy={busy || undefined} data-appearance-dirty={dirty || undefined} disabled={Boolean(busy)} className="grid min-w-0 gap-4 text-sm">
      <legend className="sr-only">Сделай пространство своим</legend>
      <p className="text-white/60">Логотип и фон видны в вашем кабинете. Цвет — на витрине, странице входа и в ссылках для клиентов; кнопки кабинета всегда в цветах ICECREAMMUSIC.</p>
      <AppearancePreview appearance={appearance} brand={previewBrand || brand} />
      <div className="flex flex-wrap gap-2">
        {appearancePresets.map(preset => (
          <button type="button" key={preset.name} onClick={() => change({ theme: "dark", accentColor: preset.accentColor })}
            aria-pressed={preset.accentColor === accentColor}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-3 text-xs aria-pressed:border-current">
            <span className="size-3 rounded-full" style={{ backgroundColor: preset.accentColor }} />{preset.name}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-3">Цвет витрины
          <input type="color" className="h-10 w-16 cursor-pointer bg-transparent" value={accentColor} onChange={event => change({ accentColor: event.target.value })} />{accentColor}
        </label>
        {(["logoUrl", "coverUrl"] as const).map(key => (
          <div className="flex min-w-0 flex-wrap items-center gap-3" key={key}>
            <label className="cursor-pointer rounded-xl border border-white/15 px-3 py-2.5 focus-within:ring-2">
              {appearance[key] ? "Заменить" : "Загрузить"} {key === "logoUrl" ? "логотип" : "фон"}
              <input type="file" className="sr-only" accept={PARTNER_PHOTO_ACCEPT} onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void upload(key, file);
              }} />
            </label>
            {appearance[key] && <button type="button" className="text-xs underline" onClick={() => change({ [key]: null })}>Убрать {key === "logoUrl" ? "логотип" : "фон"}</button>}
            {key === "coverUrl" && <button type="button" className="text-xs underline" onClick={() => change({ coverUrl: STUDIO_BACKGROUND })}>Стандартный фон</button>}
          </div>
        ))}
        {coverUrl && <label className="grid gap-1">Положение фона
          <select className="ux-control" value={position} onChange={event => change({ position: event.target.value as CabinetAppearance["position"] })}>
            <option value="top">Сверху</option><option value="center">По центру</option><option value="bottom">Снизу</option>
          </select>
        </label>}
        {sliders.map(([key, title, min, max, unit]) => (key === "glow" || Boolean(coverUrl)) && (
          <label key={key} className="grid gap-1">{title} · {appearance[key]}{unit}
            <input type="range" min={min} max={max} value={appearance[key]} onChange={event => change({ [key]: event.target.valueAsNumber })} />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" className="ux-button-primary" onClick={save}>Сохранить оформление</Button>
        <Button type="button" variant="outline" onClick={() => change(defaults)}>Вернуть по умолчанию</Button>
        {dirty && baseline && <Button type="button" variant="outline" onClick={() => change(baseline)}>Отменить изменения</Button>}
        <span role="status">{busy || (dirty ? "Оформление не сохранено" : saved ? "Оформление сохранено" : "")}</span>
        {error && <span role="alert" className="text-rose-300">{error}</span>}
      </div>
    </fieldset>
  );
}
