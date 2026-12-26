"use client";

import * as React from "react";

import { CoverThumb } from "@/components/ui/cover-thumb";

type CoverItem = { id: string; upc: string | null; title: string; tracks: string[]; src: string | null };
export type ReleaseRef = { id?: string | null; upc?: string | null; title?: string | null; track?: string | null };

const norm = (value: string) => value.trim().toLocaleLowerCase("ru-RU");

/** The surest match first: id, then UPC, then the names (reports sometimes carry nothing else). */
export function findReleaseCover(items: CoverItem[], ref: ReleaseRef): string | null {
  const title = ref.title ? norm(ref.title) : "";
  const track = ref.track ? norm(ref.track) : "";
  const found =
    (ref.id ? items.find((item) => item.id === ref.id) : undefined) ??
    (ref.upc ? items.find((item) => item.upc === ref.upc) : undefined) ??
    (title ? items.find((item) => norm(item.title) === title) : undefined) ??
    (track ? items.find((item) => item.tracks.some((name) => norm(name) === track)) : undefined);
  return found?.src ?? null;
}

/** One request per screen: every table on it shares the answer through the context. */
const CoversContext = React.createContext<CoverItem[]>([]);

export function ReleaseCoversProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<CoverItem[]>([]);
  React.useEffect(() => {
    const abort = new AbortController();
    fetch("/api/releases/covers", { signal: abort.signal, cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { items: [] }))
      .then((payload: { items?: CoverItem[] }) => setItems(payload.items ?? []))
      .catch(() => {});
    return () => abort.abort();
  }, []);
  return <CoversContext.Provider value={items}>{children}</CoversContext.Provider>;
}

/** `fallback`: a cover from elsewhere, for a release that is not in the cabinet yet. */
export function ReleaseCover({ className, fallback, ...ref }: ReleaseRef & { className?: string; fallback?: string | null }) {
  const items = React.useContext(CoversContext);
  return <CoverThumb src={findReleaseCover(items, ref) ?? fallback} className={className} />;
}
