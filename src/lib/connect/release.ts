import { randomBytes, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";

import { partnerDraftData } from "@/lib/partner-project-release";
import { prisma } from "@/lib/prisma";
import { connectMasterForDraft } from "@/lib/release-masters";
import { channelEnabled } from "./providers";

import { inviteDigest } from "./release-token";

type Invitation = {
  id: string; partner_id: string; contact_id: string; channel: string; title: string; approved_material_id: string | null;
  release_user_id: string | null; release_id: string | null; user_id: string | null;
};

const approvedOrder = (proof = Prisma.empty) => Prisma.sql`
  FROM icecream.connect_orders o
  JOIN icecream.partner_accounts p ON p.id=o.partner_id AND p.status='active'
  JOIN icecream.connect_contacts c ON c.id=o.contact_id AND c.partner_id=o.partner_id
  JOIN icecream.connect_channels h ON h.id=c.channel_id AND h.partner_id=o.partner_id AND h.status='connected'
  JOIN icecream.connect_materials m ON m.id=o.approved_material_id AND m.order_id=o.id
  ${proof}
  WHERE o.status IN ('approved','completed') AND o.approved_at IS NOT NULL`;

/**
 * The offer to release a finished track. Its main button asks the studio itself to release it on
 * the studio's label account (`studio_…`, a one-time callback from this chat only); the small
 * «Хочу выпустить сам» link is the self-release page, which needs an ICECREAMMUSIC account.
 */
export async function releaseInvite(partnerId: string, orderId: string) {
  const origin = new URL(process.env.PARTNER_CONNECT_ORIGIN ?? "");
  if (origin.protocol !== "https:") throw new Error("Для приглашения требуется HTTPS.");
  const secret = randomBytes(32).toString("base64url");
  const studio = randomBytes(32).toString("base64url");
  await prisma.$transaction(async (db) => {
    const [order] = await db.$queryRaw<{channel:string}[]>`
      SELECT h.channel ${approvedOrder()} AND p.id=${partnerId}::uuid AND o.id=${orderId}::uuid FOR UPDATE OF o`;
    if (!order || !channelEnabled(order.channel)) throw new Error("Сначала клиент должен утвердить мастер.");
    await db.$executeRaw`UPDATE icecream.connect_orders
      SET invite_digest=${inviteDigest(secret)}, invite_material_id=approved_material_id, invite_expires_at=now()+interval '72 hours',
        studio_digest=CASE WHEN studio_requested_at IS NULL THEN ${inviteDigest(studio)} ELSE studio_digest END
      WHERE id=${orderId}::uuid`;
  });
  return { url: `${origin.origin}/connect/release#${secret}`, studio: `studio_${studio}` };
}

/** The client pressed «Выпустить через студию» in the chat the offer was sent to. */
export async function requestStudioRelease(contactId: string, token: string) {
  const code = /^studio_([\w-]{43})$/u.exec(token)?.[1];
  if (!code) return null;
  return prisma.$transaction(async (db) => {
    const [order] = await db.$queryRaw<{ id: string; partner_id: string; title: string; brand_name: string; fresh: boolean }[]>`
      UPDATE icecream.connect_orders o SET studio_requested_at=COALESCE(o.studio_requested_at, now())
      FROM icecream.partner_accounts p
      WHERE o.contact_id=${contactId}::uuid AND o.studio_digest=${inviteDigest(code)} AND p.id=o.partner_id AND p.status='active'
        AND o.status IN ('approved','completed') AND o.release_user_id IS NULL
      RETURNING o.id, o.partner_id, o.title, p.brand_name, (o.studio_requested_at=now()) AS fresh`;
    if (!order) return null;
    if (order.fresh) {
      await db.$executeRaw`INSERT INTO icecream.connect_messages(contact_id,order_id,kind,body)
        VALUES(${contactId}::uuid,${order.id}::uuid,'status','Клиент просит выпустить трек через студию')`;
      await db.$executeRaw`INSERT INTO icecream.connect_events(partner_id,kind,entity_id)
        VALUES(${order.partner_id}::uuid,'studio_release_request',${order.id}::uuid)`;
    }
    return order;
  });
}

/** A draft on the partner's own account for a track the client asked the studio to release. */
export async function studioDraft(partnerId: string, orderId: string) {
  return prisma.$transaction(async (db) => {
    const [order] = await db.$queryRaw<{ id: string; title: string; user_id: string; release_id: string | null; approved_material_id: string | null }[]>`
      SELECT o.id, o.title, p.user_id, o.release_id, o.approved_material_id FROM icecream.connect_orders o
      JOIN icecream.partner_accounts p ON p.id=o.partner_id AND p.status='active'
      WHERE o.id=${orderId}::uuid AND o.partner_id=${partnerId}::uuid AND o.studio_requested_at IS NOT NULL
      FOR UPDATE OF o`;
    if (!order) throw new Error("Клиент ещё не просил выпустить трек через вас.");
    if (order.release_id) return order.release_id;
    const releaseId = randomUUID();
    const audio = await connectMasterForDraft(db, order.approved_material_id, releaseId);
    await db.release.create({ data: partnerDraftData(releaseId, order.user_id, order.title, new Date(), audio) });
    await db.$executeRaw`UPDATE icecream.connect_orders SET release_id=${releaseId}::uuid WHERE id=${order.id}::uuid`;
    await db.$executeRaw`INSERT INTO icecream.connect_events(partner_id,kind,entity_id) VALUES (${partnerId}::uuid,'release_draft',${order.id}::uuid)`;
    return releaseId;
  }, { timeout: 45_000 });
}

export async function claimRelease(secret: string, userId: string, action: "status" | "challenge" | "draft") {
  return prisma.$transaction(async (db) => {
    const digest = inviteDigest(secret);
    const [order] = await db.$queryRaw<Invitation[]>`
      SELECT o.id, o.partner_id, o.contact_id, h.channel, o.title, o.approved_material_id, o.release_user_id, o.release_id, c.user_id
      ${approvedOrder()} AND o.invite_digest=${digest} AND o.invite_expires_at>now() AND o.studio_requested_at IS NULL
        AND o.approved_material_id=o.invite_material_id AND p.user_id<>${userId}::uuid
        AND (c.user_id IS NULL OR c.user_id=${userId}::uuid)
        AND (o.release_user_id IS NULL OR o.release_user_id=${userId}::uuid)
      FOR UPDATE OF o,c`;
    if (!order || !channelEnabled(order.channel)) return null;
    if (order.release_user_id !== userId || order.user_id !== userId) {
      if (action === "draft") return null;
      if (action === "status") return { verified: false };
      const code = randomBytes(32).toString("base64url");
      await db.$executeRaw`INSERT INTO icecream.connect_release_claims AS existing
        (order_id,user_id,invite_digest,code_digest,expires_at)
        VALUES (${order.id}::uuid,${userId}::uuid,${digest},${inviteDigest(code)},now()+interval '10 minutes')
        ON CONFLICT (order_id,user_id) DO UPDATE SET code_digest=excluded.code_digest,expires_at=excluded.expires_at,
          invite_digest=excluded.invite_digest,signup=existing.signup AND existing.invite_digest=excluded.invite_digest`;
      return { verified: false, code: `release_${code}` };
    }
    if (action !== "draft" || order.release_id) return { verified: true, title: order.title, releaseId: order.release_id };
    const releaseId = randomUUID();
    const audio = await connectMasterForDraft(db, order.approved_material_id, releaseId);
    await db.release.create({ data: partnerDraftData(releaseId, userId, order.title, new Date(), audio) });
    await db.$executeRaw`UPDATE icecream.connect_orders SET release_id=${releaseId}::uuid WHERE id=${order.id}::uuid`;
    await db.$executeRaw`INSERT INTO icecream.connect_events(partner_id,kind,entity_id) VALUES (${order.partner_id}::uuid,'release_draft',${order.id}::uuid)`;
    return { verified: true, releaseId };
  }, { timeout: 45_000 });
}

export async function confirmRelease(contactId: string, text: string): Promise<string> {
  const code = /^release_([\w-]{43})$/u.exec(text)?.[1];
  const invalid = "Код не подходит или истёк. Запросите новый на сайте.";
  if (!code) return invalid;
  return prisma.$transaction(async (db) => {
    const [claim] = await db.$queryRaw<{id:string;partner_id:string;user_id:string;channel:string;signup:boolean}[]>`
      SELECT o.id,o.partner_id,k.user_id,h.channel,k.signup
      ${approvedOrder(Prisma.sql`JOIN icecream.connect_release_claims k ON k.order_id=o.id AND k.invite_digest=o.invite_digest`)}
      AND o.contact_id=${contactId}::uuid AND o.invite_expires_at>now() AND o.invite_material_id=o.approved_material_id
      AND o.release_user_id IS NULL AND k.code_digest=${inviteDigest(code)} AND k.expires_at>now()
      AND k.user_id<>p.user_id AND (c.user_id IS NULL OR c.user_id=k.user_id)
      FOR UPDATE OF o,c,k`;
    if (!claim || !channelEnabled(claim.channel)) return invalid;
    await db.$executeRaw`UPDATE icecream.connect_contacts SET user_id=${claim.user_id}::uuid WHERE id=${contactId}::uuid`;
    await db.$executeRaw`UPDATE icecream.connect_orders SET release_user_id=${claim.user_id}::uuid WHERE id=${claim.id}::uuid`;
    await db.$executeRaw`DELETE FROM icecream.connect_release_claims WHERE order_id=${claim.id}::uuid`;
    await db.$executeRaw`INSERT INTO icecream.connect_events(partner_id,kind,entity_id) VALUES
      (${claim.partner_id}::uuid,'release_linked',${claim.id}::uuid)`;
    if (claim.signup) {
      await db.partner_showcase_attributions.createMany({
        data: { user_id: claim.user_id, partner_id: claim.partner_id }, skipDuplicates: true
      });
      await db.$executeRaw`INSERT INTO icecream.connect_events(partner_id,kind,entity_id) VALUES
        (${claim.partner_id}::uuid,'external_signup',${claim.id}::uuid)`;
    }
    return "Заказ привязан. Вернитесь на сайт и нажмите «Проверить».";
  });
}
