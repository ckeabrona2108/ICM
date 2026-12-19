"use client";

import { Check } from "lucide-react";
import { useState } from "react";

import type { Channel } from "@/lib/connect/types";
import { licenseFiles } from "@/lib/beat-store-shared";
import type { License } from "@/lib/partner-showcase-schema";
import { ShowcaseRequestForm } from "./showcase-request-form";

export function licensePrice(amount: number) {
  return amount ? `${new Intl.NumberFormat("ru-RU").format(amount)} ₽` : "Бесплатно";
}

/** Which licence is picked first: «Арендовать» opens on the first rent licence, «Купить» on the first other one. */
export function initialLicense(licenses: License[], mode: "buy" | "rent") {
  const index = licenses.findIndex((license) => Boolean(license.rent) === (mode === "rent"));
  return index < 0 ? 0 : index;
}

/** The beat's licences as a list to pick from, then the short form that sends the choice to the partner. */
const fileNames = { mp3: "MP3", wav: "WAV", trackout: "Трек-аут" } as const;

export function ShowcaseLicensePicker({ beat, beatId, licenses, mode, partnerSlug, channels, canRequest }: {
  beat: string;
  /** Set when the beat's files are stored with us: the request then becomes an order with delivery by link. */
  beatId?: string;
  licenses: License[];
  mode: "buy" | "rent";
  partnerSlug: string;
  channels?: Channel[];
  canRequest: boolean;
}) {
  const [picked, setPicked] = useState(() => initialLicense(licenses, mode));
  const license = licenses[picked];
  const subject = license
    ? `Бит «${beat}» — ${license.title}, ${licensePrice(license.amount)}`
    : `Хочу ${mode === "rent" ? "арендовать" : "купить"} бит «${beat}»`;

  return (
    <div className="space-y-6">
      {licenses.length ? (
        <fieldset className="space-y-2.5">
          <legend className="mb-3 text-sm text-white/60">Выберите лицензию</legend>
          {licenses.map((item, index) => (
            <label key={`${item.title}-${index}`}
              className="flex cursor-pointer items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.02] p-4 transition hover:bg-white/[0.04] has-[:checked]:border-[var(--showcase-accent)] has-[:checked]:bg-[color-mix(in_srgb,var(--showcase-accent)_12%,transparent)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#7b61ff]/70">
              <input type="radio" name="license" className="sr-only" checked={picked === index} onChange={() => setPicked(index)} />
              <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${picked === index ? "border-transparent bg-[var(--showcase-accent)]" : "border-white/25"}`}>
                {picked === index ? <Check className="size-3.5" strokeWidth={3} /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[15px] font-semibold">{item.title}</span>
                {item.note ? <span className="mt-0.5 block break-words text-xs leading-relaxed text-white/55">{item.note}</span> : null}
                {beatId ? (
                  <span className="mt-1 block text-xs text-white/45">
                    {licenseFiles(item).map((kind) => fileNames[kind]).join(" · ")}{item.exclusive ? " · полные права" : ""} · PDF-лицензия
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-lg font-semibold text-[#c4b5fd]">{licensePrice(item.amount)}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {canRequest ? (
        <ShowcaseRequestForm
          key={picked}
          partnerSlug={partnerSlug}
          channels={channels}
          subject={subject}
          beat={beatId && license ? { itemId: beatId, license: picked } : undefined}
        />
      ) : (
        <p className="rounded-2xl border border-dashed border-white/15 p-4 text-sm leading-relaxed text-white/60">
          Это предпросмотр. На опубликованной витрине здесь будет короткая форма: клиент оставит контакт,
          а вы получите заявку «{subject}» в Telegram и в разделе «Заявки».
        </p>
      )}
    </div>
  );
}
