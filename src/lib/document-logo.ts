import { readFile } from "node:fs/promises";
import path from "node:path";

/** Width to height of public/brand/document-logo.png. */
export const DOCUMENT_LOGO_RATIO = 190 / 240;

let logo: Promise<Buffer | null> | null = null;

/** Our logo for the act and the details; null (the document goes out without it) if the file is missing. */
export function documentLogo(): Promise<Buffer | null> {
  logo ??= readFile(path.join(process.cwd(), "public", "brand", "document-logo.png")).catch((error) => {
    console.error("[document-logo] unavailable", error);
    logo = null;
    return null;
  });
  return logo;
}
