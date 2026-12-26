"use client";

import * as React from "react";
import { Bell, CreditCard, KeyRound, UserRound } from "lucide-react";

import { cn } from "@/lib/utils";

const TABS = [
  { id: "profile", label: "Профиль", icon: UserRound, anchors: ["profile", "imprint"] },
  { id: "security", label: "Вход и пароль", icon: KeyRound, anchors: ["security", "linked-accounts"] },
  { id: "notifications", label: "Уведомления", icon: Bell, anchors: ["notifications"] },
  { id: "subscription", label: "Подписка", icon: CreditCard, anchors: ["subscription"] }
] as const;
type TabId = (typeof TABS)[number]["id"];

/** One topic on the screen at a time. The old «#security»-style links keep opening the right place. */
export function ProfileTabs({ profile, security, accounts, subscription }: Record<"profile" | "security" | "accounts" | "subscription", React.ReactNode>) {
  const [tab, setTab] = React.useState<TabId>("profile");

  React.useEffect(() => {
    const follow = () => {
      const anchor = window.location.hash.slice(1);
      const found = TABS.find((item) => (item.anchors as readonly string[]).includes(anchor));
      if (!found) return;
      setTab(found.id);
      window.requestAnimationFrame(() => {
        if (anchor !== found.anchors[0]) document.getElementById(anchor)?.scrollIntoView({ block: "start" });
      });
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  const open = (id: TabId) => {
    setTab(id);
    window.history.replaceState(window.history.state, "", `#${id}`);
  };

  return (
    <div>
      <div role="tablist" aria-label="Разделы профиля" className="-mx-4 mb-5 flex gap-6 overflow-x-auto border-b border-white/[0.08] px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => open(id)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-2 border-b-2 text-[15px] font-medium transition-colors",
              tab === id ? "border-[#7b61ff] text-white" : "border-transparent text-white/60 hover:text-white"
            )}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>
      <div hidden={tab !== "profile"} className="icm-step-list space-y-4">{profile}</div>
      <div hidden={tab !== "security"} className="icm-step-list mb-4">{security}</div>
      {/* Sign-in methods and channels share one request, so both tabs show parts of one block. */}
      <div
        hidden={tab !== "security" && tab !== "notifications"}
        className={tab === "security" ? "[&_#notifications]:hidden" : "[&_#linked-accounts:has(~#notifications)]:hidden"}
      >
        {accounts}
      </div>
      <div hidden={tab !== "subscription"} className="icm-step-list space-y-4">{subscription}</div>
    </div>
  );
}
