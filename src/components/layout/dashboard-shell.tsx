import * as React from "react";
import Link from "next/link";
import { Inbox, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export function DashboardShell({
  className,
  children
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={cn("perf-content-auto space-y-6 pb-10", className)}>{children}</div>;
}

export function PageSection({
  className,
  children
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "ux-surface perf-content-auto perf-paint-contain rounded-[24px] p-5 sm:p-6",
        className
      )}
    >
      {children}
    </section>
  );
}

export function FilterPanel({
  className,
  children
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <PageSection className={cn("mb-5", className)}>{children}</PageSection>;
}

/**
 * The one empty state of the cabinet: icon in a soft circle, a short title, one line, at most one action.
 * Every section that has nothing to show yet uses it, so "empty" looks the same everywhere.
 */
export function DashboardEmptyState({
  title,
  description,
  className,
  icon: Icon = Inbox,
  action,
  compact = false
}: {
  title: string;
  description?: string;
  className?: string;
  icon?: LucideIcon;
  action?: { label: string; href?: string; onClick?: () => void };
  /** Inside a list or side panel: less padding, no card of its own. */
  compact?: boolean;
}) {
  const actionClass =
    "mt-2 inline-flex h-10 items-center justify-center rounded-full bg-[#7b61ff] px-5 text-[14px] font-semibold text-white transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#8b72ff] active:scale-[0.97]";
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 text-center",
        compact ? "px-4 py-10" : "rounded-[24px] border border-white/10 bg-white/[0.02] px-6 py-14",
        className
      )}
    >
      <span className="mb-1 grid size-11 place-items-center rounded-full bg-white/[0.06] text-white/55">
        <Icon className="h-5 w-5" />
      </span>
      <h3 className="text-[16px] font-semibold text-white">{title}</h3>
      {description ? <p className="max-w-sm text-[14px] font-normal leading-6 text-white/55">{description}</p> : null}
      {action ? (
        action.href ? (
          <Link href={action.href} className={actionClass}>{action.label}</Link>
        ) : (
          <button type="button" onClick={action.onClick} className={actionClass}>{action.label}</button>
        )
      ) : null}
    </div>
  );
}
