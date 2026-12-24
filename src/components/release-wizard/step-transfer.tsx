"use client";

import * as React from "react";
import { ArrowRightLeft } from "lucide-react";

import { RELEASE_TRANSFER_DISTRIBUTORS, RELEASE_TRANSFER_ENABLED } from "@/lib/release-policy";
import { cn } from "@/lib/utils";

import { useWizard } from "./wizard-context";
import { TextInput } from "./wizard-ui";

/**
 * "This release already came out elsewhere": the old UPC and ISRC stay, so the stores join the two
 * and the streams, playlists and statistics carry on. Shown on the codes step.
 */
export function TransferBlock() {
  // Hidden while transfers are switched off; a draft that already has one sees it so it can be unticked.
  const { data } = useWizard();
  if (!RELEASE_TRANSFER_ENABLED && !data.transfer) return null;
  return <TransferBlockBody />;
}

function TransferBlockBody() {
  const { data, set } = useWizard();
  const transfer = data.transfer;
  const known = (RELEASE_TRANSFER_DISTRIBUTORS as readonly string[]).includes(transfer?.fromDistributor ?? "");
  const [other, setOther] = React.useState(Boolean(transfer?.fromDistributor) && !known);
  const patch = (next: Partial<NonNullable<typeof transfer>>) =>
    set("transfer", { fromDistributor: "", originalReleaseDate: "", keepUntilLive: false, ...transfer, ...next });

  return (
    <div className="rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(27,27,31,0.82),rgba(17,17,20,0.78))] px-6 py-5 sm:px-7">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={Boolean(transfer)}
          onChange={(event) => set("transfer", event.target.checked ? { fromDistributor: "", originalReleaseDate: "", keepUntilLive: false } : null)}
          className="mt-1 h-4 w-4 accent-[var(--ux-accent)]"
        />
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-[15px] font-semibold text-white">
            <ArrowRightLeft className="h-4 w-4 text-white/60" /> Этот релиз уже выходил у другого дистрибьютора
          </span>
          <span className="mt-1 block text-[13px] leading-relaxed text-white/50">
            Перенос с сохранением UPC и ISRC: площадки склеят релиз со старым — прослушивания, плейлисты и статистика останутся.
          </span>
        </span>
      </label>

      {transfer ? (
        <div className="mt-5 grid gap-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="grid gap-2">
              <span className="text-[13px] font-medium text-white/70">Прошлый дистрибьютор</span>
              <div className="flex flex-wrap gap-1.5">
                {RELEASE_TRANSFER_DISTRIBUTORS.map((name) => {
                  const active = name === "Другой" ? other : !other && transfer.fromDistributor === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => {
                        if (name === "Другой") {
                          setOther(true);
                          patch({ fromDistributor: known ? "" : transfer.fromDistributor });
                        } else {
                          setOther(false);
                          patch({ fromDistributor: name });
                        }
                      }}
                      className={cn(
                        "h-8 rounded-full px-3 text-[12.5px] transition-colors",
                        active ? "bg-white font-semibold text-black" : "bg-white/[0.06] text-white/75 hover:bg-white/[0.1]"
                      )}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              {other ? (
                <TextInput value={transfer.fromDistributor} onChange={(event) => patch({ fromDistributor: event.target.value.slice(0, 80) })} placeholder="Название дистрибьютора" className="mt-1 w-full" />
              ) : null}
            </div>
            <div className="grid content-start gap-2">
              <span className="text-[13px] font-medium text-white/70">Дата первого выхода</span>
              <TextInput
                type="date"
                value={transfer.originalReleaseDate}
                max={new Date().toISOString().slice(0, 10)}
                min="1950-01-01"
                onChange={(event) => patch({ originalReleaseDate: event.target.value })}
                aria-label="Дата первого выхода"
                className="w-full [color-scheme:dark]"
              />
              <span className="text-[12px] text-white/40">Как на площадках сейчас — она сохранится в карточке релиза.</span>
            </div>
          </div>

          <ul className="grid gap-1.5 rounded-2xl bg-black/25 p-4 text-[13px] text-white/70">
            <li>1. Впишите старый UPC на шаге «Коды и даты» и ISRC каждого трека на шаге «Треки» — как в кабинете прошлого дистрибьютора.</li>
            <li>2. Загрузите те же аудиофайлы и обложку.</li>
            <li>3. <span className="font-semibold text-white">Не удаляйте релиз у прошлого дистрибьютора</span>, пока он не появится через нас — мы напишем, когда можно.</li>
          </ul>

          <label className="flex cursor-pointer items-start gap-3 text-[13.5px] text-white/80">
            <input type="checkbox" checked={transfer.keepUntilLive} onChange={(event) => patch({ keepUntilLive: event.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--ux-accent)]" />
            Понимаю: старый релиз снимаю только после того, как он выйдет через новый кабинет
          </label>
        </div>
      ) : null}
    </div>
  );
}
