"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";

import { RELEASE_LANGUAGE_OPTIONS } from "@/lib/languages";
import { authorNeedsLegalName, groupPersonRows, patchPersonGroup, removePersonGroup, setPersonGroupRoles } from "@/lib/person-groups";
import { trackPersonRoleOptions } from "@/lib/person-roles";
import {
  getFocusTrackLimit,
  getTrackAuthorCoverage
} from "@/lib/release-policy";
import { hasTrackRole, TRACK_COPY_ROLES, type TrackCopyItem } from "@/lib/track-copy";
import { checkVideoShotFileLength, VIDEO_SHOT_LENGTH_HINT } from "@/lib/video-shot-duration";

import { LyricsCheckPanel } from "./lyrics-check-panel";
import { ArtistPlatformPicker } from "./artist-platform-picker";
import { CodeInput } from "./accepted-codes";
import { RoleMultiSelect } from "./role-multi-select";
import { SyncedLyricsCard } from "./synced-lyrics-card";
import { TrackCopyButton } from "./track-copy-button";
import { artistWithReleaseChoice, PersonAvatar, personPhoto } from "./release-art";
import { useWizard, type TrackMeta } from "./wizard-context";
import { Checkbox, FieldLabel, InfoTooltip, Select, TextArea, TextInput } from "./wizard-ui";

const TRACK_LANGUAGE_OPTIONS = [...RELEASE_LANGUAGE_OPTIONS, { value: "Без слов", label: "Без слов" }];
type TrackAssetKind = "syncedLyrics" | "ringtone" | "video" | "videoShot";
type AiTrackField =
  | "aiGeneratedFullTrack"
  | "aiGeneratedMusicOnly"
  | "aiGeneratedLyricsOnly"
  | "aiProcessedTrackOnly";

function normalizePercentInput(raw: string): string {
  const cleaned = raw.replace(",", ".").replace(/[^\d.]/gu, "");
  if (!cleaned) return "";
  const [intPart, ...rest] = cleaned.split(".");
  const joined = rest.length > 0 ? `${intPart}.${rest.join("")}` : intPart;
  const numeric = Number(joined);
  if (!Number.isFinite(numeric)) return "";
  if (numeric < 0) return "0";
  if (numeric > 100) return "100";
  return joined;
}

