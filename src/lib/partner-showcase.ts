import { isDeepStrictEqual } from "node:util";

import { Prisma } from "@prisma/client";

import { publicChannels } from "@/lib/connect/links";
import { changePartnerAddress, normalizePartnerSlug, partnerAddressTaken, PartnerAccountError, type PartnerAccount } from "@/lib/partner-account";
import { parseShowcasePhotoPath } from "@/lib/partner-showcase-photo";
import {
  portfolioSchema, profileSchema, serviceSchema, showcaseSlug,
  type Portfolio, type Profile, type Service, type ShowcaseMutation
} from "@/lib/partner-showcase-schema";
import { readStudioSettings } from "@/lib/partner-studio";
import { prisma } from "@/lib/prisma";
import { absoluteSiteUrl } from "@/lib/site-metadata";
import { beatPreviewPath, beatSettingsKey } from "@/lib/beat-store-shared";
import { notifyAdminShowcaseSubmitted } from "@/lib/telegram-notifier";

type Db = Prisma.TransactionClient;
export type ServiceRow = Service & { id: string; archived: boolean; hidden: boolean };
export type PortfolioRow = Portfolio & {
  id: string;
  /** A beat whose files are stored with us: the buyer gets them by a personal link. */
  store?: { delivers: boolean; soldOut: boolean };
};
type Snapshot = { profile: Profile; services: ServiceRow[]; portfolio: PortfolioRow[] };
type ShowcaseView = Snapshot & {
  studioUrl: string | null;
  partnerSlug: string;
  channels?: Awaited<ReturnType<typeof publicChannels>>;
};
type ReviewAction = "approve" | "request_changes" | "reject" | "suspend" | "hide_service" | "restore_service";

export type AdminShowcaseRow = Snapshot & {
  partnerId: string;
  revision: number;
  reviewStatus: string;
  reason: string | null;
  publishedSlug: string | null;
  /** The partner's address now; the draft's profile.requestedAddress is what they ask for. */
  accountSlug: string;
  history: { action: string; actorId: string; serviceId: string | null; revision: number; reason: string | null; createdAt: string }[];
};

export class ShowcaseError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

const relationData = {
  services: { orderBy: { id: "asc" } },
  portfolio: { orderBy: { id: "asc" } }
} satisfies Prisma.partner_showcasesInclude;
type DraftRow = Prisma.partner_showcasesGetPayload<{ include: typeof relationData }>;

function readDraft(row: DraftRow): Snapshot {
  return {
    profile: profileSchema.parse(row.draft),
    services: row.services.map((service) => ({
      ...serviceSchema.parse(service.content), id: service.id, archived: service.archived, hidden: service.hidden
    })).sort((a, b) => a.position - b.position),
    portfolio: row.portfolio.map((item) => ({
      ...portfolioSchema.parse(item.content), id: item.id
    })).sort((a, b) => Number(b.featured) - Number(a.featured))
  };
}

function publicDraft(draft: Snapshot): Snapshot {
  return {
    // What address the partner asked for is between them and the moderator.
    profile: { ...draft.profile, requestedAddress: undefined },
    services: draft.services.filter((service) => service.visible && !service.archived && !service.hidden),
    portfolio: draft.portfolio.filter((item) => item.rightsConfirmed)
  };
}

export async function readShowcaseCabinet(partnerId: string) {
  const row = await prisma.partner_showcases.findUnique({ where: { partner_id: partnerId }, include: relationData });
  const draft = row ? readDraft(row) : null;
  const published = row?.published as unknown as Snapshot | null;
  const visible = new Set(draft?.services.filter((service) => service.visible && !service.archived && !service.hidden).map((service) => service.id));
  const publishedServices = Object.fromEntries(published?.services.filter(({ id }) => visible.has(id)).map(({ id, slug }) => [id, slug]) ?? []);
  return {
    draft: draft?.profile ?? null,
    services: draft?.services ?? [],
    portfolio: draft?.portfolio ?? [],
    reviewStatus: row?.review_status ?? "empty",
    reason: row?.review_reason ?? null,
    publishedSlug: row?.published_slug ?? null,
    publishedServices,
    canPublish: Boolean(row && row.review_status === "approved" && row.approved_revision === row.revision
      && (row.published_slug !== row.draft_slug || !isDeepStrictEqual(row.published, row.approved)))
  };
}

