/**
 * Partner facts. The owner is the partner account (organization) — `partner_accounts.id` — not a staff
 * member. Partners 2.0 tables may not exist yet: a missing table makes its metrics unavailable, not zero.
 *
 * Trust rules:
 * - a request counts once confirmed by e-mail and not reported as spam (or the report was dismissed);
 * - a project / order is completed only when the client approved the final master and the project was
 *   closed — the partner can never confirm on the client's behalf;
 * - the partner's own user is never their own client or referral.
 */
import { readStudioSettings } from "@/lib/partner-studio";

import { collectConnectFacts, type ConnectFacts } from "./metrics-connect";
import { collectCatalogStreams } from "./catalog-streams";
import { OWN_LABEL } from "./unlocks";
import { asDate, asRecord, num, optional, type LegacyDb } from "./db";
import { readOwnerEvents, uniqueReleased, type ArtistReleaseRow } from "./metrics-artist";
import { releasePublicationJoin } from "./publication";
import { countMetric, flagMetric, streakMetric, tenureMetric } from "./series";
import { promisedReplyMinutes, scheduleSchema, workingMinutesBetween, type PartnerSchedule } from "@/lib/partner-week";
import type { Facts, MetricValue } from "./types";

export interface PartnerRaw {
  connect?: ConnectFacts | null;
  catalogStreams?: MetricValue | null;
  account: { id: string; userId: string; status: string; createdAt: Date };
  showcase: { reviewedAt: Date | null; publishedSlug: string | null; published: unknown } | null | undefined;
  studioEnabled: boolean | null;
  requests: Array<{ id: string; clientKey: string; status: string; confirmedAt: Date | null; valid: boolean; service?: string | null; repliedAt?: Date | null }> | null;
  /** The partner's working week from the showcase; replies are timed by it. */
  schedule?: PartnerSchedule | null;
  projects: Array<{
    id: string;
    clientUserId: string | null;
    externalContact?: string;
    requestId: string | null;
    status: string;
    deadline: Date | null;
    releaseId: string | null;
    clientApprovedAt: Date | null;
  }> | null;
  masterApprovals: Array<{ projectId: string; fileId: string; at: Date }> | null;
  clientReleases: ArtistReleaseRow[] | null;
  clientStreams: { total: number; trackMax: number } | null;
  attracted: Array<{ userId: string; at: Date; firstReleaseAt: Date | null }> | null;
  showcaseVisitors: number | null;
  events: Map<string, Date[]>;
}

const REQUIRED_PROFILE = ["brandName", "summary", "logoUrl", "bio", "country", "city"] as const;
const LIST_PROFILE = ["specialties", "genres", "languages", "contacts"] as const;

function profileComplete(published: unknown): boolean {
  const profile = asRecord(asRecord(published)?.profile);
  if (!profile) return false;
  const textOk = REQUIRED_PROFILE.every((key) => typeof profile[key] === "string" && (profile[key] as string).trim().length > 0);
  const listsOk = LIST_PROFILE.every((key) => Array.isArray(profile[key]) && (profile[key] as unknown[]).length > 0);
  return textOk && listsOk;
}

function publishedList(published: unknown, key: "services" | "portfolio"): Array<Record<string, unknown>> {
  const list = asRecord(published)?.[key];
  return Array.isArray(list) ? (list.map(asRecord).filter(Boolean) as Array<Record<string, unknown>>) : [];
}

