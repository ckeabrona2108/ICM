import type * as React from "react";

import { requireStaffPage } from "@/lib/admin-page-guard";

export default async function AdminPlaylistsLayout({ children }: { children: React.ReactNode }) {
  await requireStaffPage();
  return children;
}
