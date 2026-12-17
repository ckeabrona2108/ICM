import { queueLegacySync } from "@/lib/legacy/sync";
import { prisma } from "@/lib/prisma";
import { partnerConnectSettingsSchema } from "@/lib/partner-connect-settings";
import { audit, ConnectError, editOrder, ensure, extractLinks } from "./orders";
import { append, demoMode, drain } from "./outbox";
import { channelEnabled } from "./providers";
import { releaseInvite, studioDraft } from "./release";
import type { Action, Conversation, Detail, Material, Message, Order, Status } from "./types";

/**
 * The partner's side of Partner Connect: the dialog list, one dialog with its orders and materials,
 * and everything the partner does in it. Every query is scoped by the partner's id, so one partner
 * never reaches another partner's contacts, messages or files.
 */

const PAGE = 50;

type ContactRow = {
  id: string; name: string; channel: "telegram" | "vk"; channel_status: string; unread: number; archived: boolean;
  user_id: string | null; updated_at: Date; last_body: string | null; last_kind: string | null;
  order_service: string | null; order_title: string | null; order_status: string | null;
};

export async function conversations(partnerId: string): Promise<Conversation[]> {
  const external = await prisma.$queryRaw<ContactRow[]>`
    SELECT c.id,c.name,h.channel,h.status AS channel_status,c.unread,c.archived,c.user_id,c.updated_at,
      m.body AS last_body,m.kind AS last_kind,o.service AS order_service,o.title AS order_title,o.status AS order_status
    FROM icecream.connect_contacts c
    JOIN icecream.connect_channels h ON h.id=c.channel_id
    LEFT JOIN icecream.connect_orders o ON o.id=c.active_order_id
    LEFT JOIN LATERAL (SELECT body,kind FROM icecream.connect_messages
      WHERE contact_id=c.id AND kind<>'note' ORDER BY created_at DESC,id DESC LIMIT 1) m ON true
    WHERE c.partner_id=${partnerId}::uuid
    ORDER BY c.updated_at DESC LIMIT 300`;
  // Projects with a registered client keep their own chat; they are listed here so all dialogs are in one place.
  const internal = await prisma.$queryRaw<{ id: string; title: string; status: string; partner_unread: boolean; updated_at: Date; name: string | null; body: string | null }[]>`
    SELECT p.id,p.title,p.status,p.partner_unread,p.updated_at,u.name,
      (SELECT body FROM icecream.partner_project_messages WHERE project_id=p.id ORDER BY created_at DESC,id DESC LIMIT 1) AS body
    FROM icecream.partner_projects p LEFT JOIN icecream."user" u ON u.id=p.client_user_id
    WHERE p.partner_id=${partnerId}::uuid AND p.client_user_id IS NOT NULL
    ORDER BY p.updated_at DESC LIMIT 100`.catch(() => []);
  const projectStatus: Record<string, Status> = { in_progress: "in_progress", in_review: "in_review", completed: "completed", cancelled: "cancelled" };
  const rows: Conversation[] = [
    ...external.map((row) => ({
      id: row.id, name: row.name, channel: row.channel,
      lastMessage: (row.last_kind === "out" ? "Вы: " : "") + (row.last_body ?? ""),
      updatedAt: row.updated_at.toISOString(), unread: row.unread,
      service: row.order_service || row.order_title, status: row.order_status, registered: Boolean(row.user_id),
      archived: row.archived, connected: row.channel_status === "connected" && channelEnabled(row.channel)
    })),
    ...internal.map((row) => ({
      id: row.id, name: row.name || row.title, channel: "internal" as const, lastMessage: row.body ?? "",
      updatedAt: row.updated_at.toISOString(), unread: row.partner_unread ? 1 : 0, service: row.title,
      status: projectStatus[row.status] ?? "in_progress", registered: true, archived: false,
      internalHref: `/dashboard/projects/${row.id}`, connected: true
    }))
  ];
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function owned(partnerId: string, contactId: string) {
  const [row] = await prisma.$queryRaw<{ id: string; active_order_id: string | null; channel: string; status: string; settings: unknown }[]>`
    SELECT c.id,c.active_order_id,h.channel,h.status,h.settings FROM icecream.connect_contacts c
    JOIN icecream.connect_channels h ON h.id=c.channel_id
    WHERE c.id=${contactId}::uuid AND c.partner_id=${partnerId}::uuid`;
  ensure(row);
  return { ...row, connected: row.status === "connected" && channelEnabled(row.channel) };
}

export async function detail(partnerId: string, contactId: string, before?: string): Promise<Detail> {
  const contact = await owned(partnerId, contactId);
  const cursor = before ? new Date(before) : null;
  const page = await prisma.$queryRaw<Array<{ id: string; body: string; kind: Message["kind"]; state: Message["state"]; created_at: Date; order_id: string | null; attachment: { name: string; mime: string; size: number } | null }>>`
    SELECT id,body,kind,state,created_at,order_id,attachment FROM icecream.connect_messages
    WHERE contact_id=${contactId}::uuid AND (${cursor}::timestamptz IS NULL OR created_at<${cursor}::timestamptz)
    ORDER BY created_at DESC,id DESC LIMIT ${PAGE + 1}`;
  const more = page.length > PAGE;
  const messages = page.slice(0, PAGE).reverse().map((row) => ({
    id: row.id, body: row.body, kind: row.kind, state: row.state, createdAt: row.created_at.toISOString(), orderId: row.order_id,
    // The provider's file id stays on the server: the browser only learns the name, type and size.
    attachment: row.attachment ? { name: row.attachment.name, mime: row.attachment.mime, size: row.attachment.size } : null
  }));
  const orders = await prisma.$queryRaw<Array<{ id: string; title: string; description: string; service: string; price: string | null; currency: string; deadline: Date | null; status: Status; request_id: string | null; approved_material_id: string | null; studio: boolean; release_id: string | null }>>`
    SELECT id,title,description,service,price::text,currency,deadline,status,request_id,approved_material_id,
      studio_requested_at IS NOT NULL AS studio,release_id
    FROM icecream.connect_orders WHERE contact_id=${contactId}::uuid AND partner_id=${partnerId}::uuid ORDER BY created_at DESC`;
  const materials = await prisma.$queryRaw<Array<{ id: string; order_id: string; title: string; category: string; url: string; author: string; created_at: Date; version: number; comment: string }>>`
    SELECT m.id,m.order_id,m.title,m.category,m.url,m.author,m.created_at,m.version,m.comment FROM icecream.connect_materials m
    JOIN icecream.connect_orders o ON o.id=m.order_id AND o.partner_id=${partnerId}::uuid
    WHERE o.contact_id=${contactId}::uuid ORDER BY m.created_at DESC LIMIT 200`;
  const settings = partnerConnectSettingsSchema.catch(partnerConnectSettingsSchema.parse({})).parse(contact.settings ?? {});
  return {
    messages,
    orders: orders.map((row): Order => ({
      id: row.id, title: row.title, description: row.description, service: row.service,
      price: row.price === null ? null : Number(row.price), currency: row.currency,
      deadline: row.deadline ? row.deadline.toISOString().slice(0, 10) : null, status: row.status,
      requestId: row.request_id, approvedMaterialId: row.approved_material_id,
      // The draft is the partner's only when the studio releases it; a client's own draft is not shown here.
      studioRequested: row.studio, releaseId: row.studio ? row.release_id : null
    })),
    materials: materials.map((row): Material => ({
      id: row.id, orderId: row.order_id, title: row.title, category: row.category, url: row.url, author: row.author,
      createdAt: row.created_at.toISOString(), version: row.version, comment: row.comment
    })),
    activeOrderId: contact.active_order_id,
    quickReplies: settings.quickReplies,
    nextCursor: more ? messages[0]?.createdAt ?? null : null
  };
}

export async function act(partnerId: string, action: Action, demo = false): Promise<{ releaseId?: string }> {
  const contact = await owned(partnerId, action.contactId);
  const settings = partnerConnectSettingsSchema.catch(partnerConnectSettingsSchema.parse({})).parse(contact.settings ?? {});
  let deliver = false;
  if (action.action === "studio_draft") {
    try {
      return { releaseId: await studioDraft(partnerId, action.orderId) };
    } catch (error) {
      throw new ConnectError(error instanceof Error ? error.message : "Не удалось создать релиз.");
    }
  }
  if (action.action === "release") {
    ensure(contact.connected, "Канал отключён.");
    const invite = await releaseInvite(partnerId, action.orderId);
    const [partner] = await prisma.$queryRaw<{ brand_name: string }[]>`SELECT brand_name FROM icecream.partner_accounts WHERE id=${partnerId}::uuid`;
    const studio = (settings.studioName || partner?.brand_name || "студию").slice(0, 40);
    await prisma.$transaction(async (db) => {
      await append(db, contact.id, action.orderId,
        `Твой трек готов! ${studio} может выпустить его на 150+ музыкальных площадках: нажми кнопку, и студия всё оформит. Регистрироваться не нужно.`, "out",
        [{ label: `Выпустить через ${studio}`, data: invite.studio }, { label: "Хочу выпустить сам", url: invite.url }]);
      await audit(db, partnerId, "release_offer", action.orderId);
    });
    deliver = true;
  } else {
    await prisma.$transaction(async (db) => {
      const orderId = "orderId" in action && action.orderId ? action.orderId : contact.active_order_id;
      if (orderId && (action.action === "send" || action.action === "note")) {
        const [mine] = await db.$queryRaw<{ id: string }[]>`SELECT id FROM icecream.connect_orders
          WHERE id=${orderId}::uuid AND contact_id=${contact.id}::uuid AND partner_id=${partnerId}::uuid`;
        ensure(mine);
      }
      switch (action.action) {
        case "send":
          ensure(contact.connected, "Канал отключён. Подключите его снова в настройках.");
          await append(db, contact.id, orderId, action.body, "out");
          await extractLinks(db, orderId, action.body, "Партнёр");
          await db.$executeRaw`UPDATE icecream.connect_contacts SET unread=0 WHERE id=${contact.id}::uuid`;
          deliver = true;
          return;
        case "note":
          // A private note never leaves ICECREAMMUSIC.
          await append(db, contact.id, orderId, action.body, "note");
          return;
        case "archive":
          await db.$executeRaw`UPDATE icecream.connect_contacts SET archived=${action.archived} WHERE id=${contact.id}::uuid`;
          return;
        case "read":
          await db.$executeRaw`UPDATE icecream.connect_contacts SET unread=0 WHERE id=${contact.id}::uuid`;
          return;
        default:
          await editOrder(db, partnerId, action, contact.connected, settings.notifyStatus);
          deliver = ["status", "material", "approve"].includes(action.action);
      }
    });
  }
  if (action.action === "status" && action.status === "completed" && !demoMode(demo)) {
    queueLegacySync(prisma, "PARTNER", partnerId);
  }
  if (deliver && !demoMode(demo)) await drain(contact.id).catch(() => null);
  return {};
}

export { ConnectError };