export function buildPartnerFacts(raw: PartnerRaw, now: Date): Facts {
  const facts: Facts = new Map();
  const set = (key: string, value: MetricValue | null | undefined) => {
    if (value) facts.set(key, value);
  };
  const plain = (value: number): MetricValue => ({ value, reachedAt: () => null });

  if (raw.account.status === "active") set(OWN_LABEL.metric, raw.catalogStreams);
  set("partner.active", flagMetric(raw.account.status === "active", raw.account.createdAt));
  set("partner.tenure_days", raw.account.status === "active" ? tenureMetric(raw.account.createdAt, now) : plain(0));

  if (raw.showcase !== undefined) {
    const showcase = raw.showcase;
    set("partner.reviewed", flagMetric(Boolean(showcase?.reviewedAt), showcase?.reviewedAt ?? null));
    const published = showcase?.publishedSlug ? showcase.published : null;
    set("partner.showcase_published", flagMetric(Boolean(published)));
    const services = publishedList(published, "services");
    set("partner.services", plain(services.length));
    set("partner.service_categories", plain(new Set(services.map((service) => String(service.category ?? "").trim().toLowerCase()).filter(Boolean)).size));
    set("partner.portfolio", plain(publishedList(published, "portfolio").length));
    set("partner.profile_complete", flagMetric(profileComplete(published)));
  }
  if (raw.studioEnabled !== null) set("partner.studio", flagMetric(raw.studioEnabled));
  if (raw.showcaseVisitors !== null) set("partner.showcase_visitors", plain(raw.showcaseVisitors));

  if (raw.requests) {
    const valid = raw.requests.filter((request) => request.valid && request.confirmedAt);
    set("partner.requests_confirmed", countMetric(valid.map((request) => request.confirmedAt!)));
    // Reply speed counts only with a working week: hours outside it are not the partner's time.
    if (raw.schedule) {
      const schedule = raw.schedule;
      const timed = valid.filter((request) => request.repliedAt && request.repliedAt >= request.confirmedAt!)
        .map((request) => ({ at: request.repliedAt!, minutes: workingMinutesBetween(schedule, request.confirmedAt!, request.repliedAt!) }));
      set("partner.fast_replies", countMetric(timed.filter((reply) => reply.minutes <= 24 * 60).map((reply) => reply.at)));
      const promised = promisedReplyMinutes(schedule.response);
      if (promised !== null) set("partner.sla_replies", countMetric(timed.filter((reply) => reply.minutes <= promised).map((reply) => reply.at)));
    }
  }

  if (raw.projects) {
    const own = raw.projects.filter((project) => (project.clientUserId || project.externalContact) && project.clientUserId !== raw.account.userId);
    set("partner.projects_joined", plain(own.length));
    const completed = own
      .filter((project) => project.status === "completed" && project.clientApprovedAt)
      .sort((a, b) => a.clientApprovedAt!.getTime() - b.clientApprovedAt!.getTime());
    set("partner.projects_completed", countMetric(completed.map((project) => project.clientApprovedAt!)));
    const flags = completed.map((project) => ({
      at: project.clientApprovedAt!,
      ok: project.deadline !== null && project.clientApprovedAt!.getTime() <= project.deadline.getTime() + 86_399_999
    }));
    set("partner.projects_on_time", countMetric(flags.filter((flag) => flag.ok).map((flag) => flag.at)));
    set("partner.on_time_streak", streakMetric(flags));

    if (raw.masterApprovals) {
      const ownIds = new Set(own.map((project) => project.id));
      const firstPerProject = new Map<string, Date>();
      for (const approval of raw.masterApprovals) {
        if (!ownIds.has(approval.projectId)) continue;
        const known = firstPerProject.get(approval.projectId);
        if (!known || known > approval.at) firstPerProject.set(approval.projectId, approval.at);
      }
      set("partner.masters_approved", countMetric([...firstPerProject.values()]));
    }

    // A direct messenger order has no email request. The client must have approved its exact master.
    if (raw.requests) {
      const validRequests = new Map(raw.requests.filter((request) => request.valid && request.confirmedAt).map((request) => [request.id, request]));
      const orders = completed.filter((project) => project.externalContact
        ? !project.requestId || validRequests.has(project.requestId)
        : project.requestId && validRequests.get(project.requestId)?.status === "completed");
      set("partner.orders_completed", countMetric(orders.map((project) => project.clientApprovedAt!)));
      const byClient = new Map<string, Date[]>();
      for (const order of orders) {
        const key = order.externalContact
          ? order.clientUserId ?? order.externalContact
          : validRequests.get(order.requestId!)!.clientKey;
        byClient.set(key, [...(byClient.get(key) ?? []), order.clientApprovedAt!]);
      }
      const repeatDates = [...byClient.values()].filter((dates) => dates.length >= 2).map((dates) => dates.sort((a, b) => a.getTime() - b.getTime())[1]);
      set("partner.repeat_clients", countMetric(repeatDates));
    }

    if (raw.clientReleases) {
      const linked = new Set(completed.map((project) => project.releaseId).filter(Boolean) as string[]);
      const released = uniqueReleased(raw.clientReleases.filter((release) => linked.has(release.id)), now);
      set("partner.client_releases", countMetric(released.map((release) => release.startDate)));
      const external = new Set(completed.filter((project) => project.externalContact).map((project) => project.releaseId));
      set("event.connect.release", countMetric(released.filter((release) => external.has(release.id)).map((release) => release.startDate)));
    }
  }
  if (raw.clientStreams) {
    set("partner.client_streams", plain(raw.clientStreams.total));
    set("partner.client_track_max", plain(raw.clientStreams.trackMax));
  }

  if (raw.attracted) {
    const people = raw.attracted.filter((person) => person.userId !== raw.account.userId);
    set("partner.attracted", countMetric(people.map((person) => person.at)));
    set("partner.attracted_released", countMetric(people.flatMap(({ at, firstReleaseAt }) => firstReleaseAt && firstReleaseAt >= at ? [firstReleaseAt] : [])));
  }

  if (raw.connect) {
    set("connect.verified_channels", countMetric(raw.connect.verifiedChannels));
    set("connect.confirmed_requests", countMetric(raw.connect.confirmedRequests));
    set("connect.active_channels", countMetric(raw.connect.activeChannels));
    set("connect.guest_orders", countMetric(raw.connect.guestOrders));
    set("connect.completed_orders", countMetric(raw.connect.completedOrders));
    set("connect.released_clients", countMetric(raw.connect.releasedClients));
  }
  return facts;
}

