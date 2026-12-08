"use client";

import * as React from "react";
import { Check, Loader2, Trash2, Upload } from "lucide-react";

import { PARTNER_LINK_KINDS, PARTNER_LINK_LABEL, type PartnerLinkKind, type PartnerLinks } from "@/lib/partner-link-kinds";

const PLACEHOLDER: Record<PartnerLinkKind, string> = {
  site: "label.ru",
  telegram: "t.me/label",
  vk: "vk.com/label",
  youtube: "youtube.com/@label",
  tiktok: "tiktok.com/@label"
};

const inputClass =
  "h-11 w-full rounded-xl border border-white/[0.1] bg-black/25 px-3.5 text-[14px] text-white outline-none placeholder:text-white/30 focus:border-[var(--ux-accent)]";

/** The label's logo and links: what listeners see at the bottom of its smart links. */
export function PartnerLinkPageForm({
  brandName,
  initialLogoUrl,
  initialLinks
}: {
  brandName: string;
  initialLogoUrl: string | null;
  initialLinks: PartnerLinks;
}) {
  const [logoUrl, setLogoUrl] = React.useState(initialLogoUrl);
  const [links, setLinks] = React.useState<Record<PartnerLinkKind, string>>(() =>
    Object.fromEntries(PARTNER_LINK_KINDS.map((kind) => [kind, initialLinks[kind] ?? ""])) as Record<PartnerLinkKind, string>
  );
  const [uploading, setUploading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [notice, setNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  const upload = async (file: File) => {
    setUploading(true);
    setNotice(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/partner/branding", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as { logoUrl?: string; error?: string } | null;
      if (!response.ok || !payload?.logoUrl) throw new Error(payload?.error ?? "Не удалось загрузить логотип.");
      setLogoUrl(payload.logoUrl);
      setNotice({ ok: true, text: "Логотип обновлён." });
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : "Не удалось загрузить логотип." });
    } finally {
      setUploading(false);
    }
  };

  const patch = async (body: Record<string, unknown>, done: string) => {
    setSaving(true);
    setNotice(null);
    try {
      const response = await fetch("/api/partner/branding", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const payload = (await response.json().catch(() => null)) as { links?: PartnerLinks; error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить.");
      if (payload?.links) {
        const saved = payload.links;
        setLinks(Object.fromEntries(PARTNER_LINK_KINDS.map((kind) => [kind, saved[kind] ?? ""])) as Record<PartnerLinkKind, string>);
      }
      setNotice({ ok: true, text: done });
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : "Не удалось сохранить." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- the label's uploaded logo
          <img src={logoUrl} alt="" className="h-16 w-16 rounded-2xl object-cover ring-1 ring-white/10" />
        ) : (
          <span className="grid h-16 w-16 place-items-center rounded-2xl border border-dashed border-white/15 text-[11px] text-white/35">
            нет лого
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-white">{brandName}</p>
          <p className="mt-0.5 text-[13px] text-white/50">Квадратная картинка PNG или JPG до 3 МБ. Видна в кабинете и на ваших смарт-ссылках.</p>
        </div>
        <div className="flex items-center gap-2">
          <label
            className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-[13.5px] font-semibold text-white/85 hover:text-white ${
              uploading ? "pointer-events-none opacity-60" : ""
            }`}
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {logoUrl ? "Заменить" : "Загрузить логотип"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void upload(file);
              }}
            />
          </label>
          {logoUrl ? (
            <button
              type="button"
              aria-label="Убрать логотип"
              disabled={saving}
              onClick={() => void patch({ removeLogo: true }, "Логотип убран.").then(() => setLogoUrl(null))}
              className="grid h-10 w-10 place-items-center rounded-xl border border-white/[0.1] text-white/50 hover:text-white"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void patch({ links }, "Ссылки сохранены.");
        }}
      >
        <p className="text-[13px] font-semibold uppercase tracking-wide text-white/45">Ссылки лейбла</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {PARTNER_LINK_KINDS.map((kind) => (
            <label key={kind} className="block">
              <span className="mb-1.5 block text-[12.5px] text-white/55">{PARTNER_LINK_LABEL[kind]}</span>
              <input
                value={links[kind]}
                onChange={(event) => setLinks((prev) => ({ ...prev, [kind]: event.target.value }))}
                placeholder={PLACEHOLDER[kind]}
                inputMode="url"
                className={inputClass}
              />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--ux-accent)] px-5 text-[14px] font-semibold text-white transition hover:brightness-110 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Сохранить
          </button>
          {notice ? <span className={`text-[13px] ${notice.ok ? "text-emerald-300" : "text-rose-300"}`}>{notice.text}</span> : null}
        </div>
      </form>
    </div>
  );
}
