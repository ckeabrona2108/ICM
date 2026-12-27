"use client";

import * as React from "react";
import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { DEFAULT_IMPRINT } from "@/lib/imprint-policy";
import type { getImprintState } from "@/lib/imprint";
import { useWizard } from "./wizard-context";
import { FieldLabel, Select, TextInput } from "./wizard-ui";

type Access = Awaited<ReturnType<typeof getImprintState>> | null | undefined;

export function useImprintAccess() {
  const [access, setAccess] = React.useState<Access>();
  React.useEffect(() => {
    let current: AbortController | undefined;
    function refresh() {
      current?.abort();
      current = new AbortController();
      const { signal } = current;
      fetch("/api/imprint", { cache: "no-store", signal })
        .then(response => response.ok ? response.json() : null)
        .then(state => { if (!signal.aborted) setAccess(state); })
        .catch(() => { if (!signal.aborted) setAccess(null); });
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      current?.abort();
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return access;
}

/** Under the field, never between the label and the field: the row must stay level with its neighbour. */
const NOTE = "mt-2 text-[13px] leading-5 text-white/65";

export function ImprintField({ access }: { access: Access }) {
  const { data, patch } = useWizard();
  const approved = access?.approvedName;
  const platformLabel = access?.platformLabel ?? null;
  // An artist of a label's platform releases under the label's imprint: never ours, never a choice.
  React.useEffect(() => {
    if (platformLabel && approved && data.label !== approved) patch({ label: approved, customLabel: true });
  }, [platformLabel, approved, data.label, patch]);
  if (platformLabel) {
    return (
      <div className="min-w-0">
        <FieldLabel>Музыкальный лейбл / Imprint</FieldLabel>
        {approved ? (
          <div className="relative">
            <TextInput disabled aria-label="Музыкальный лейбл" value={approved} />
            <LockKeyhole className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2" aria-hidden />
          </div>
        ) : null}
        <p className={NOTE}>Импринт ставит лейбл «{platformLabel.brandName}» — заполнять не нужно.</p>
      </div>
    );
  }
  return (
    <div className="min-w-0">
      <FieldLabel required>Музыкальный лейбл / Imprint</FieldLabel>
      {approved ? (
        <Select
          value={data.label}
          label="Музыкальный лейбл"
          options={[DEFAULT_IMPRINT, approved]}
          onChange={label => patch({ label, customLabel: label !== DEFAULT_IMPRINT })}
        />
      ) : (
        <div className="relative">
          <TextInput disabled aria-label="Музыкальный лейбл" value={DEFAULT_IMPRINT} />
          <LockKeyhole className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2" aria-hidden />
        </div>
      )}
      {!access ? (
        access === null ? null : <p className={NOTE}>Проверяем доступ…</p>
      ) : access.active ? (
        <>
          {!approved && <p className={NOTE}>Собственное название можно выбрать после одобрения.</p>}
          <Link className="mt-2 inline-block text-[13px] leading-5 text-[#b8a8ff] transition-colors hover:text-white" href="/dashboard/profile#imprint" target="_blank">Настроить импринт</Link>
        </>
      ) : (
        <p className={NOTE}>Собственный импринт пока недоступен. Мы сообщим, когда его можно будет подключить.</p>
      )}
    </div>
  );
}

/** A copy can skip the metadata step. Never silently rename an existing draft or published release. */
export function LegacyImprintNotice({ access, publishedLabel }: { access: Access; publishedLabel?: string | null }) {
  const { data, patch } = useWizard();
  if (access === undefined || data.label === DEFAULT_IMPRINT || data.label === access?.approvedName) return null;
  // An edit keeps the label of its published release, as canKeepPublishedImprint does on the server.
  const withdrawn = access?.name === data.label && !access.approvedName;
  if (publishedLabel && data.label === publishedLabel.trim() && !withdrawn) return null;
  const request = data.changeRequest;
  return (
    <div role="status" className="rounded-2xl border border-white/[0.1] bg-white/[0.05] p-4 text-sm text-white/85">
      Не удалось подтвердить прежний импринт «{data.label}». Чтобы сохранить изменения, выберите доступное название.
      <button type="button" className="mt-2 block font-semibold underline" onClick={() => patch({
        label: DEFAULT_IMPRINT,
        customLabel: false,
        changeRequest: request && !request.areas.includes("metadata")
          ? { ...request, areas: [...request.areas, "metadata"] }
          : request
      })}>Использовать {DEFAULT_IMPRINT}</button>
    </div>
  );
}
