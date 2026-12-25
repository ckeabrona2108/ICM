import { z } from "zod";

/** A store template keeps only where a release goes: its stores and its countries. */
export const STORE_TEMPLATES_LIMIT = 20;
export const STORE_TEMPLATE_NAME_MAX = 60;

const codes = z.array(z.string().trim().min(1).max(80)).max(300);

export const storeTemplateDataSchema = z
  .object({
    platformMode: z.enum(["all", "selected"]),
    platforms: codes,
    territoryMode: z.enum(["all", "selected", "exclude", "cis"]),
    territoryCountries: codes
  })
  .refine(isCompleteStoreChoice);

export type StoreTemplateData = {
  platformMode: "all" | "selected";
  platforms: string[];
  territoryMode: "all" | "selected" | "exclude" | "cis";
  territoryCountries: string[];
};

export interface StoreTemplate {
  id: string;
  name: string;
  data: StoreTemplateData;
}

/** «Only some» with nothing chosen is not a choice yet. */
export function isCompleteStoreChoice(data: StoreTemplateData): boolean {
  const needsCountries = data.territoryMode === "selected" || data.territoryMode === "exclude";
  return (data.platformMode === "all" || data.platforms.length > 0) && (!needsCountries || data.territoryCountries.length > 0);
}
