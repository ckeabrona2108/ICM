import type { PaymentGroup } from "@/lib/moderation-report";
import { cn } from "@/lib/utils";

export const PAYMENT_TONES: Record<PaymentGroup, { dot: string; badge: string }> = {
  subscription: { dot: "bg-violet-400", badge: "border-violet-400/30 bg-violet-500/10 text-violet-200" },
  paid: { dot: "bg-emerald-400", badge: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200" },
  partner: { dot: "bg-amber-400", badge: "border-amber-400/30 bg-amber-500/10 text-amber-200" },
  free: { dot: "bg-sky-400", badge: "border-sky-400/30 bg-sky-500/10 text-sky-200" },
  unknown: { dot: "bg-white/40", badge: "border-white/15 bg-white/[0.05] text-white/65" }
};

/** `group` null: an edit of an accepted release. */
export function PaymentBadge({ group, label }: { group: PaymentGroup | null; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit max-w-full shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[12px] font-semibold leading-5",
        PAYMENT_TONES[group ?? "unknown"].badge
      )}
    >
      <span className="truncate">{label}</span>
    </span>
  );
}
