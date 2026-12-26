"use client";

import * as React from "react";

import type { ContractStatusPayload } from "@/lib/contract-verification-shared";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user/user-avatar";
import { useCurrentUser } from "@/components/user/user-provider";
import { VerificationStatusBadge } from "@/components/verification/verification-status-badge";
import { normalizeArtistProfileType, type ArtistProfileType } from "@/lib/artist-profile-type";
import { ContractReadOnlyModal } from "@/components/verification/contract-readonly-modal";
import { userProfileNameSchema, validateAvatarDataUrl } from "@/lib/user-profile-policy";
import { cn } from "@/lib/utils";

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("read_failed"));
    reader.readAsDataURL(file);
  });
}

export function UserProfileForm({
  contractStatus
}: {
  contractStatus: ContractStatusPayload;
}) {
  const { user, loading, updateProfile, uploadAvatar, deleteAvatar } = useCurrentUser();
  const effectiveVerification = user?.verification ?? contractStatus;
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [artistProfileType, setArtistProfileType] = React.useState<ArtistProfileType>("artist");
  const [saving, setSaving] = React.useState(false);
  const [avatarLoading, setAvatarLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<{ name?: string; avatar?: string }>({});
  const [success, setSuccess] = React.useState<string | null>(null);
  const [contractViewerOpen, setContractViewerOpen] = React.useState(false);

  const canViewContract = Boolean(effectiveVerification.verificationId) &&
    effectiveVerification.status !== "not_signed" &&
    effectiveVerification.status !== "unavailable";

  React.useEffect(() => {
    if (!user) return;
    setName(user.name);
    // VK sign-ins without an email get a reserved .invalid address; show it as missing.
    setEmail(user.email.endsWith(".invalid") ? "" : user.email);
    setArtistProfileType(normalizeArtistProfileType(user.artistProfileType));
  }, [user]);

  async function onSaveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setFieldErrors({});

    const parsedName = userProfileNameSchema.safeParse(name);
    if (!parsedName.success) {
      setFieldErrors({ name: parsedName.error.issues[0]?.message ?? "Проверьте имя." });
      return;
    }

    setSaving(true);
    try {
      await updateProfile({
        name: parsedName.data,
        artistProfileType
      });
      setSuccess("Профиль обновлён.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Не удалось обновить профиль.");
    } finally {
      setSaving(false);
    }
  }

  async function onAvatarChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccess(null);
    setFieldErrors((current) => ({ ...current, avatar: undefined }));

    setAvatarLoading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const check = validateAvatarDataUrl(dataUrl);
      if (!check.ok) {
        setFieldErrors((current) => ({ ...current, avatar: check.error ?? "Некорректный аватар." }));
        return;
      }
      await uploadAvatar({ imageDataUrl: dataUrl });
      setSuccess("Аватар обновлён.");
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Не удалось загрузить аватар."
      );
    } finally {
      setAvatarLoading(false);
      event.target.value = "";
    }
  }

  async function onDeleteAvatar() {
    setError(null);
    setSuccess(null);
    setFieldErrors((current) => ({ ...current, avatar: undefined }));
    setAvatarLoading(true);
    try {
      await deleteAvatar();
      setSuccess("Аватар удалён.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Не удалось удалить аватар.");
    } finally {
      setAvatarLoading(false);
    }
  }

  return (
    <Card>
      <CardContent className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <UserAvatar name={user?.name} avatarUrl={user?.avatarUrl} size="lg" className="!h-[72px] !w-[72px]" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[20px] font-semibold tracking-[-0.01em] text-white">{user?.name ?? "Профиль"}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-white/[0.12] px-3 text-[13px] font-medium text-white/85 transition-colors hover:border-white/25 hover:text-white">
                {avatarLoading ? "Загрузка..." : "Сменить фото"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/jpg"
                  className="hidden"
                  onChange={onAvatarChange}
                  disabled={avatarLoading}
                />
              </label>
              {user?.avatarUrl ? (
                <button
                  type="button"
                  onClick={() => void onDeleteAvatar()}
                  disabled={avatarLoading}
                  className="h-9 rounded-lg px-2.5 text-[13px] font-medium text-white/55 transition-colors hover:text-white disabled:opacity-50"
                >
                  Удалить
                </button>
              ) : null}
              <span className="text-[12.5px] text-white/45">JPG, PNG или WEBP до 2 МБ</span>
            </div>
            {fieldErrors.avatar ? <p className="mt-1.5 text-[13px] text-rose-300">{fieldErrors.avatar}</p> : null}
          </div>
        </div>

        {(error || success) ? (
          <div
            className={cn(
              error ? "ux-error text-rose-100" : "ux-surface-soft text-emerald-100 border-emerald-400/[0.24] bg-emerald-500/10",
              "rounded-2xl px-4 py-3 text-sm font-medium"
            )}
            role={error ? "alert" : "status"}
            aria-live="polite"
          >
            {error ?? success}
          </div>
        ) : null}

        <form className="grid gap-5" onSubmit={onSaveProfile}>
          <section className="border-t border-white/[0.07] pt-5">
            <div className="grid gap-5 md:grid-cols-2">
              <Field label="Имя" error={fieldErrors.name} htmlFor="profile-name">
                <Input
                  id="profile-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ваше имя"
                  disabled={loading || saving}
                  aria-invalid={fieldErrors.name ? true : undefined}
                />
              </Field>

              <Field label="Email" htmlFor="profile-email">
                <Input id="profile-email" type="email" value={email} placeholder="Не указан" readOnly disabled />
                <p className="text-[13px] text-white/60"><a href="#security" className="underline underline-offset-2 hover:text-white">Изменить</a> можно на вкладке «Вход и пароль».</p>
              </Field>
            </div>
          </section>

          <div>
            <button
              type="submit"
              disabled={loading || saving}
              className="ux-button-primary inline-flex h-11 w-full items-center justify-center rounded-xl px-6 text-[14px] font-semibold text-white sm:w-auto disabled:opacity-50"
            >
              {saving ? "Сохранение..." : "Сохранить"}
            </button>
          </div>
        </form>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-5">
          <div>
            <p className="text-[15px] font-medium text-white">Договор</p>
            <p className="mt-0.5 text-[13px] text-white/55">Лицензионный договор с ICECREAMMUSIC</p>
          </div>
          <div className="flex items-center gap-3">
            <VerificationStatusBadge status={effectiveVerification.status} />
            {canViewContract ? (
              <Button type="button" variant="outline" className="h-10 rounded-xl px-4 text-[13px] font-medium" onClick={() => setContractViewerOpen(true)}>
                Открыть
              </Button>
            ) : null}
          </div>
        </div>
      </CardContent>
      <ContractReadOnlyModal
        open={contractViewerOpen}
        onClose={() => setContractViewerOpen(false)}
        downloadHref={canViewContract ? "/api/verification/contract/download" : null}
        previewHref={canViewContract ? "/api/verification/contract/download?inline=1" : null}
      />
    </Card>
  );
}

function Field({
  label,
  suffix,
  htmlFor,
  error,
  children
}: {
  label: string;
  suffix?: React.ReactNode;
  htmlFor?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <Label htmlFor={htmlFor} className="block text-[13px] font-medium text-white/65">{label}</Label>
        {suffix}
      </div>
      {children}
      {error ? <p className="text-sm font-medium text-rose-300">{error}</p> : null}
    </div>
  );
}
