import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getCabinetReleasesByUser } from "@/lib/cabinet-release-queries";
import { resolveRenderableStoredFileUrl } from "@/lib/s3";

export const dynamic = "force-dynamic";

/** Covers of the artist's own releases, for tables that only know a release by its id, UPC or title. */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const releases = await getCabinetReleasesByUser(session.user.id);
    const items = releases.flatMap((release) => {
      const source = release.coverUrl || release.coverUrlCandidates?.find((candidate) => candidate.trim().length > 0) || release.cover;
      if (!source) return [];
      return [{ id: release.id, upc: release.upc ?? null, title: release.title ?? "", tracks: release.tracks.map((track) => track.title), src: resolveRenderableStoredFileUrl({ url: source, storageKey: null }) }];
    });
    return NextResponse.json({ items }, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (error) {
    console.error("[releases/covers] failed", error);
    return NextResponse.json({ items: [] });
  }
}
