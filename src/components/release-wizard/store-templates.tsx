"use client";

import * as React from "react";
import { X } from "lucide-react";

import { isCompleteStoreChoice, STORE_TEMPLATE_NAME_MAX, type StoreTemplate, type StoreTemplateData } from "@/lib/store-templates-shared";

import { useWizard } from "./wizard-context";
import { TextInput } from "./wizard-ui";

const FAILED = "Не получилось. Попробуйте ещё раз.";
const BUTTON =
  "inline-flex h-11 items-center rounded-full border border-white/[0.14] px-5 text-[13px] font-semibold text-white/90 transition-[transform,border-color] duration-150 hover:border-white/30 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45";

async function request(url: string, init?: RequestInit): Promise<StoreTemplate[]> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const body = (await response.json().catch(() => null)) as { templates?: StoreTemplate[]; error?: string } | null;
  if (!response.ok || !body?.templates) throw new Error(body?.error ?? FAILED);
  return body.templates;
}

const sameCodes = (a: string[], b: string[]) => a.length === b.length && a.every((code) => b.includes(code));
const sameChoice = (a: StoreTemplateData, b: StoreTemplateData) =>
  a.platformMode === b.platformMode &&
  a.territoryMode === b.territoryMode &&
  sameCodes(a.platforms, b.platforms) &&
  sameCodes(a.territoryCountries, b.territoryCountries);

export function useStoreTemplates() {
  const { data, patch } = useWizard();
  const [templates, setTemplates] = React.useState<StoreTemplate[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    // Without the list the step works as before, so a failed load stays quiet.
    request("/api/store-templates").then(setTemplates, () => {});
  }, []);

  const run = async (action: () => Promise<StoreTemplate[]>) => {
    setBusy(true);
    setError(null);
    try {
      setTemplates(await action());
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : FAILED);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const choice: StoreTemplateData = {
    platformMode: data.platformMode,
    platforms: data.platforms,
    territoryMode: data.territoryMode,
    territoryCountries: data.territoryCountries
  };
  return {
    templates,
    error,
    busy,
    canSave: isCompleteStoreChoice(choice),
    isActive: (template: StoreTemplate) => sameChoice(template.data, choice),
    apply: (template: StoreTemplate) => patch(template.data),
    save: (name: string) =>
      run(() =>
        request("/api/store-templates", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, data: choice })
        })
      ),
    remove: (id: string) => run(() => request(`/api/store-templates?id=${encodeURIComponent(id)}`, { method: "DELETE" }))
  };
}

type StoreTemplatesState = ReturnType<typeof useStoreTemplates>;

/** Saved choices of stores and countries: one press sets both. */
export function StoreTemplateList({ state }: { state: StoreTemplatesState }) {
  if (state.templates.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Шаблоны площадок и стран">
      <span className="mr-1 text-[13px] font-medium text-white/50">Шаблоны</span>
      {state.templates.map((template) => {
        const active = state.isActive(template);
        return (
          <span
            key={template.id}
            className={`inline-flex h-10 max-w-full items-center rounded-full border pl-4 pr-1 transition-colors ${
              active ? "border-[#7b61ff]/70 bg-[#7b61ff]/[0.18]" : "border-white/[0.14] hover:border-white/30"
            }`}
          >
            <button
              type="button"
              aria-pressed={active}
              onClick={() => state.apply(template)}
              className="h-full min-w-0 max-w-[220px] truncate text-[13px] font-semibold text-white/90"
            >
              {template.name}
            </button>
            <button
              type="button"
              disabled={state.busy}
              onClick={() => void state.remove(template.id)}
              aria-label={`Удалить шаблон «${template.name}»`}
              className="ml-1 grid size-8 shrink-0 place-items-center rounded-full text-white/35 transition-colors hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </span>
        );
      })}
    </div>
  );
}

export function SaveStoreTemplate({ state }: { state: StoreTemplatesState }) {
  const [name, setName] = React.useState<string | null>(null);

  return (
    <div>
      {name === null ? (
        <button
          type="button"
          disabled={!state.canSave}
          onClick={() => setName("")}
          className="min-h-9 text-[13px] font-semibold text-[#b8a8ff] transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
        >
          Сохранить как шаблон
        </button>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || state.busy) return;
            void state.save(name).then((saved) => {
              if (saved) setName(null);
            });
          }}
        >
          <div className="min-w-0 flex-1 basis-[200px] sm:max-w-[320px]">
            <TextInput
              autoFocus
              className="h-11"
              aria-label="Название шаблона"
              placeholder="Название шаблона"
              value={name}
              maxLength={STORE_TEMPLATE_NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setName(null);
              }}
            />
          </div>
          <button type="submit" disabled={state.busy || !state.canSave || !name.trim()} className={BUTTON}>
            Сохранить
          </button>
        </form>
      )}
      {state.error ? <p role="alert" className="mt-2 text-[13px] text-rose-300">{state.error}</p> : null}
    </div>
  );
}