function icmSlug(url: string) {
  const candidate = new URL(url);
  const site = new URL(absoluteSiteUrl());
  const sameSite = candidate.origin === site.origin ||
    ["icecreammusic.net", "www.icecreammusic.net"].includes(candidate.hostname) && !candidate.port;
  if (!sameSite || candidate.search || candidate.hash) return null;
  return /^\/l\/([a-z0-9_-]+)\/?$/iu.exec(candidate.pathname)?.[1] ?? null;
}

async function visibleIcmItems(db: Db, portfolio: PortfolioRow[], ownerId: string) {
  const slugs = portfolio.flatMap(({ kind, url }) => {
    const slug = kind === "icm" ? icmSlug(url) : null;
    return slug ? [slug] : [];
  });
  const links = slugs.length ? await db.promo_links.findMany({
    where: {
      shortName: { in: slugs },
      release: { userId: ownerId, status: "approved", confirmed: true, startDate: { lte: new Date() } }
    }, select: { shortName: true }
  }) : [];
  const allowed = new Set(links.map((link) => link.shortName));
  return portfolio.filter(({ kind, url }) => kind !== "icm" || allowed.has(icmSlug(url) ?? ""));
}

async function studioUrl(db: Db, partnerId: string, partnerSlug: string) {
  const studio = await readStudioSettings(db, partnerId);
  return studio.enabled ? absoluteSiteUrl(`/studio/${partnerSlug}`) : null;
}

/**
 * Beats on sale with files uploaded to us: the tagged preview plays from our address, and a sold
 * exclusive is marked. Read straight from platform_settings (see beat-store.ts) to avoid an import cycle.
 */
async function withBeatStore(db: Db | typeof prisma, portfolio: PortfolioRow[]): Promise<PortfolioRow[]> {
  const ids = portfolio.filter((item) => item.forSale).map((item) => item.id);
  if (!ids.length) return portfolio;
  const rows = await db.platform_settings.findMany({
    where: { key: { in: ids.map((id) => `beat_files:${id}`) } }, select: { key: true, value_json: true }
  });
  const records = new Map(rows.map((row) => [row.key.slice("beat_files:".length), row.value_json as {
    files?: Record<string, unknown>; soldOut?: unknown;
  }]));
  return portfolio.map((item) => {
    const record = records.get(item.id);
    if (!record?.files) return item;
    return {
      ...item,
      url: record.files.preview ? beatPreviewPath(item.id) : item.url,
      store: {
        delivers: ["mp3", "wav", "trackout"].some((kind) => record.files?.[kind]),
        soldOut: Boolean(record.soldOut)
      }
    };
  });
}

/** Licences and the licensor from «Мои биты»; older ones from the profile until the partner saves them there. */
async function beatLicences(db: Db | typeof prisma, partnerId: string, profile: Profile): Promise<Profile> {
  const row = await db.platform_settings.findUnique({ where: { key: beatSettingsKey(partnerId) }, select: { value_json: true } });
  const settings = row?.value_json as { licenses?: Profile["licenses"]; licensor?: string } | undefined;
  return settings ? { ...profile, licenses: settings.licenses ?? [], licensor: settings.licensor ?? "" } : profile;
}

/** Beats from «Мои биты» as they are now, newest first: they show without a new review of the showcase. */
function liveBeats(rows: { id: string; content: Prisma.JsonValue }[]): PortfolioRow[] {
  return rows.flatMap(({ id, content }) => {
    const parsed = portfolioSchema.safeParse(content);
    return parsed.success && parsed.data.forSale && parsed.data.rightsConfirmed ? [{ ...parsed.data, id }] : [];
  }).sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? ""));
}

export async function readShowcasePreview(partner: PartnerAccount): Promise<ShowcaseView | null> {
  const row = await prisma.partner_showcases.findUnique({ where: { partner_id: partner.id }, include: relationData });
  if (!row) return null;
  const draft = publicDraft(readDraft(row));
  const works = draft.portfolio.filter((item) => !item.forSale);
  return {
    ...draft,
    profile: await beatLicences(prisma, partner.id, draft.profile),
    portfolio: await withBeatStore(prisma, [...liveBeats(row.portfolio), ...await visibleIcmItems(prisma, works, partner.userId)]),
    studioUrl: await studioUrl(prisma, partner.id, partner.slug),
    partnerSlug: partner.slug
  };
}

