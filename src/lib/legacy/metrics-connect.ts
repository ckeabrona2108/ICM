import { optional, type LegacyDb } from "./db";
import { isOriginalLegacyRelease, releasePublicationJoin } from "./publication";

export interface ConnectFacts {
  verifiedChannels: Date[];
  confirmedRequests: Date[];
  activeChannels: Date[];
  guestOrders: Date[];
  completedOrders: Date[];
  releasedClients: Date[];
}

export function releasedClientDates(rows: Array<{ client_key: string; id: string; roles: unknown; at: Date }>): Date[] {
  const clients = new Set<string>();
  const releases = new Set<string>();
  const dates: Date[] = [];
  for (const row of [...rows].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!isOriginalLegacyRelease(row) || releases.has(row.id)) continue;
    releases.add(row.id);
    if (clients.has(row.client_key)) continue;
    clients.add(row.client_key);
    dates.push(row.at);
  }
  return dates;
}

export async function collectConnectFacts(db: LegacyDb, partnerId: string): Promise<ConnectFacts | null> {
  const [channels, orders, releases] = await Promise.all([
    optional(() => db.$queryRaw<Array<{ verified_at: Date | null; active_at: Date | null; active_one_at: Date | null }>>`
      SELECT
        COALESCE(MIN(a.occurred_at), MIN(h.updated_at) FILTER (WHERE h.status='connected')) AS verified_at,
        COALESCE(
          (SELECT MIN(created_at) FROM icecream.connect_events WHERE partner_id=${partnerId}::uuid AND kind='verified_channel_pair'),
          CASE WHEN COUNT(DISTINCT h.channel) FILTER (WHERE h.status='connected')=2
            THEN MAX(h.updated_at) FILTER (WHERE h.status='connected') END
        ) AS active_at, MIN(h.updated_at) FILTER (WHERE h.status='connected') AS active_one_at
      FROM icecream.connect_channels h
      LEFT JOIN icecream.connect_channel_audit a ON a.channel_id=h.id AND a.action='verified'
      WHERE h.partner_id=${partnerId}::uuid`),
    optional(() => db.$queryRaw<Array<{ request_at: Date | null; completed_at: Date | null; guest: boolean }>>`
      SELECT request.at AS request_at, completion.at AS completed_at,
        (request_owner.id IS NULL AND (identity.linked_at IS NULL OR identity.linked_at > completion.at)
          AND (c.user_id IS NULL OR contact_link.at > completion.at)) AS guest
      FROM icecream.connect_orders o
      JOIN icecream.partner_accounts p ON p.id=o.partner_id
      JOIN icecream."user" owner ON owner.id=p.user_id
      JOIN icecream.connect_contacts c ON c.id=o.contact_id AND c.partner_id=o.partner_id
      JOIN icecream.connect_channels h ON h.id=c.channel_id AND h.partner_id=o.partner_id
      LEFT JOIN icecream.partner_requests r ON r.id=o.request_id AND r.partner_id=o.partner_id
      LEFT JOIN LATERAL (
        SELECT id FROM icecream."user" WHERE id=r.client_user_id OR lower(email)=lower(r.client_email) LIMIT 1
      ) request_owner ON TRUE
      LEFT JOIN LATERAL (
        SELECT user_id, linked_at FROM (
          SELECT user_id, created_at AS linked_at FROM icecream.oauth_accounts
          WHERE h.channel='telegram' AND provider='telegram' AND provider_account_id=c.sender
          UNION ALL
          SELECT user_id, linked_at FROM icecream.vk_links WHERE h.channel='vk' AND vk_user_id=c.sender
        ) linked ORDER BY linked_at LIMIT 1
      ) identity ON TRUE
      LEFT JOIN LATERAL (
        SELECT MIN(e.created_at) AS at FROM icecream.connect_orders linked
        JOIN icecream.connect_events e ON e.partner_id=linked.partner_id AND e.entity_id=linked.id AND e.kind='release_linked'
        WHERE linked.contact_id=c.id AND linked.partner_id=o.partner_id
      ) contact_link ON TRUE
      LEFT JOIN LATERAL (
        SELECT GREATEST(MIN(created_at), r.confirmed_at) AS at FROM icecream.connect_events
        WHERE partner_id=o.partner_id AND entity_id=o.id AND kind='external_request' HAVING COUNT(*)>0
      ) request ON r.confirmed_at IS NOT NULL
      LEFT JOIN LATERAL (
        SELECT COALESCE(MIN(e.created_at), o.updated_at) AS at
        FROM icecream.connect_materials m
        LEFT JOIN icecream.connect_events e ON e.partner_id=o.partner_id AND e.entity_id=o.id AND e.kind='completed'
        WHERE m.id=o.approved_material_id AND m.order_id=o.id AND m.category='Финальный мастер' AND m.author='Партнёр'
        HAVING COUNT(*)>0
      ) completion ON o.status='completed' AND o.approved_at IS NOT NULL
      WHERE o.partner_id=${partnerId}::uuid
        AND c.user_id IS DISTINCT FROM p.user_id AND identity.user_id IS DISTINCT FROM p.user_id
        AND r.client_user_id IS DISTINCT FROM p.user_id
        AND lower(r.client_email) IS DISTINCT FROM lower(owner.email)
        AND (r.spam_reported_at IS NULL OR r.spam_resolution='legitimate')`),
    optional(() => db.$queryRaw<Array<{ client_key: string; id: string; roles: unknown; at: Date }>>`
      SELECT r.id::text, r.roles, GREATEST(r."startDate", o.approved_at) AS at,
        COALESCE('user:'||COALESCE(o.release_user_id,c.user_id,identity.user_id)::text, h.channel||':'||c.sender) AS client_key
      FROM icecream.connect_orders o
      JOIN icecream.partner_accounts p ON p.id=o.partner_id
      JOIN icecream."user" owner ON owner.id=p.user_id
      JOIN icecream.connect_contacts c ON c.id=o.contact_id AND c.partner_id=o.partner_id
      JOIN icecream.connect_channels h ON h.id=c.channel_id AND h.partner_id=o.partner_id
      JOIN icecream.connect_materials m ON m.id=o.approved_material_id AND m.order_id=o.id AND m.category='Финальный мастер' AND m.author='Партнёр'
      LEFT JOIN icecream.partner_requests req ON req.id=o.request_id AND req.partner_id=o.partner_id
      LEFT JOIN LATERAL (
        SELECT user_id FROM icecream.oauth_accounts
        WHERE h.channel='telegram' AND provider='telegram' AND provider_account_id=c.sender
        UNION ALL
        SELECT user_id FROM icecream.vk_links WHERE h.channel='vk' AND vk_user_id=c.sender
      ) identity ON TRUE
      JOIN icecream.release r ON r.id=o.release_id AND (
        (o.release_user_id IS NOT NULL AND o.release_user_id=c.user_id AND r."userId"=o.release_user_id)
        OR (o.release_user_id IS NULL AND o.studio_requested_at IS NOT NULL AND r."userId"=p.user_id)
      )
      ${releasePublicationJoin}
      WHERE o.partner_id=${partnerId}::uuid AND o.status IN ('approved','completed') AND o.approved_at IS NOT NULL
        AND publication.verified AND c.user_id IS DISTINCT FROM p.user_id AND identity.user_id IS DISTINCT FROM p.user_id
        AND req.client_user_id IS DISTINCT FROM p.user_id AND lower(req.client_email) IS DISTINCT FROM lower(owner.email)
        AND (req.spam_reported_at IS NULL OR req.spam_resolution='legitimate')`)
  ]);
  if (!channels || !orders || !releases) return null;
  const { verified_at: verifiedAt, active_at: activeAt, active_one_at: activeOneAt } = channels[0];
  return {
    verifiedChannels: verifiedAt ? [verifiedAt] : [],
    activeChannels: activeAt ? [activeOneAt && activeOneAt < activeAt ? activeOneAt : activeAt, activeAt] : activeOneAt ? [activeOneAt] : [],
    confirmedRequests: orders.flatMap(({ request_at }) => request_at ? [request_at] : []),
    completedOrders: orders.flatMap(({ completed_at }) => completed_at ? [completed_at] : []),
    guestOrders: orders.flatMap(({ completed_at, guest }) => completed_at && guest ? [completed_at] : []),
    releasedClients: releasedClientDates(releases)
  };
}
