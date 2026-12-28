import type { VariantProps } from "class-variance-authority";

import { type badgeVariants } from "@/components/ui/badge";

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

export type UiReleaseStatus =
  | "draft"
  | "pending_verification"
  | "moderation"
  | "changes_required"
  | "approved"
  | "distributed"
  | "dsp_confirmed"
  | "rejected"
  | "archived";

interface ReleaseStatusDescriptor {
  label: string;
  variant: BadgeVariant;
}

/** Instead of «Принят» and «Оплачен» on a release that came by a catalogue transfer. */
export const TRANSFERRED_LABEL = "Перенесён";

const releaseStatusDescriptorMap: Record<UiReleaseStatus, ReleaseStatusDescriptor> = {
  draft: { label: "Черновик", variant: "default" },
  pending_verification: { label: "Ожидает верификацию", variant: "warning" },
  moderation: { label: "На модерации", variant: "progress" },
  changes_required: { label: "Требуются изменения", variant: "attention" },
  approved: { label: "Принят", variant: "success" },
  distributed: { label: "На дистрибуции", variant: "success" },
  dsp_confirmed: { label: "Принят", variant: "success" },
  rejected: { label: "Отклонён", variant: "danger" },
  archived: { label: "Архив", variant: "muted" }
};

const statusAliases: Record<string, UiReleaseStatus> = {
  draft: "draft",
  pending_verification: "pending_verification",
  waiting_verification: "pending_verification",
  moderation: "moderation",
  on_moderation: "moderation",
  changes_required: "changes_required",
  requires_changes: "changes_required",
  need_changes: "changes_required",
  revision_required: "changes_required",
  approved: "approved",
  distributed: "distributed",
  dsp_confirmed: "dsp_confirmed",
  published: "dsp_confirmed",
  rejected: "rejected",
  archived: "archived"
};

function normalizeStatusKey(status: string): UiReleaseStatus | null {
  const normalized = status.trim().toLowerCase();
  return statusAliases[normalized] ?? null;
}

/**
 * `paid: false` on a release "on moderation" means it was sent but not paid yet: moderation has
 * not started and will only after the payment, so the artist sees "Ожидает оплаты" instead.
 */
export function getReleaseStatusDescriptor(status: string, paid?: boolean): ReleaseStatusDescriptor | null {
  const key = normalizeStatusKey(status);
  if (!key) return null;
  if (key === "moderation" && paid === false) return { label: "Ожидает оплаты", variant: "warning" };
  return releaseStatusDescriptorMap[key];
}

export function getPaymentStatusDescriptor(params: {
  paid: boolean;
  label?: string;
  kind?: "paid" | "subscription" | "unpaid" | "partner_code" | "free_first_release" | "referral_bonus";
}): {
  label: string;
  variant: BadgeVariant;
  className?: string;
} {
  if (params.label?.trim()) {
    if (params.kind === "subscription") {
      return {
        label: params.label.trim(),
        variant: "warning"
      };
    }

    if (params.kind === "paid") {
      return {
        label: params.label.trim(),
        variant: "success"
      };
    }

    if (params.kind === "partner_code") {
      return {
        label: params.label.trim(),
        variant: "success"
      };
    }

    if (params.kind === "free_first_release" || params.kind === "referral_bonus") {
      return {
        label: params.label.trim(),
        variant: "success"
      };
    }

    if (params.kind === "unpaid") {
      return {
        label: params.label.trim(),
        variant: "danger"
      };
    }
  }

  if (params.paid) {
    return {
      label: "Оплачен",
      variant: "success"
    };
  }

  return {
    label: "Не оплачен",
    variant: "danger"
  };
}

export function getPriorityBadgeDescriptor(priority: boolean): {
  label: string;
} | null {
  if (!priority) return null;
  return {
    label: "Приоритетный"
  };
}
