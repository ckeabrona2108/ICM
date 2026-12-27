"use client";

import Link from "next/link";
import * as React from "react";

const ModeratorContext = React.createContext(false);

export function StaffRoleProvider({ moderator, children }: { moderator: boolean; children: React.ReactNode }) {
  return <ModeratorContext.Provider value={moderator}>{children}</ModeratorContext.Provider>;
}

/** The artist's name: a link to the user card for admins, plain text for moderators, who have no such section. */
export function AdminUserLink({ userId, className, children }: { userId: string; className?: string; children: React.ReactNode }) {
  const moderator = React.useContext(ModeratorContext);
  if (moderator) return <span className={className}>{children}</span>;
  return (
    <Link href={`/admin/users/${userId}`} className={className}>
      {children}
    </Link>
  );
}
