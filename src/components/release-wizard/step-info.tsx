"use client";

import * as React from "react";
import Image from "next/image";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  Trash2,
  Upload
} from "lucide-react";

import { buildCoverImageSrcCandidates } from "@/lib/image-src";
import { cn } from "@/lib/utils";
import { GENRES, subgenresOf, withSaved } from "@/lib/genres";
import { RELEASE_LANGUAGE_OPTIONS } from "@/lib/languages";
import { releasePersonRoleOptions } from "@/lib/person-roles";

import { ImprintField, type useImprintAccess } from "./imprint-field";
import { ArtistPlatformPicker } from "./artist-platform-picker";
import { CoverConfirmModal } from "./cover-confirm-modal";
import { ModerationDateHint } from "./moderation-date-notice";
import { PromoDateHint, ReleaseDatePicker } from "./release-date-picker";
import { useStepNumber } from "./step-number";
import { StoresStep } from "./step-stores";
import { usePartnerUpload } from "./use-extras-included";
import { TransferBlock } from "./step-transfer";
import { useWizard, type PersonRole } from "./wizard-context";
import {
  Checkbox,
  FieldLabel,
  Select,
  TextInput,
  WizardCard
} from "./wizard-ui";

function resolvePartnerCodeErrorMessage(params: {
  status: number;
  payload: { error?: string; message?: string } | null;
}): string {
  if (params.payload?.message?.trim()) {
    return params.payload.message.trim();
  }

  if (params.status === 401) {
    return "Войдите в аккаунт, чтобы проверить партнёрский код.";
  }

  if (params.status === 403) {
    return "У вас нет доступа к проверке партнёрского кода.";
  }

  if (params.payload?.error?.trim()) {
    return params.payload.error.trim();
  }

  return "Партнёрский код недействителен.";
}

const COVER_MAX_SIZE_BYTES = 20 * 1024 * 1024;
const COVER_MIN_SIZE_PX = 1400;
const COVER_MAX_SIZE_PX = 6000;
const COVER_ALLOWED_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);

async function readImageSize(file: File): Promise<{ width: number; height: number }> {
  const objectUrl = URL.createObjectURL(file);

  try {
    const image = new window.Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("load_failed"));
      image.src = objectUrl;
    });

    return { width: image.width, height: image.height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function readAsDataUrl(file: File): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("read_failed"));
    reader.readAsDataURL(file);
  });
}

