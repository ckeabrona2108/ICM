import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { listUserTransfers } from "@/lib/catalog-transfer";
import { isTransferPending } from "@/lib/catalog-transfer-shared";
import { findPlatformAlbumByUpc } from "@/lib/platform-catalog-providers";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const PLATFORMS = ["deezer", "apple_music"] as const;
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const MISSING_TTL_MS = 60 * 60 * 1000;
const LOOKUP_LIMIT = 24;
const PARALLEL = 4;
const cache = new Map<string, { url: string | null; until: number }>();

const isKnown = (upc: string) => (cache.get(upc)?.until ?? 0) > Date.now();

async function findCover(upc: string): Promise<string | null> {
  const known = cache.get(upc);
  if (known && known.until > Date.now()) return known.url;
  let url: string | null = null;
  for (const platform of PLATFORMS) {
    const album = await findPlatformAlbumByUpc(platform, upc).catch(() => null);
    if (album?.coverUrl?.startsWith("https://")) {
      url = album.coverUrl;
      break;
    }
  }
  if (cache.size > 2000) cache.clear();
  cache.set(upc, { url, until: Date.now() + (url ? FOUND_TTL_MS : MISSING_TTL_MS) });
  return url;
}

/**
 * Covers of releases still on their way to us: they are on the platforms already, so the exact UPC
 * finds the picture. Only codes from the artist's own requests are looked up.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const requests = await listUserTransfers(prisma, session.user.id);
  const upcs = Array.from(
    new Set(requests.flatMap((request) => request.releases.filter(isTransferPending).map((release) => release.upc.trim())))
  )
    .filter((upc) => /^\d{12,14}$/u.test(upc))
    // Known covers cost nothing: a big catalog fills in over a few visits instead of stopping at the limit.
    .filter((upc, _index, list) => isKnown(upc) || list.filter((item) => !isKnown(item)).indexOf(upc) < LOOKUP_LIMIT);

  const covers: Record<string, string> = {};
  const queue = [...upcs];
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let upc = queue.shift(); upc; upc = queue.shift()) {
        const url = await findCover(upc);
        if (url) covers[upc] = url;
      }
    })
  );
  return NextResponse.json({ covers });
}