type PublicLookup = { partner_id: string; user_id: string; slug: string; published: Prisma.JsonValue };

/**
 * The published showcase, found by its own address name or, with `by: "partner"`, by the partner
 * account's slug: the name of the partner's subdomain, where the showcase opens.
 */
export async function readPublicShowcase(slug: string, by: "showcase" | "partner" = "showcase"): Promise<ShowcaseView | null> {
  if (by === "showcase" ? !showcaseSlug.safeParse(slug).success : !/^[a-z0-9-]{1,64}$/u.test(slug)) return null;
  const match = by === "showcase" ? Prisma.sql`s.published_slug = ${slug}` : Prisma.sql`p.slug = ${slug}`;
  const result = await prisma.$transaction(async (db) => {
    const [row] = await db.$queryRaw<PublicLookup[]>`
      SELECT s.partner_id, p.user_id, p.slug, s.published
      FROM icecream.partner_showcases s
      JOIN icecream.partner_accounts p ON p.id = s.partner_id AND p.status = 'active'
      WHERE ${match} AND s.published IS NOT NULL AND s.review_status <> 'suspended'
    `;
    if (!row) return null;
    const snapshot = row.published as unknown as Snapshot;
    const entries = await db.partner_showcase_services.findMany({
      where: { partner_id: row.partner_id, archived: false, hidden: false },
      select: { id: true, content: true }
    });
    const visibleIds = new Set(entries.filter(({ content }) => serviceSchema.parse(content).visible).map(({ id }) => id));
    const portfolio = await db.partner_showcase_portfolio.findMany({
      where: { partner_id: row.partner_id }, select: { id: true, content: true }
    });
    const portfolioUrls = new Map(portfolio.flatMap(({ id, content }) => {
      const current = portfolioSchema.parse(content);
      return current.rightsConfirmed ? [[id, current.url] as const] : [];
    }));
    const works = snapshot.portfolio.filter(({ id, url, forSale }) => !forSale && portfolioUrls.get(id) === url);
    return {
      profile: await beatLicences(db, row.partner_id, snapshot.profile),
      services: snapshot.services.filter(({ id }) => visibleIds.has(id)),
      portfolio: await withBeatStore(db, [...liveBeats(portfolio), ...await visibleIcmItems(db, works, row.user_id)]),
      studioUrl: await studioUrl(db, row.partner_id, row.slug),
      partnerSlug: row.slug,
      partnerId: row.partner_id
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  if (!result) return null;
  const { partnerId, ...showcase } = result;
  // Only site pages need channel links. An integration outage must not hide a published site.
  if (by === "showcase") return showcase;
  const channels = await publicChannels(partnerId).catch(() => []);
  return { ...showcase, channels };
}

async function lockAccount(db: Db, partnerId: string) {
  const [partner] = await db.$queryRaw<{ status: string; user_id: string; slug: string }[]>`
    SELECT status, user_id, slug FROM icecream.partner_accounts WHERE id = ${partnerId}::uuid FOR UPDATE
  `;
  if (!partner) throw new ShowcaseError(404, "Партнёр не найден.");
  return partner;
}

/** The address a partner asks for: a valid name nobody else has. Checked again on approval. */
async function checkRequestedAddress(db: Db, requested: string, partnerId: string) {
  let address: string;
  try {
    address = normalizePartnerSlug(requested);
  } catch (error) {
    if (error instanceof PartnerAccountError) throw new ShowcaseError(400, error.message);
    throw error;
  }
  if (await partnerAddressTaken(db, address, partnerId)) throw new ShowcaseError(409, `Адрес ${address}.icecreammusic.net уже занят. Выберите другой.`);
}

function recordReview(db: Db, partnerId: string, actorId: string, revision: number, action: string, reason?: string, serviceId?: string) {
  return db.partner_showcase_moderation.create({
    data: { partner_id: partnerId, actor_id: actorId, service_id: serviceId ?? null, revision, action, reason: reason || null }
  });
}

function requireAffected(count: number) {
  if (!count) throw new ShowcaseError(404, "Запись не найдена.");
}

// Merge repeated setup submissions by source URL under the same account lock as normal edits.
async function saveSetupWorks(db: Db, partner: PartnerAccount, existing: PortfolioRow[], works: Portfolio[]) {
  const prior = new Map(existing.map((item) => [item.url, item]));
  const entries = works.map((item) => ({ ...item, id: prior.get(item.url)?.id ?? "" }));
  const updatedIds = new Set(entries.map(({ id }) => id));
  const combined = [...existing.filter(({ id }) => !updatedIds.has(id)), ...entries];
  if (combined.length > 60) throw new ShowcaseError(409, "Достигнут лимит работ.");
  if (combined.filter((item) => item.featured).length > 10) {
    throw new ShowcaseError(409, "Можно выбрать до 10 избранных работ. Проверьте раздел портфолио.");
  }
  if ((await visibleIcmItems(db, entries, partner.userId)).length !== entries.length) {
    throw new ShowcaseError(400, "Укажите публичную ссылку /l/ на свой выпущенный релиз ICECREAMMUSIC.");
  }
  for (const { id, ...content } of entries) {
    if (id) await db.partner_showcase_portfolio.updateMany({ where: { partner_id: partner.id, id }, data: { content } });
    else await db.partner_showcase_portfolio.create({ data: { partner_id: partner.id, content } });
  }
}

export async function updateShowcase(partner: PartnerAccount, input: ShowcaseMutation, setupWorks: Portfolio[] = []) {
  const imageUrls = input.action === "saveProfile" ? [
    input.profile.coverUrl, input.profile.logoUrl, input.profile.backgroundUrl, ...input.profile.photos,
    ...(input.profile.studioDetails?.photos ?? []), ...(input.profile.team ?? []).map((member) => member.photoUrl), ...setupWorks.flatMap((item) => [item.coverUrl, item.url])
  ]
    : input.action === "saveService" ? [input.service.imageUrl]
    : input.action === "savePortfolio" ? [input.item.coverUrl, input.item.url]
    : [];
  if (imageUrls.some((url) => {
    const photo = parseShowcasePhotoPath(url);
    return photo && photo.partnerId !== partner.id;
  })) throw new ShowcaseError(400, "Выберите фотографию из своего кабинета.");
  let submitted = false;
  let requestedAddress: string | null = null;
  try {
    await prisma.$transaction(async (db) => {
      const partnerId = partner.id;
      const account = await lockAccount(db, partnerId);
      if (account.status !== "active") throw new ShowcaseError(403, "Партнёрский кабинет недоступен.");
      const where = { partner_id: partnerId };
      const row = await db.partner_showcases.findUnique({ where, include: relationData });
      if (input.action === "saveProfile") {
        // Rules of the beat store are accepted in «Мои биты»; the profile keeps whatever it had.
        const accepted = row ? profileSchema.parse(row.draft).beatRulesAcceptedAt : undefined;
        const profile = { ...input.profile, beatRulesAcceptedAt: accepted };
        const occupied = await db.partner_showcases.findFirst({
          where: { published_slug: profile.slug, partner_id: { not: partnerId } }, select: { partner_id: true }
        });
        if (occupied) throw new ShowcaseError(409, "Этот адрес уже занят.");
        if (profile.requestedAddress && profile.requestedAddress !== account.slug) {
          await checkRequestedAddress(db, profile.requestedAddress, partnerId);
        }
        if (!row) {
          await db.partner_showcases.create({ data: { ...where, draft_slug: profile.slug, draft: profile } });
          if (setupWorks.length) await saveSetupWorks(db, partner, [], setupWorks);
          return;
        }
        if (setupWorks.length) await saveSetupWorks(db, partner, readDraft(row).portfolio, setupWorks);
        await db.partner_showcases.update({ where, data: { draft_slug: profile.slug, draft: profile } });
      }
      if (!row) throw new ShowcaseError(409, "Сначала сохраните профиль витрины.");

      switch (input.action) {
        case "saveService": {
          if (input.service.studio && !(await readStudioSettings(db, partnerId)).enabled) {
            throw new ShowcaseError(400, "Сначала настройте и включите свою студию.");
          }
          const data = { slug: input.service.slug, content: input.service };
          if (input.id) {
            const updated = await db.partner_showcase_services.updateMany({
              where: { ...where, id: input.id, archived: false }, data
            });
            requireAffected(updated.count);
          } else {
            if (row.services.filter((service) => !service.archived).length >= 250 || row.services.length >= 1000) {
              throw new ShowcaseError(409, "Достигнут лимит услуг.");
            }
            await db.partner_showcase_services.create({ data: { ...where, ...data } });
          }
          break;
        }
        case "archiveService": {
          const updated = await db.partner_showcase_services.updateMany({
            where: { ...where, id: input.id, archived: false }, data: { archived: true }
          });
          requireAffected(updated.count);
          break;
        }
        case "savePortfolio": {
          const item = input.item;
          // Beats on sale live in «Мои биты» (beat-store.ts), outside the moderated showcase.
          if (item.forSale) throw new ShowcaseError(400, "Биты на продажу добавляются в разделе «Мои биты».");
          if (item.featured && row.portfolio.filter((p) => p.id !== input.id && portfolioSchema.parse(p.content).featured).length >= 10) {
            throw new ShowcaseError(409, "Можно выбрать до 10 избранных работ.");
          }
          if (item.kind === "icm" && !(await visibleIcmItems(db, [{ ...item, id: "" }], partner.userId)).length) {
            throw new ShowcaseError(400, "Укажите публичную ссылку /l/ на свой выпущенный релиз ICECREAMMUSIC.");
          }
          if (input.id) {
            const updated = await db.partner_showcase_portfolio.updateMany({
              where: { ...where, id: input.id }, data: { content: item }
            });
            requireAffected(updated.count);
          } else {
            if (row.portfolio.length >= 60) throw new ShowcaseError(409, "Достигнут лимит работ.");
            await db.partner_showcase_portfolio.create({ data: { ...where, content: item } });
          }
          break;
        }
        case "deletePortfolio": {
          const deleted = await db.partner_showcase_portfolio.deleteMany({ where: { ...where, id: input.id } });
          requireAffected(deleted.count);
          break;
        }
        case "submit":
          if (row.review_status === "pending") return;
          if (row.review_status === "approved") throw new ShowcaseError(409, "Эта версия уже проверена.");
          await db.partner_showcases.update({ where, data: { review_status: "pending", review_reason: null } });
          await recordReview(db, partnerId, partner.userId, row.revision, "submit");
          submitted = true;
          requestedAddress = readDraft(row).profile.requestedAddress || null;
          return;
        case "publish":
          if (row.review_status !== "approved" || row.approved_revision !== row.revision || !row.approved) {
            throw new ShowcaseError(409, "Сначала получите одобрение этой версии витрины.");
          }
          if (row.published_slug === row.draft_slug && isDeepStrictEqual(row.published, row.approved)) return;
          await db.partner_showcases.update({
            where, data: { published: row.approved, published_slug: row.draft_slug }
          });
          await recordReview(db, partnerId, partner.userId, row.revision, "publish");
          return;
        case "unpublish":
          if (!row.published_slug) return;
          await db.partner_showcases.update({ where, data: { published: Prisma.DbNull, published_slug: null } });
          await recordReview(db, partnerId, partner.userId, row.revision, "unpublish");
          return;
        case "saveProfile":
          break;
      }
      await db.partner_showcases.update({
        where,
        data: {
          revision: { increment: 1 },
          review_status: row.review_status === "suspended" ? "suspended" : "empty",
          review_reason: row.review_status === "suspended" ? row.review_reason : null
        }
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ShowcaseError(409, "Этот адрес уже занят.");
    }
    throw error;
  }
  if (submitted) {
    void notifyAdminShowcaseSubmitted({ brandName: partner.brandName, partnerSlug: partner.slug, requestedAddress }).catch((error) => {
      console.error("[partner-showcase] admin notification failed", error);
    });
  }
  return readShowcaseCabinet(partner.id);
}

export async function listShowcaseReviews(cursor?: string) {
  const limit = 20;
  const rows = await prisma.partner_showcases.findMany({
    where: { ...(cursor ? { partner_id: { gt: cursor } } : {}), moderation: { some: {} } },
    orderBy: { partner_id: "asc" }, take: limit + 1,
    include: { ...relationData, moderation: { take: 25, orderBy: { created_at: "desc" } } }
  });
  const ids = rows.map((row) => row.partner_id);
  const accounts = new Map((ids.length ? await prisma.$queryRaw<{ id: string; slug: string }[]>`
    SELECT id::text, slug FROM icecream.partner_accounts WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})` : [])
    .map(({ id, slug }) => [id, slug] as const));
  return {
    rows: rows.slice(0, limit).map((row): AdminShowcaseRow => ({
      ...readDraft(row), partnerId: row.partner_id, revision: row.revision, reviewStatus: row.review_status,
      reason: row.review_reason, publishedSlug: row.published_slug, accountSlug: accounts.get(row.partner_id) ?? "",
      history: row.moderation.map(({ action, actor_id, service_id, revision, reason, created_at }) => ({
        action, actorId: actor_id, serviceId: service_id, revision, reason, createdAt: created_at.toISOString()
      }))
    })),
    nextCursor: rows.length > limit ? rows[limit - 1].partner_id : null
  };
}

export async function moderateShowcase({ partnerId, adminId, revision, reason, action, serviceId }: {
  partnerId: string; adminId: string; revision: number; reason: string; action: ReviewAction; serviceId?: string;
}) {
  return prisma.$transaction(async (db) => {
    const account = await lockAccount(db, partnerId);
    let movedTo: string | null = null;
    const where = { partner_id: partnerId };
    const row = await db.partner_showcases.findUnique({ where, include: relationData });
    if (!row) throw new ShowcaseError(404, "Витрина не найдена.");
    if (row.revision !== revision) throw new ShowcaseError(409, "Черновик изменился. Обновите список.");
    if (action !== "approve" && !reason.trim()) throw new ShowcaseError(400, "Укажите причину.");

    if (action === "hide_service" || action === "restore_service") {
      if (!serviceId) throw new ShowcaseError(400, "Укажите услугу.");
      const updated = await db.partner_showcase_services.updateMany({
        where: { ...where, id: serviceId }, data: { hidden: action === "hide_service" }
      });
      requireAffected(updated.count);
    } else if (action === "suspend") {
      if (row.review_status === "suspended") return;
      await db.partner_showcases.update({
        where, data: {
          review_status: "suspended", review_reason: reason, published: Prisma.DbNull, published_slug: null,
          approved: Prisma.DbNull, approved_revision: null
        }
      });
    } else {
      if (row.review_status !== "pending" || account.status !== "active") {
        throw new ShowcaseError(409, "На проверку нужна актуальная версия активного партнёра.");
      }
      const approved = action === "approve";
      const status = approved ? "approved" : action === "reject" ? "rejected" : "changes_requested";
      // Approving the showcase approves the address the partner asked for with it.
      const requested = readDraft(row).profile.requestedAddress;
      if (approved && requested && requested !== account.slug) {
        try {
          movedTo = (await changePartnerAddress(db, partnerId, requested))?.to ?? null;
        } catch (error) {
          if (error instanceof PartnerAccountError) throw new ShowcaseError(409, error.message + " Попросите партнёра выбрать другой адрес.");
          throw error;
        }
      }
      if (approved && requested) {
        // Done with: the request should not come back if the address is changed again later.
        const { requestedAddress: _done, ...profile } = readDraft(row).profile;
        void _done;
        await db.partner_showcases.update({ where, data: { draft: profile } });
      }
      await db.partner_showcases.update({
        where, data: {
          review_status: status, review_reason: reason || null,
          approved: approved ? publicDraft(readDraft(row)) : Prisma.DbNull,
          approved_revision: approved ? revision : null
        }
      });
    }
    const review = await recordReview(db, partnerId, adminId, revision, action, reason, serviceId);
    return { eventId: review.id, userId: account.user_id, movedTo };
  });
}

export async function resolvePublishedTarget(db: Prisma.TransactionClient, slug: string, serviceSlug?: string) {
  const [partner] = await db.$queryRaw<{
    partner_id: string;
    user_id: string;
    published: { services: ServiceRow[] };
  }[]>`
    SELECT s.partner_id, p.user_id, s.published
    FROM icecream.partner_showcases s
    JOIN icecream.partner_accounts p ON p.id = s.partner_id AND p.status = 'active'
    WHERE s.published_slug = ${slug} AND s.published IS NOT NULL AND s.review_status <> 'suspended'
  `;
  if (!partner) throw new ShowcaseError(404, "Витрина недоступна.");
  const service = serviceSlug ? partner.published.services.find((item) => item.slug === serviceSlug) : null;
  if (serviceSlug) {
    const current = service && await db.partner_showcase_services.findFirst({
      where: { id: service.id, partner_id: partner.partner_id, hidden: false, archived: false },
      select: { content: true }
    });
    if (!current || !serviceSchema.parse(current.content).visible) throw new ShowcaseError(404, "Услуга недоступна.");
  }
  return { partnerId: partner.partner_id, ownerId: partner.user_id, service };
}
