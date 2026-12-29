import type { CatalogBindingResult } from "@/lib/zvonko-catalog-binding";

export const BIND_PART = 20;

/** Binds releases of a catalogue file in parts: covers are looked up one by one, and a big catalogue would outlast one request. */
export async function bindInParts(params: {
  file: File;
  userId: string;
  upcs: string[];
  onStart?: (from: number) => void;
  /** After each part: everything bound so far, requests with every release in, releases gone through. */
  onPart: (total: CatalogBindingResult, complete: number, done: number) => void;
}): Promise<void> {
  const total: CatalogBindingResult = { created: [], skipped: [], isrcSkipped: [] };
  let complete = 0;
  for (let from = 0; from < params.upcs.length; from += BIND_PART) {
    params.onStart?.(from);
    const body = new FormData();
    body.append("file", params.file);
    body.append("userId", params.userId);
    body.append("upcs", JSON.stringify(params.upcs.slice(from, from + BIND_PART)));
    const response = await fetch("/api/admin/zvonko-catalog/bind", { method: "POST", body });
    const payload = (await response.json().catch(() => null)) as ({ error?: string; transfersComplete?: number } & Partial<CatalogBindingResult>) | null;
    if (!response.ok || !payload?.created) throw new Error(`${payload?.error ?? "Не удалось привязать релизы."}${from > 0 ? ` Первые ${from} обработаны, остальные выбраны: нажмите ещё раз.` : ""}`);
    total.created.push(...payload.created);
    total.skipped.push(...(payload.skipped ?? []));
    total.isrcSkipped.push(...(payload.isrcSkipped ?? []));
    complete += Number(payload.transfersComplete ?? 0);
    params.onPart({ created: [...total.created], skipped: [...total.skipped], isrcSkipped: [...total.isrcSkipped] }, complete, from + BIND_PART);
  }
}
