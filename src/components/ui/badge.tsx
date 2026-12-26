import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// One quiet status chip for the whole cabinet: the colour lives only in the dot,
// so a row of statuses reads as one family instead of a rainbow of fills.
const badgeVariants = cva(
  "icm-badge inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[12px] font-medium leading-none text-white/80",
  {
    variants: {
      variant: {
        default: "[--badge-dot:rgba(255,255,255,0.55)]",
        success: "[--badge-dot:#34d399]",
        warning: "[--badge-dot:#c9b892]",
        progress: "[--badge-dot:#5b8def]",
        attention: "[--badge-dot:#e8776b]",
        danger: "[--badge-dot:#fb7185]",
        muted: "text-white/60 [--badge-dot:rgba(255,255,255,0.3)]"
      }
    },
    defaultVariants: {
      variant: "default"
    }
  }
);

interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props}>
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-[var(--badge-dot)]" />
      {children}
    </div>
  );
}

export { Badge, badgeVariants };