export function StepInfo({
  section = "basics",
  imprintAccess
}: {
  imprintAccess?: ReturnType<typeof useImprintAccess>;
  section?: "cover" | "basics" | "persons" | "codes" | "stores";
}) {
  const { data, set, patch } = useWizard();
  const stepLabel = useStepNumber(
    section === "basics" ? "info" : section,
    { cover: "Шаг 2", basics: "Шаг 2", persons: "Шаг 3", codes: "Шаг 4", stores: "Шаг 5" }[section]
  );
  const [coverError, setCoverError] = React.useState<string | null>(null);
  const [coverCandidateIndex, setCoverCandidateIndex] = React.useState(0);
  const [partnerCodeState, setPartnerCodeState] = React.useState<{
    status: "idle" | "loading" | "valid" | "invalid";
    message: string | null;
    validatedCode: string;
  }>({
    status: "idle",
    message: null,
    validatedCode: ""
  });
  const coverCandidates = React.useMemo(
    () => buildCoverImageSrcCandidates(data.cover),
    [data.cover]
  );
  const localCoverPreview =
    typeof data.cover === "string" &&
    (data.cover.startsWith("data:image/") || data.cover.startsWith("blob:"))
      ? data.cover
      : null;
  const safeCoverSrc = localCoverPreview ?? coverCandidates[coverCandidateIndex] ?? null;
  const showCoverLoadingState = Boolean(data.cover) && !safeCoverSrc && !coverError;
  const normalizedPartnerCode = data.partnerCode.trim().toUpperCase();
  // A partner cabinet: every release carries the partner's own code, filled in here and locked.
  const partnerUpload = usePartnerUpload();
  const lockedPartnerCode = partnerUpload?.code || null;

  React.useEffect(() => {
    if (lockedPartnerCode && data.partnerCode !== lockedPartnerCode) set("partnerCode", lockedPartnerCode);
  }, [lockedPartnerCode, data.partnerCode, set]);

  React.useEffect(() => {
    setCoverCandidateIndex(0);
  }, [data.cover, coverCandidates.length]);

  React.useEffect(() => {
    if (normalizedPartnerCode === partnerCodeState.validatedCode) return;
    setPartnerCodeState({
      status: "idle",
      message: null,
      validatedCode: ""
    });
  }, [normalizedPartnerCode, partnerCodeState.validatedCode]);

  // A cover that passed the size checks waits for the artist's "Убедитесь" confirmation.
  const [pendingCover, setPendingCover] = React.useState<{
    dataUrl: string;
    meta: { mimeType: string; sizeBytes: number; width: number; height: number; dpi: number };
  } | null>(null);
  const savePendingCover = React.useCallback(() => {
    if (!pendingCover) return;
    patch({ cover: pendingCover.dataUrl, coverUpload: null, coverMeta: pendingCover.meta, coverAi: false });
    setPendingCover(null);
  }, [patch, pendingCover]);
  const replacePendingCover = React.useCallback(() => {
    setPendingCover(null);
    document.getElementById("cover-upload")?.click();
  }, []);

  const onCoverPick = React.useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // The same file can be picked again after "Заменить файл".
      e.target.value = "";
      if (!file) return;

      setCoverError(null);

      if (!COVER_ALLOWED_TYPES.has(file.type.toLowerCase())) {
        setCoverError("Обложка должна быть в формате JPG, PNG, WEBP или GIF.");
        return;
      }

      if (file.size > COVER_MAX_SIZE_BYTES) {
        setCoverError("Размер обложки не должен превышать 20 МБ.");
        return;
      }

      try {
        const { width, height } = await readImageSize(file);

        if (width < COVER_MIN_SIZE_PX || height < COVER_MIN_SIZE_PX) {
          setCoverError("Минимальное разрешение обложки — 1400×1400 px.");
          return;
        }

        if (width > COVER_MAX_SIZE_PX || height > COVER_MAX_SIZE_PX) {
          setCoverError("Максимальное разрешение обложки — 6000×6000 px.");
          return;
        }

        const dataUrl = await readAsDataUrl(file);

        setPendingCover({
          dataUrl,
          meta: {
            mimeType: file.type,
            sizeBytes: file.size,
            width,
            height,
            dpi: 72
          }
        });
      } catch {
        setCoverError("Не удалось обработать обложку. Попробуйте другой файл.");
      }
    },
    []
  );

  const addPerson = () => {
    patch({
      persons: [...data.persons, { id: crypto.randomUUID(), name: "", role: "" }]
    });
  };

  const updatePerson = (id: string, field: "name" | "role", value: string) => {
    patch({
      persons: data.persons.map((p) => {
        if (p.id !== id) return p;
        // Another name is another artist: the profiles picked for the old one no longer apply.
        if (field === "name" && value.trim() !== p.name.trim()) {
          return { ...p, name: value, platformProfiles: [], isNewArtist: false };
        }
        return { ...p, [field]: value };
      })
    });
  };

  const updatePersonProfiles = (id: string, next: Pick<PersonRole, "platformProfiles" | "isNewArtist">) => {
    patch({ persons: data.persons.map((p) => (p.id === id ? { ...p, ...next } : p)) });
  };

  const removePerson = (id: string) => {
    patch({ persons: data.persons.filter((p) => p.id !== id) });
  };

  const canAddPerson = data.persons.every(
    (person) => person.name.trim().length > 0 && person.role.trim().length > 0
  );


  const applyPartnerCode = React.useCallback(async () => {
    const rawCode = data.partnerCode.trim();
    if (!rawCode) {
      setPartnerCodeState({
        status: "invalid",
        message: "Введите партнёрский код.",
        validatedCode: ""
      });
      return;
    }

    setPartnerCodeState({
      status: "loading",
      message: null,
      validatedCode: ""
    });

    try {
      const response = await fetch("/api/partner-codes/validate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          code: rawCode
        })
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; code?: string; message?: string; error?: string }
        | null;

      if (!response.ok || !payload?.ok) {
        setPartnerCodeState({
          status: "invalid",
          message: resolvePartnerCodeErrorMessage({
            status: response.status,
            payload
          }),
          validatedCode: ""
        });
        return;
      }

      const validatedCode = payload.code?.trim() || rawCode.toUpperCase();
      set("partnerCode", validatedCode);
      setPartnerCodeState({
        status: "valid",
        message: "Код применён. Оплата всего релиза будет покрыта.",
        validatedCode
      });
    } catch {
      setPartnerCodeState({
        status: "invalid",
        message: "Не удалось проверить код. Попробуйте ещё раз.",
        validatedCode: ""
      });
    }
  }, [data.partnerCode, set]);

  const coverField = (
    <div data-wizard-anchor="info-cover" className="flex h-full flex-col rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(27,27,31,0.82),rgba(17,17,20,0.78))] p-5">
      <FieldLabel required>Обложка</FieldLabel>
      {/* One column (phone, narrow window): a small cover with the rule beside it instead of a half-screen square. */}
      <div className="mt-3 flex items-center gap-4 xl:block">
      <label
        htmlFor="cover-upload"
        className="group relative grid aspect-square w-32 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-[22px] border border-white/[0.08] bg-white/[0.02] transition-colors sm:w-40 xl:w-full hover:border-[var(--ux-accent)]/55 hover:bg-white/[0.04]"
      >
        {safeCoverSrc ? (
          <Image
            src={safeCoverSrc}
            alt="Обложка релиза"
            fill
            sizes="280px"
            className="object-cover"
            onError={() =>
              setCoverCandidateIndex((prev) =>
                prev + 1 < coverCandidates.length ? prev + 1 : coverCandidates.length
              )
            }
          />
        ) : showCoverLoadingState ? (
          <span className="flex flex-col items-center gap-2 text-center text-white/48">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span className="text-[12px]">Подготавливаем превью…</span>
          </span>
        ) : (
          <span className="flex flex-col items-center gap-2 text-center text-white/40">
            <Upload className="h-5 w-5" />
            <span className="text-[12px]">Загрузить файл</span>
          </span>
        )}
        <input
          id="cover-upload"
          type="file"
          accept="image/jpeg,image/jpg,image/png,image/webp,image/gif"
          className="sr-only"
          onChange={(event) => {
            void onCoverPick(event);
          }}
        />
      </label>
      <p className="min-w-0 text-[11px] leading-5 text-white/40 xl:mt-2">
        JPG/PNG, до 20 МБ, 1400×1400 — 6000×6000, не менее 72 dpi.
      </p>
      </div>
      {coverError ? <p className="mt-2 text-[12px] text-rose-300">{coverError}</p> : null}
      <div className="mt-4 border-t border-white/[0.08] pt-4">
        <Checkbox
          checked={data.coverAi}
          onChange={(value) => set("coverAi", value)}
          label="Обложка сделана с помощью ИИ"
          description="Отметьте, если изображение полностью или частично создала нейросеть. Площадки просят это указывать."
        />
      </div>
      {pendingCover ? (
        <CoverConfirmModal
          src={pendingCover.dataUrl}
          onReplace={replacePendingCover}
          onSave={savePendingCover}
          onClose={() => setPendingCover(null)}
        />
      ) : null}
    </div>
  );

  if (section === "cover") {
    return (
      <div className="space-y-5">
        <WizardCard className="overflow-hidden px-0 py-0">
          <div className="px-7 py-7 sm:px-9 sm:py-8">
            <section className="space-y-6">
              <div className="space-y-2">
                <p className="text-[13px] font-medium text-white/45">{stepLabel}</p>
                <h3 className="text-[30px] font-black tracking-[-0.03em] text-white sm:text-[34px]">Новая обложка</h3>
                <p className="text-[15px] text-[var(--ux-text-secondary)]">
                  Загрузите обложку, которая заменит опубликованную. Остальные данные релиза не меняются.
                </p>
              </div>
              <div className="max-w-[320px]">{coverField}</div>
            </section>
          </div>
        </WizardCard>
      </div>
    );
  }

  if (section === "basics") {
    const subgenres = subgenresOf(data.genre) ?? [];
    return (
      <div className="space-y-5">
        <WizardCard className="overflow-hidden px-0 py-0">
          <div className="px-7 py-7 sm:px-9 sm:py-8">
            <section className="space-y-6">
              <div className="space-y-2">
                <p className="text-[13px] font-medium text-white/45">{stepLabel}</p>
                <h3 className="text-[30px] font-black tracking-[-0.03em] text-white sm:text-[34px]">
                  Обложка и информация о релизе
                </h3>
                <p className="text-[15px] text-[var(--ux-text-secondary)]">
                  Укажите название, жанр и язык. Стандартный лейбл доступен всем.
                </p>
              </div>

              <div className="grid items-stretch gap-6 xl:grid-cols-[260px_minmax(0,1fr)]">
                {coverField}

                <div data-wizard-anchor="info-basics" className="flex h-full flex-col gap-5 rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(27,27,31,0.82),rgba(17,17,20,0.78))] p-5">
                  <div className="grid gap-4 sm:grid-cols-[minmax(0,0.96fr)_minmax(0,1.04fr)]">
                    <div className="min-w-0">
                      <FieldLabel
                        required
                        tooltip="Наименования на языках, использующих кириллицу, не должны быть представлены на транслите, если вы планируете отгрузку в Apple Music"
                        tooltipLabel="Подробнее о поле Название релиза"
                      >
                        Название релиза
                      </FieldLabel>
                      <TextInput
                        value={data.title}
                        onChange={(e) => set("title", e.target.value)}
                        placeholder="Введите название релиза"
                      />
                    </div>
                    <div className="min-w-0">
                      <FieldLabel
                        tooltip="Дополнительное название, например: Deluxe Edition, Remix, Acoustic Version. Если дополнительного названия нет, оставьте поле пустым"
                        tooltipLabel="Подробнее о поле Подзаголовок релиза"
                      >
                        Подзаголовок релиза
                      </FieldLabel>
                      <TextInput
                        value={data.subtitle}
                        onChange={(e) => set("subtitle", e.target.value)}
                        placeholder="Введите подзаголовок релиза"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-[minmax(0,0.96fr)_minmax(0,1.04fr)]">
                    <div className="min-w-0">
                      <FieldLabel required>Жанр</FieldLabel>
                      <Select
                        value={data.genre}
                        // Subgenres belong to a genre: another genre starts with none picked.
                        onChange={(genre) => patch({ genre, subgenre: "" })}
                        options={withSaved(GENRES, data.genre)}
                        placeholder="Выберите жанр"
                      />
                    </div>
                    <div className="min-w-0">
                      <FieldLabel required={subgenres.length > 0}>Поджанр</FieldLabel>
                      {subgenres.length > 0 || data.subgenre ? (
                        <Select
                          value={data.subgenre}
                          onChange={(v) => set("subgenre", v)}
                          options={withSaved(subgenres, data.subgenre)}
                          placeholder="Выберите поджанр"
                        />
                      ) : (
                        <TextInput disabled aria-label="Поджанр" value={data.genre ? "У этого жанра нет поджанров" : "Сначала выберите жанр"} />
                      )}
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-[minmax(0,0.96fr)_minmax(0,1.04fr)]">
                    <div className="min-w-0">
                      <FieldLabel
                        required
                        tooltip="Язык, на котором представлена основная информация о релизе"
                        tooltipLabel="Подробнее о поле Язык метаданных"
                      >
                        Язык метаданных
                      </FieldLabel>
                      <Select
                        value={data.language}
                        onChange={(v) => set("language", v)}
                        options={RELEASE_LANGUAGE_OPTIONS}
                        placeholder="Выберите язык"
                      />
                    </div>
                    <ImprintField access={imprintAccess} />
                  </div>
                </div>
              </div>
            </section>
          </div>
        </WizardCard>
      </div>
    );
  }

  if (section === "persons") {
    return (
      <div className="space-y-5">
        <WizardCard className="overflow-hidden px-0 py-0">
          <div className="px-7 py-7 sm:px-9 sm:py-8">
            <section className="space-y-6">
              <div className="space-y-2">
                <p className="text-[13px] font-medium text-white/45">{stepLabel}</p>
                <h3 className="text-[30px] font-black tracking-[-0.03em] text-white">Персоны и роли</h3>
                <p className="text-[15px] text-[var(--ux-text-secondary)]">
                  Для Исполнителей, feat. и Remixer укажите псевдоним артиста.
                </p>
              </div>

              <div data-wizard-anchor="info-persons" className="rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(27,27,31,0.82),rgba(17,17,20,0.78))] p-5">
                {data.persons.length === 0 ? (
                  <p className="mb-3 text-[12.5px] text-[#ff5d6d]">
                    Добавьте хотя бы одну персону и присвойте ей роль
                  </p>
                ) : null}

                <div className="space-y-2">
                  {data.persons.map((p) => (
                    <div key={p.id} className="space-y-2">
                    <div className="grid gap-2 sm:grid-cols-[1fr_180px_auto]">
                      <TextInput
                        placeholder="Псевдоним / имя"
                        value={p.name}
                        onChange={(e) => updatePerson(p.id, "name", e.target.value)}
                      />
                      <Select
                        value={p.role}
                        onChange={(v) => updatePerson(p.id, "role", v)}
                        options={releasePersonRoleOptions}
                        placeholder="Роль"
                      />
                      <button
                        type="button"
                        onClick={() => removePerson(p.id)}
                        className="grid h-[52px] w-[52px] place-items-center rounded-[16px] border border-[var(--ux-accent)]/18 bg-[var(--ux-accent)]/[0.08] text-[var(--ux-accent)]/80 transition-colors hover:border-[var(--ux-accent)]/36 hover:bg-[var(--ux-accent)]/[0.14] hover:text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <ArtistPlatformPicker person={p} onChange={(next) => updatePersonProfiles(p.id, next)} />
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={addPerson}
                  disabled={!canAddPerson}
                  className={cn(
                    "mt-4 inline-flex h-11 items-center gap-2 rounded-[16px] border px-4 text-[12.5px] font-medium transition-colors",
                    canAddPerson
                      ? "border-white/[0.1] bg-white/[0.03] text-white/86 hover:border-white/[0.18] hover:bg-white/[0.05]"
                      : "cursor-not-allowed border-white/[0.06] bg-white/[0.02] text-white/28"
                  )}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Добавить персону
                </button>
              </div>
            </section>
          </div>
        </WizardCard>
      </div>
    );
  }

  if (section === "codes") {
    return (
      <div className="space-y-5">
        <WizardCard className="overflow-hidden px-0 py-0">
          <div className="px-7 py-7 sm:px-9 sm:py-8">
            <section className="space-y-6">
              <div className="space-y-2">
                <p className="text-[13px] font-medium text-white/45">{stepLabel}</p>
                <h3 className="text-[30px] font-black tracking-[-0.03em] text-white">Коды и даты релиза</h3>
                <p className="text-[15px] text-[var(--ux-text-secondary)]">
                  Когда релиз выйдет и под какими кодами.
                </p>
              </div>

              {data.transfer ? <TransferBlock /> : null}

              <div className="rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(27,27,31,0.82),rgba(17,17,20,0.78))] p-5 sm:p-7">
                <h4 className="mb-5 text-[15px] font-semibold text-white">Даты</h4>
                <div className="grid gap-x-4 gap-y-5 sm:grid-cols-3">
                  <div className="min-w-0">
                    <FieldLabel required>Предзаказ</FieldLabel>
                    <ReleaseDatePicker value={data.preorderDate} onChange={(value) => set("preorderDate", value)} promo={false} label="Дата предзаказа" />
                  </div>
                  <div className="min-w-0">
                    <FieldLabel required>Старт</FieldLabel>
                    <ReleaseDatePicker value={data.startDate} onChange={(value) => set("startDate", value)} promo={false} label="Дата старта" />
                  </div>
                  <div className="min-w-0">
                    <FieldLabel required>Релиз</FieldLabel>
                    <ReleaseDatePicker value={data.releaseDate} onChange={(value) => set("releaseDate", value)} />
                  </div>
                </div>
                {data.transfer ? null : <PromoDateHint value={data.releaseDate} />}
                <ModerationDateHint dates={[data.preorderDate, data.startDate, data.releaseDate]} className="mt-5" />
              </div>

              <div data-wizard-anchor="info-codes" className="rounded-[24px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(27,27,31,0.82),rgba(17,17,20,0.78))] p-5 sm:p-7">
                <h4 className="mb-5 text-[15px] font-semibold text-white">Коды и права</h4>
                <div className="grid gap-x-4 gap-y-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                  <div className="min-w-0">
                      <FieldLabel
                        tooltip="Универсальный код продукта. Он нужен для идентификации релизов на разных площадках и для последующей отчетности. Если у вас его нет, оставьте поле пустым, мы присвоим код самостоятельно"
                        tooltipLabel="Подробнее о поле UPC"
                      >
                        UPC
                      </FieldLabel>
                    <TextInput
                      value={data.upc}
                      onChange={(e) => set("upc", e.target.value)}
                      placeholder="12-14 цифр"
                      className="w-full"
                    />
                  </div>
                  <div className="min-w-0">
                    <FieldLabel required>Год прав</FieldLabel>
                    <TextInput
                      value={data.rightsYear}
                      onChange={(e) => set("rightsYear", e.target.value)}
                      placeholder="ГГГГ"
                      inputMode="numeric"
                      maxLength={4}
                      className="w-full tabular-nums"
                    />
                  </div>
                  <div className="min-w-0 sm:col-span-2">
                      <FieldLabel
                        tooltip="Ваш собственный код релиза. Укажите его для получения в финансовых отчетах"
                        tooltipLabel="Подробнее о поле Код партнёра"
                      >
                        Код партнёра
                      </FieldLabel>
                    {partnerUpload?.label ? (
                      <p className="flex items-start gap-2 text-[12px] text-white/50">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
                        <span>Код ставит лейбл «{partnerUpload.brandName}» — заполнять не нужно.</span>
                      </p>
                    ) : lockedPartnerCode ? (
                      <div className="grid gap-1.5">
                        <TextInput value={lockedPartnerCode} readOnly aria-readonly className="w-full min-w-0 cursor-not-allowed opacity-80" />
                        <p className="flex items-start gap-2 text-[12px] text-white/50">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
                          <span>Код вашего кабинета «{partnerUpload?.brandName}» ставится на каждый релиз автоматически.</span>
                        </p>
                      </div>
                    ) : (
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_180px]">
                      <TextInput
                        value={data.partnerCode}
                        onChange={(e) => set("partnerCode", e.target.value)}
                        placeholder="PARTNER-001"
                        className="w-full min-w-0"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          void applyPartnerCode();
                        }}
                        disabled={!data.partnerCode.trim() || partnerCodeState.status === "loading"}
                        className={cn(
                          "inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-[16px] border px-5 text-[12.5px] font-medium transition-colors",
                          !data.partnerCode.trim() || partnerCodeState.status === "loading"
                            ? "cursor-not-allowed border-white/[0.08] bg-white/[0.03] text-white/30"
                            : "border-[var(--ux-accent)]/35 bg-[var(--ux-accent)]/12 text-white hover:border-[var(--ux-accent)]/50 hover:bg-[var(--ux-accent)]/18"
                        )}
                      >
                        {partnerCodeState.status === "loading" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        Применить
                      </button>
                    </div>
                    )}
                    {!lockedPartnerCode && partnerCodeState.message ? (
                      <p
                        className={cn(
                          "mt-2 flex items-start gap-2 text-[12px]",
                          partnerCodeState.status === "valid" ? "text-emerald-300" : "text-rose-300"
                        )}
                      >
                        {partnerCodeState.status === "valid" ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{partnerCodeState.message}</span>
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </WizardCard>
      </div>
    );
  }

  return <StoresStep />;
}