async function readSchedule(db: LegacyDb, partnerId: string): Promise<PartnerSchedule | null> {
  const [row] = (await optional(() => db.$queryRaw<Array<{ schedule: unknown }>>`
    SELECT draft -> 'schedule' AS schedule FROM icecream.partner_showcases WHERE partner_id = ${partnerId}::uuid`)) ?? [];
  const parsed = scheduleSchema.safeParse(row?.schedule);
  return parsed.success ? parsed.data : null;
}

export async function collectPartnerRaw(db: LegacyDb, partnerId: string): Promise<PartnerRaw | null> {
  const [account] = await db.$queryRaw<Array<{ id: string; user_id: string; status: string; created_at: Date }>>`
    SELECT id::text, user_id::text, status, created_at FROM icecream.partner_accounts WHERE id = ${partnerId}::uuid`;
  if (!account) return null;

  const [showcase] = (await optional(() => db.$queryRaw<Array<{ published_slug: string | null; published: unknown; reviewed_at: Date | null }>>`
    SELECT s.published_slug, s.published,
           (SELECT MIN(m.created_at) FROM icecream.partner_showcase_moderation m
             WHERE m.partner_id = s.partner_id AND m.action = 'approve' AND m.service_id IS NULL) AS reviewed_at
    FROM icecream.partner_showcases s WHERE s.partner_id = ${partnerId}::uuid`)) ?? [undefined];
  const showcaseTable = await optional(() => db.$queryRaw`SELECT 1 FROM icecream.partner_showcases LIMIT 0`);

  const studio = await readStudioSettings(db as Parameters<typeof readStudioSettings>[0], partnerId).catch(() => null);

  const requests = await optional(() => db.$queryRaw<Array<{ id: string; client_user_id: string | null; client_email: string; status: string; confirmed_at: Date | null; valid: boolean; service_title: string | null; replied_at: Date | null }>>`
    SELECT r.id::text, r.client_user_id::text, r.service_title, lower(btrim(r.client_email)) AS client_email, r.status, r.confirmed_at,
           (SELECT MIN(h.created_at) FROM icecream.partner_request_history h
             WHERE h.request_id = r.id AND h.actor_id = p.id AND h.status <> 'new' AND h.created_at >= r.confirmed_at) AS replied_at,
           (r.confirmed_at IS NOT NULL AND (r.spam_reported_at IS NULL OR r.spam_resolution = 'legitimate')
             AND r.client_user_id IS DISTINCT FROM p.id
             AND lower(btrim(r.client_email)) IS DISTINCT FROM lower(btrim(p.email))) AS valid
    FROM icecream.partner_requests r JOIN icecream."user" p ON p.id = ${account.user_id}::uuid
    WHERE r.partner_id = ${partnerId}::uuid`);

  const projects = await optional(() => db.$queryRaw<Array<{ id: string; client_user_id: string | null; request_id: string | null; status: string; deadline: Date | null; release_id: string | null; client_approved_at: Date | null }>>`
    SELECT p.id::text, p.client_user_id::text, p.request_id::text, p.status, p.deadline, p.release_id::text,
           (SELECT MIN(rv.created_at) FROM icecream.partner_project_reviews rv
             WHERE rv.project_id = p.id AND rv.actor_id = p.client_user_id AND rv.decision = 'approve'
               AND rv.file_id = p.approved_file_id) AS client_approved_at
    FROM icecream.partner_projects p WHERE p.partner_id = ${partnerId}::uuid`);
  const masterApprovals = await optional(() => db.$queryRaw<Array<{ project_id: string; file_id: string; created_at: Date }>>`
    SELECT rv.project_id::text, rv.file_id::text, rv.created_at FROM icecream.partner_project_reviews rv
    JOIN icecream.partner_projects p ON p.id = rv.project_id
    WHERE p.partner_id = ${partnerId}::uuid AND rv.actor_id = p.client_user_id AND rv.decision = 'approve'`);

  // Keep the existing collector usable before the additive Connect migration.
  const [connect] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('icecream.connect_release_claims') IS NOT NULL AS ready`;
  const external = connect.ready ? await db.$queryRaw<Array<{
    id: string; contact_id: string; client_user_id: string | null; request_id: string | null; status: string;
    deadline: Date | null; release_id: string | null; client_approved_at: Date; file_id: string;
  }>>`
    SELECT o.id, c.id AS contact_id, c.user_id AS client_user_id, o.request_id, o.status, o.deadline,
           CASE WHEN o.release_user_id=c.user_id THEN o.release_id END AS release_id,
           o.approved_at AS client_approved_at, o.approved_material_id AS file_id
    FROM icecream.connect_orders o
    JOIN icecream.connect_contacts c ON c.id=o.contact_id AND c.partner_id=o.partner_id
    JOIN icecream.connect_materials m ON m.id=o.approved_material_id AND m.order_id=o.id
    WHERE o.partner_id=${partnerId}::uuid AND c.user_id IS DISTINCT FROM ${account.user_id}::uuid
      AND o.status IN ('approved','completed') AND o.approved_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM icecream.partner_projects p WHERE p.request_id=o.request_id)` : [];
  const valid = new Set(requests?.filter((row) => row.valid).map((row) => row.id));
  const contacts = new Map<string, string>();
  for (const order of external) {
    if (order.request_id && !valid.has(order.request_id)) continue;
    projects?.push(order);
    contacts.set(order.id, `connect:${order.contact_id}`);
    masterApprovals?.push({ project_id: order.id, file_id: order.file_id, created_at: order.client_approved_at });
  }
  const releaseCandidates = (projects ?? []).filter((project) =>
    project.status === "completed" && project.client_approved_at && project.release_id &&
    project.client_user_id && project.client_user_id !== account.user_id);
  const clientReleases = releaseCandidates.length
    ? await db.$queryRaw<Array<ArtistReleaseRow>>`
        SELECT r.id::text, r.title, r.type::text AS type, r.upc, r.status::text AS status, r.confirmed, r."startDate", r.feat, r.performer,
               COALESCE(publication.verified, false) AS "publicationVerified",
               r.roles, r."moderationStartedAt", r."moderationReturnedAt", 0 AS "trackCount"
        FROM unnest(${releaseCandidates.map((p) => p.release_id)}::uuid[], ${releaseCandidates.map((p) => p.client_user_id)}::uuid[])
             AS p(release_id, client_user_id)
        JOIN icecream.release r ON r.id = p.release_id AND r."userId" = p.client_user_id
        ${releasePublicationJoin}`
    : [];
  const releaseIds = uniqueReleased(clientReleases, new Date()).map(({ id }) => id);
  const [streams] = releaseIds.length
    ? ((await optional(() => db.$queryRaw<Array<{ total: bigint | null; track_max: bigint | null }>>`
        WITH d AS (
          SELECT release_id, date_trunc('day', report_date) AS day, country, COALESCE(platform, '') AS platform, MAX(streams) AS streams
          FROM icecream.analytics_report_snapshots WHERE release_id = ANY(${releaseIds}::uuid[]) GROUP BY 1, 2, 3, 4),
        t AS (
          SELECT upper(isrc) AS isrc, date_trunc('day', report_date) AS day, platform, MAX(streams) AS streams
          FROM icecream.analytics_track_snapshots WHERE release_id = ANY(${releaseIds}::uuid[]) GROUP BY 1, 2, 3),
        per_track AS (SELECT isrc, SUM(streams) AS streams FROM t GROUP BY isrc)
        SELECT (SELECT SUM(streams) FROM d)::bigint AS total, (SELECT MAX(streams) FROM per_track)::bigint AS track_max`)) ?? [])
    : [{ total: 0n, track_max: 0n }];

  // Attracted: artists who joined by the partner's referral link or were attributed to the showcase.
  const referred = await optional(() => db.$queryRaw<Array<{ user_id: string; at: Date }>>`
    SELECT referred_id::text AS user_id, created_at AS at FROM icecream.referrals
    WHERE referrer_id = ${account.user_id}::uuid AND revoked_at IS NULL`);
  const attributed = await optional(() => db.$queryRaw<Array<{ user_id: string; at: Date }>>`
    SELECT user_id::text, created_at AS at FROM icecream.partner_showcase_attributions WHERE partner_id = ${partnerId}::uuid`);
  const firstSeen = new Map<string, Date>();
  for (const row of [...(referred ?? []), ...(attributed ?? [])]) {
    const at = new Date(row.at);
    if (row.user_id !== account.user_id && (!firstSeen.has(row.user_id) || firstSeen.get(row.user_id)! > at)) firstSeen.set(row.user_id, at);
  }
  const people = [...firstSeen.keys()];
  const [confirmed, referralReleases] = people.length
    ? await Promise.all([
        db.$queryRaw<Array<{ user_id: string }>>`SELECT id::text AS user_id FROM icecream."user"
          WHERE id = ANY(${people}::uuid[]) AND "emailVerified" IS NOT NULL`,
        db.$queryRaw<Array<ArtistReleaseRow & { user_id: string }>>`
          SELECT r.id::text, r."userId"::text AS user_id, r.title, r.type::text AS type, r.upc, r.status::text AS status,
                 r.confirmed, r."startDate", r.feat, r.performer, r.roles, r."moderationStartedAt", r."moderationReturnedAt",
                 true AS "publicationVerified", 0 AS "trackCount"
          FROM icecream.release r ${releasePublicationJoin}
          WHERE r."userId" = ANY(${people}::uuid[]) AND publication.verified`
      ])
    : [[], []];
  const releasesByUser = new Map<string, ArtistReleaseRow[]>();
  for (const row of referralReleases) {
    const releases = releasesByUser.get(row.user_id);
    if (releases) releases.push(row);
    else releasesByUser.set(row.user_id, [row]);
  }
  const attracted = referred === null && attributed === null
    ? null
    : confirmed.map(({ user_id }) => ({
        user_id,
        at: firstSeen.get(user_id)!,
        first_release_at: uniqueReleased(releasesByUser.get(user_id) ?? [], new Date())[0]?.startDate ?? null
      }));

  const [visitors] = (await optional(() => db.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(DISTINCT visitor_digest) AS count FROM icecream.partner_showcase_views WHERE partner_id = ${partnerId}::uuid`)) ?? [];

  return {
    connect: await collectConnectFacts(db, partnerId),
    catalogStreams: account.status === "active" ? await collectCatalogStreams(db, account.user_id) : null,
    account: { id: account.id, userId: account.user_id, status: account.status, createdAt: new Date(account.created_at) },
    showcase: showcaseTable === null ? undefined : showcase ? { reviewedAt: asDate(showcase.reviewed_at), publishedSlug: showcase.published_slug, published: showcase.published } : null,
    studioEnabled: studio ? Boolean(studio.enabled) : null,
    requests: requests?.map((row) => ({ id: row.id, clientKey: row.client_user_id ?? `email:${row.client_email}`, status: row.status, confirmedAt: asDate(row.confirmed_at), valid: row.valid, service: row.service_title, repliedAt: asDate(row.replied_at) })) ?? null,
    schedule: await readSchedule(db, partnerId),
    projects: projects?.map((row) => ({
      id: row.id,
      clientUserId: row.client_user_id,
      externalContact: contacts.get(row.id),
      requestId: row.request_id,
      status: row.status,
      deadline: asDate(row.deadline),
      releaseId: row.release_id,
      clientApprovedAt: asDate(row.client_approved_at)
    })) ?? null,
    masterApprovals: masterApprovals?.map((row) => ({ projectId: row.project_id, fileId: row.file_id, at: new Date(row.created_at) })) ?? null,
    clientReleases: projects ? clientReleases : null,
    clientStreams: projects && streams ? { total: num(streams.total), trackMax: num(streams.track_max) } : null,
    attracted: attracted?.map((row) => ({ userId: row.user_id, at: new Date(row.at), firstReleaseAt: asDate(row.first_release_at) })) ?? null,
    showcaseVisitors: visitors ? num(visitors.count) : null,
    events: await readOwnerEvents(db, "PARTNER", partnerId)
  };
}