export function TrackMetaForm({
  meta,
  hasAudio,
  audioKey,
  onPatch,
  uploadingAssetKind,
  onUploadAsset,
  onRemoveAsset,
  onCopy
}: {
  meta: TrackMeta;
  hasAudio: boolean;
  audioKey?: string | null;
  onPatch: (patch: Partial<TrackMeta>) => void;
  uploadingAssetKind: TrackAssetKind | null;
  onUploadAsset: (kind: TrackAssetKind, file: File) => void;
  onRemoveAsset: (kind: TrackAssetKind) => void;
  /** Set when the release has other tracks to copy to. */
  onCopy?: (item: TrackCopyItem) => void;
}) {
  const [rightsError, setRightsError] = React.useState<string | null>(null);

  const setAiAssistanceUsed = (checked: boolean) => {
    onPatch({
      aiAssistanceUsed: checked,
      ...(checked
        ? {}
        : {
            aiGeneratedFullTrack: false,
            aiGeneratedMusicOnly: false,
            aiGeneratedLyricsOnly: false,
            aiProcessedTrackOnly: false
          })
    });
  };

  const setAiField = (field: AiTrackField, checked: boolean) => {
    onPatch({
      aiAssistanceUsed: checked ? true : meta.aiAssistanceUsed,
      [field]: checked
    } as Partial<TrackMeta>);
  };

  const setCopyrightPct = (value: string) => {
    const normalized = normalizePercentInput(value);
    if (value.trim() && normalized === "100" && Number(value.replace(",", ".")) > 100) {
      setRightsError("Доля не может быть больше 100%");
    } else {
      setRightsError(null);
    }
    onPatch({ copyrightPct: normalized });
  };

  const setRelatedRightsPct = (value: string) => {
    const normalized = normalizePercentInput(value);
    if (value.trim() && normalized === "100" && Number(value.replace(",", ".")) > 100) {
      setRightsError("Доля не может быть больше 100%");
    } else {
      setRightsError(null);
    }
    onPatch({ relatedRightsPct: normalized });
  };

  const addPerson = () =>
    onPatch({
      trackPersons: [
        ...meta.trackPersons,
        { id: crypto.randomUUID(), name: "", role: "" }
      ]
    });

  const people = groupPersonRows(meta.trackPersons);
  // Another name is another artist: the card picked for the old one no longer applies.
  const setPersonName = (key: string, before: string, name: string) =>
    onPatch({
      trackPersons: patchPersonGroup(meta.trackPersons, key, name.trim() !== before.trim() ? { name, platformProfiles: [], isNewArtist: false } : { name })
    });
  const setPersonRoles = (key: string, roles: string[]) =>
    onPatch({ trackPersons: setPersonGroupRoles(meta.trackPersons, key, roles, () => crypto.randomUUID()) });
  const removePerson = (key: string) => onPatch({ trackPersons: removePersonGroup(meta.trackPersons, key) });

  const canAddPerson = meta.trackPersons.every(
    (person) => person.name.trim().length > 0 && person.role.trim().length > 0
  );
  const authorCoverage = getTrackAuthorCoverage(meta.trackPersons);
  const hasRequiredAuthors =
    authorCoverage.hasMusicAuthor && authorCoverage.hasLyricsAuthor;

  const { data: wizardData } = useWizard();

  const focusLimit = getFocusTrackLimit({
    releaseType: wizardData.type,
    releaseKind: wizardData.releaseKind,
    trackCount: wizardData.tracks.length
  });

  const focusSelectedCount = wizardData.tracks.filter((track) => track.meta.focusTrack).length;
  const focusDisabled = !meta.focusTrack && (focusLimit === 0 || focusSelectedCount >= focusLimit);

  return (
    <div className="space-y-4 border-t border-white/[0.08] pt-4">
      {!hasAudio ? (
        <p className="rounded-lg border border-[#d8933d]/25 bg-[#d8933d]/10 px-3 py-2 text-[12px] text-[#f5ddbc]">
          Трек создан без аудиофайла. Для отправки релиза уберите стриминговые площадки или загрузите аудио.
        </p>
      ) : null}

      <div className="space-y-5">
              <div className="space-y-4 border-t border-white/[0.06] pt-5 first:border-t-0 first:pt-0">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel
                      required
                      tooltip="Наименования на языках, использующих кириллицу, не должны быть представлены на транслите, если вы планируете отгрузку в Apple Music"
                      tooltipLabel="Подробнее о поле Название трека"
                    >
                      Название трека
                    </FieldLabel>
                    <TextInput
                      value={meta.title}
                      onChange={(e) => onPatch({ title: e.target.value })}
                      placeholder="Введите название трека"
                    />
                  </div>
                  <div>
                    <FieldLabel hint="Необязательно">Подзаголовок</FieldLabel>
                    <TextInput
                      value={meta.subtitle}
                      onChange={(e) => onPatch({ subtitle: e.target.value })}
                      placeholder="Введите подзаголовок"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 border-t border-white/[0.06] pt-5 first:border-t-0 first:pt-0">
                <h4 className="text-[14px] font-semibold text-white">Идентификация</h4>
                <p className="text-[11px] text-white/50">
                  Если ISRC отсутствует, система присвоит код после модерации.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel>ISRC</FieldLabel>
                    <CodeInput label="ISRC" value={meta.isrc} onChange={(isrc) => onPatch({ isrc })} placeholder="CCXXXYYNNNNN" />
                  </div>
                </div>
              </div>

              <div className="space-y-3 border-t border-white/[0.06] pt-5 first:border-t-0 first:pt-0">
                <h4 className="text-[14px] font-semibold text-white">Персоны и роли</h4>
                <p className="text-[11px] text-white/50">
                  Одному человеку можно отметить сразу несколько ролей. Для Исполнителей, Соисполнителей (feat.), Remixer указывайте псевдоним артиста. Для ролей «Автор музыки» и «Автор слов» — фактические имя и фамилию.
                </p>
                <div className="space-y-2">
                  {people.map((person) => (
                    <div key={person.key}>
                      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
                        <PersonAvatar src={personPhoto(person.lead, wizardData.persons)} className="size-12" />
                        <TextInput
                          placeholder="Псевдоним / имя"
                          value={person.name}
                          onChange={(e) => setPersonName(person.key, person.name, e.target.value)}
                        />
                        <div className="col-span-3 row-start-2 sm:col-span-1 sm:row-start-auto">
                          <RoleMultiSelect roles={person.roles} onChange={(roles) => setPersonRoles(person.key, roles)} options={trackPersonRoleOptions} personName={person.name} />
                        </div>
                        <button
                          type="button"
                          onClick={() => removePerson(person.key)}
                          aria-label={`Удалить: ${person.name.trim() || "персона без имени"}`}
                          className="grid h-12 w-12 place-items-center rounded-xl border border-white/[0.08] text-white/50 transition-colors hover:border-[#ff5d6d]/40 hover:text-[#ff5d6d]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-2 empty:hidden">
                        <ArtistPlatformPicker
                          person={artistWithReleaseChoice(person.lead, wizardData.persons)}
                          roles={person.roles}
                          onChange={(next) => onPatch({ trackPersons: patchPersonGroup(meta.trackPersons, person.key, next) })}
                        />
                      </div>
                      {authorNeedsLegalName(person) ? (
                        <p className="mt-1.5 text-[12px] text-[#f5ddbc]">Для автора нужны настоящие имя и фамилия. Псевдоним артиста добавьте отдельной строкой.</p>
                      ) : null}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={addPerson}
                  disabled={!canAddPerson}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] transition-colors ${
                    canAddPerson
                      ? "border-white/[0.08] bg-white/[0.03] text-white hover:border-[var(--ux-accent)]/35 hover:bg-white/[0.05]"
                      : "cursor-not-allowed border-white/[0.06] bg-white/[0.02] text-white/[0.28]"
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Добавить персону
                </button>
                {!hasRequiredAuthors ? (
                  <p className="text-[11px] text-rose-300">
                    Добавьте автора музыки и автора слов для этого трека.
                  </p>
                ) : null}
                {onCopy ? (
                  <div>
                    <p className="text-[13px] font-semibold text-white">Скопировать в другие треки</p>
                    <div className="mt-1 flex flex-wrap gap-x-5">
                      {TRACK_COPY_ROLES.map(({ role, label }) => (
                        <TrackCopyButton key={role} label={label} disabled={!hasTrackRole(meta, role)} onCopy={() => onCopy({ role })} />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="space-y-3 border-t border-white/[0.06] pt-5 first:border-t-0 first:pt-0">
                <h4 className="text-[14px] font-semibold text-white">Права</h4>
                <p className="text-[11px] text-white/50">
                  Значение доли должно быть в диапазоне от 0 до 100.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel
                      required
                      tooltip="Укажите долю. Если авторов несколько, укажите сумму долей"
                      tooltipLabel="Подробнее о поле Авторские права"
                    >
                      © Доля, %
                    </FieldLabel>
                    <TextInput
                      inputMode="decimal"
                      value={meta.copyrightPct}
                      onChange={(e) => setCopyrightPct(e.target.value)}
                      placeholder="0"
                    />
                    {onCopy ? (
                      <TrackCopyButton label="Скопировать" description="Авторские права: скопировать в другие треки" onCopy={() => onCopy("copyright")} />
                    ) : null}
                  </div>
                  <div>
                    <FieldLabel
                      required
                      tooltip="Релиз может быть доставлен на площадки только при наличии 100%"
                      tooltipLabel="Подробнее о поле Смежные права"
                    >
                      ℗ Доля, %
                    </FieldLabel>
                    <TextInput
                      inputMode="decimal"
                      value={meta.relatedRightsPct}
                      onChange={(e) => setRelatedRightsPct(e.target.value)}
                      placeholder="100"
                    />
                  </div>
                </div>
                {rightsError ? (
                  <p className="text-[11px] text-rose-300">{rightsError}</p>
                ) : null}
              </div>

              <div className="space-y-3 border-t border-white/[0.06] pt-5 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <h4 className="text-[14px] font-semibold text-white">Дополнительные параметры</h4>
                  {onCopy ? (
                    <TrackCopyButton label="Скопировать" description="Дополнительные параметры: скопировать в другие треки" onCopy={() => onCopy("params")} />
                  ) : null}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel hint="Секунда начала превью на витрине">Начало предпрослушивания</FieldLabel>
                    <TextInput
                      value={meta.previewStart}
                      onChange={(e) => onPatch({ previewStart: e.target.value })}
                      placeholder="MM:SS"
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <FieldLabel hint="Если добавляете рингтон, укажите длительность">Рингтон, сек</FieldLabel>
                    <TextInput
                      value={meta.ringtoneDurationSec}
                      onChange={(e) => onPatch({ ringtoneDurationSec: e.target.value })}
                      placeholder="5 - 29.99"
                      inputMode="decimal"
                    />
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <Checkbox
                    checked={meta.instantGratification}
                    onChange={(v) => onPatch({ instantGratification: v })}
                    label="Instant Gratification"
                    description="До 50% треков релиза"
                    size="sm"
                  />

                  <Checkbox
                    checked={meta.focusTrack}
                    onChange={(v) => {
                      if (!v || !focusDisabled) {
                        onPatch({ focusTrack: v });
                      }
                    }}
                    label="Focus track"
                    description={
                      focusLimit === 0
                        ? "Недоступно для текущего типа/вида релиза"
                        : `Доступно: ${focusLimit}, выбрано: ${focusSelectedCount}`
                    }
                    size="sm"
                  />
                </div>

                {focusDisabled && !meta.focusTrack ? (
                  <p className="text-[11px] text-white/85">
                    Лимит Focus track уже исчерпан или опция недоступна для выбранного релиза.
                  </p>
                ) : null}
              </div>

              <div className="space-y-3 border-t border-white/[0.06] pt-5 first:border-t-0 first:pt-0">
                <h4 className="text-[14px] font-semibold text-white">Использование ИИ</h4>
                <Checkbox
                  checked={meta.aiAssistanceUsed}
                  onChange={setAiAssistanceUsed}
                  label="Использование ИИ"
                  description="Отметьте, если при создании трека использовался искусственный интеллект"
                  size="sm"
                />
                <div className="grid gap-2 border-l border-white/[0.08] pl-6 sm:grid-cols-2">
                  <Checkbox
                    checked={meta.aiGeneratedFullTrack}
                    onChange={(v) => setAiField("aiGeneratedFullTrack", v)}
                    label="Трек полностью сгенерирован ИИ (Текст + Музыка)"
                    size="sm"
                  />
                  <Checkbox
                    checked={meta.aiGeneratedMusicOnly}
                    onChange={(v) => setAiField("aiGeneratedMusicOnly", v)}
                    label="ИИ использован частично, только для генерации музыки"
                    size="sm"
                  />
                  <Checkbox
                    checked={meta.aiGeneratedLyricsOnly}
                    onChange={(v) => setAiField("aiGeneratedLyricsOnly", v)}
                    label="ИИ использован частично, только для генерации текста"
                    size="sm"
                  />
                  <Checkbox
                    checked={meta.aiProcessedTrackOnly}
                    onChange={(v) => setAiField("aiProcessedTrackOnly", v)}
                    label="ИИ использован частично, только для обработки трека"
                    size="sm"
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-white/[0.06] pt-5 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <h4 className="text-[14px] font-semibold text-white">Версия трека</h4>
                  {onCopy ? (
                    <TrackCopyButton label="Скопировать" description="Версия трека: скопировать в другие треки" onCopy={() => onCopy("version")} />
                  ) : null}
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <Checkbox
                    checked={meta.versionExplicit}
                    onChange={(v) => onPatch({ versionExplicit: v })}
                    label="Explicit"
                    size="sm"
                  />
                  <Checkbox
                    checked={meta.versionLive}
                    onChange={(v) => onPatch({ versionLive: v })}
                    label="Live"
                    size="sm"
                  />
                  <Checkbox
                    checked={meta.versionCover}
                    onChange={(v) => onPatch({ versionCover: v })}
                    label="Cover"
                    size="sm"
                  />
                  <Checkbox
                    checked={meta.versionRemix}
                    onChange={(v) => onPatch({ versionRemix: v })}
                    label="Remix"
                    size="sm"
                  />
                  <Checkbox
                    checked={meta.versionInstrumental}
                    onChange={(v) => onPatch({ versionInstrumental: v })}
                    label="Instrumental"
                    size="sm"
                  />
                  <Checkbox
                    checked={meta.versionDrugReference}
                    onChange={(v) => onPatch({ versionDrugReference: v })}
                    label={
                      <span className="inline-flex items-center gap-1.5">
                        <span>Упоминание наркотических/психотропных веществ</span>
                        <InfoTooltip
                          content="Отметка поставлена в целях информирования и соблюдения норм закона. В соответствии с требованиями Федерального закона от 08.08.2024 № 224-ФЗ, если трек содержит упоминания, которые могут быть интерпретированы как связанные с наркотическими средствами или психотропными веществами, отметьте этот пункт."
                          ariaLabel="Подробнее о поле Упоминание наркотических или психотропных веществ"
                        />
                      </span>
                    }
                    size="sm"
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-white/[0.06] pt-5 first:border-t-0 first:pt-0">
                <h4 className="text-[14px] font-semibold text-white">Виды использования</h4>
                <div>
                  <FieldLabel required>Язык трека</FieldLabel>
                  <Select
                    value={meta.metadataLanguage}
                    onChange={(v) => onPatch({ metadataLanguage: v })}
                    options={TRACK_LANGUAGE_OPTIONS}
                    placeholder="Выберите язык"
                    label="Язык трека"
                  />
                  {onCopy ? (
                    <TrackCopyButton
                      label="Скопировать"
                      description="Язык трека: скопировать в другие треки"
                      disabled={!meta.metadataLanguage}
                      onCopy={() => onCopy("language")}
                    />
                  ) : null}
                </div>
                {hasAudio ? (
                  <div>
                    <FieldLabel hint="Укажите текст трека дословно, как исполняется">
                      Текст трека
                    </FieldLabel>
                    <TextArea
                      value={meta.lyrics}
                      onChange={(e) => onPatch({ lyrics: e.target.value })}
                      placeholder="Введите текст трека"
                      className="min-h-[120px]"
                    />
                    <div className="mt-2.5">
                      <LyricsCheckPanel
                        lyrics={meta.lyrics}
                        language={meta.metadataLanguage}
                        explicitMarked={meta.versionExplicit}
                        drugsMarked={meta.versionDrugReference}
                        audioKey={audioKey}
                        onReplaceLyrics={(lyrics) => onPatch({ lyrics })}
                        onMarkExplicit={() => onPatch({ versionExplicit: true })}
                        onMarkDrugs={() => onPatch({ versionDrugReference: true })}
                      />
                    </div>
                  </div>
                ) : null}
                <SyncedLyricsCard
                  fileName={meta.syncedLyricsFile?.fileName ?? null}
                  uploading={uploadingAssetKind === "syncedLyrics"}
                  handoff={{ title: meta.title, lyrics: meta.lyrics, language: meta.metadataLanguage }}
                  onUpload={(file) => onUploadAsset("syncedLyrics", file)}
                  onRemove={() => onRemoveAsset("syncedLyrics")}
                />
                <div className="grid gap-3 pt-1 sm:grid-cols-2 xl:grid-cols-3">
                  <TrackAssetUploadCard
                    title="Рингтон"
                    description="Отрывок трека, который слушатели поставят на звонок или гудок."
                    specs={["Формат: .wav, .flac", "Длина: от 5 до 30 секунд"]}
                    kind="ringtone"
                    fileName={meta.ringtoneFile?.fileName ?? null}
                    uploading={uploadingAssetKind === "ringtone"}
                    onUploadAsset={onUploadAsset}
                    onRemoveAsset={onRemoveAsset}
                  />
                  <TrackAssetUploadCard
                    title="Клип к треку"
                    description="Видео появится на странице релиза в Apple Music рядом с треком."
                    specs={["Формат: .mov, .mp4", "Разрешение: 1920×1080 (Full HD)", "Размер: до 6 ГБ"]}
                    kind="video"
                    fileName={meta.videoFile?.fileName ?? null}
                    uploading={uploadingAssetKind === "video"}
                    onUploadAsset={onUploadAsset}
                    onRemoveAsset={onRemoveAsset}
                  />
                  <TrackAssetUploadCard
                    title="Видеошот"
                    description="Короткое зацикленное видео, которое крутится вместо обложки в Яндекс Музыке и Spotify."
                    specs={["Формат: .mp4, .mov", "Вертикальное 9:16, от 720×1280", VIDEO_SHOT_LENGTH_HINT]}
                    kind="videoShot"
                    checkFile={checkVideoShotFileLength}
                    fileName={meta.videoShotFile?.fileName ?? null}
                    uploading={uploadingAssetKind === "videoShot"}
                    onUploadAsset={onUploadAsset}
                    onRemoveAsset={onRemoveAsset}
                  />
                </div>
              </div>
      </div>
    </div>
  );
}

function TrackAssetUploadCard({
  title,
  description,
  specs,
  kind,
  fileName,
  uploading,
  checkFile,
  onUploadAsset,
  onRemoveAsset
}: {
  title: string;
  description: string;
  specs: string[];
  kind: TrackAssetKind;
  fileName: string | null;
  uploading: boolean;
  /** Returns why the file does not fit; it is then not uploaded and the reason shows in the card. */
  checkFile?: (file: File) => Promise<string | null>;
  onUploadAsset: (kind: TrackAssetKind, file: File) => void;
  onRemoveAsset: (kind: TrackAssetKind) => void;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);

  const pickFile = async (file: File) => {
    setFileError(null);
    const problem = checkFile ? await checkFile(file) : null;
    if (problem) setFileError(problem);
    else onUploadAsset(kind, file);
  };

  const accept =
    kind === "syncedLyrics"
      ? ".ttml"
      : kind === "ringtone"
        ? ".wav,.flac,audio/wav,audio/x-wav,audio/flac"
        : kind === "videoShot"
          ? ".mp4,.mov,video/mp4,video/quicktime"
          : ".mov,.mp4,.avi,video/quicktime,video/mp4,video/x-msvideo";

  return (
    <div className="flex flex-col rounded-2xl bg-white/[0.035] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
      <p className="text-[15px] font-semibold text-white">{title}</p>
      <p className="mt-1 text-[13px] leading-[1.5] text-white/55">{description}</p>
      <ul className="mt-2.5 space-y-0.5 text-[12.5px] text-white/60">
        {specs.map((spec) => (
          <li key={spec}>{spec}</li>
        ))}
      </ul>

      {fileName ? (
        <p className="mt-3 flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium text-emerald-300">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-emerald-400" />
          <span className="truncate">{fileName}</span>
        </p>
      ) : null}

      {fileError ? (
        <p role="alert" className="mt-3 text-[12.5px] leading-[1.45] text-rose-300">
          {fileError}
        </p>
      ) : null}

      <div className="mt-auto flex items-center gap-2 pt-3.5">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.14] px-4 text-[13px] font-semibold text-white/90 transition-[transform,border-color,background-color] duration-150 hover:border-white/30 hover:bg-white/[0.04] active:scale-[0.97] disabled:opacity-50"
        >
          {uploading ? "Загружаем…" : fileName ? "Заменить" : "+ Загрузить файл"}
        </button>
        {fileName ? (
          <button
            type="button"
            onClick={() => {
              setFileError(null);
              onRemoveAsset(kind);
            }}
            disabled={uploading}
            className="inline-flex h-9 items-center rounded-full px-3 text-[13px] font-semibold text-rose-300/90 transition-colors duration-150 hover:bg-rose-500/10 disabled:opacity-50"
          >
            Удалить
          </button>
        ) : null}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void pickFile(file);
          event.target.value = "";
        }}
      />
    </div>
  );
}
