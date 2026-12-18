import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { channelEnabled } from "./providers";
import type { Channel } from "./types";

export const digest = (token:string) => createHash("sha256").update(token).digest("hex");
export const nonce = () => randomBytes(24).toString("base64url");
type PublicRow = {id:string;channel:Channel;username:string;external_id:string};
function address(row:PublicRow) {
  if(row.channel==="telegram" && /^[A-Za-z0-9_]{3,32}$/.test(row.username)) return "https://t.me/"+row.username;
  if(row.channel==="vk" && /^\d+$/.test(row.external_id)) return "https://vk.me/club"+row.external_id;
  return "";
}

export async function publicChannels(partnerId:string) {
  if (!channelEnabled("telegram") && !channelEnabled("vk")) return [];
  const rows=await prisma.$queryRaw<PublicRow[]>`
    SELECT c.id,c.channel,c.username,c.external_id FROM icecream.connect_channels c
    JOIN icecream.partner_accounts p ON p.id=c.partner_id AND p.status='active'
    WHERE c.partner_id=${partnerId}::uuid AND c.status='connected'`;
  return rows.filter(row=>channelEnabled(row.channel)&&address(row)).map(row=>({channel:row.channel,url:address(row)}));
}

export async function issueLink(requestId:string,channel:Channel) {
  if(!channelEnabled(channel)) return null;
  const code="icm_"+nonce();
  const [row]=await prisma.$queryRaw<PublicRow[]>`
    WITH link AS (
      INSERT INTO icecream.connect_links(hash,channel_id,request_id,expires_at)
      SELECT ${digest(code)},c.id,r.id,now()+interval '15 minutes' FROM icecream.partner_requests r
      JOIN icecream.connect_channels c ON c.partner_id=r.partner_id AND c.channel=${channel} AND c.status='connected'
      WHERE r.id=${requestId}::uuid AND ((r.status='new' AND r.confirmed_at IS NOT NULL)
        -- A request sent with a messenger instead of email: no code, waits for the chat for 15 minutes.
        OR (r.confirmed_at IS NULL AND r.code_digest IS NULL AND r.created_at>now()-interval '15 minutes'))
      ON CONFLICT DO NOTHING RETURNING channel_id)
    SELECT c.id,c.channel,c.username,c.external_id FROM link JOIN icecream.connect_channels c ON c.id=link.channel_id`;
  if(!row||!address(row)) return null;
  return {code,url:address(row)+(channel==="telegram"?"?start="+code:"")};
}

/**
 * A link that brings a client into a project: the partner sends it however they like, the client
 * opens it in the partner's bot and the project appears as an order in that chat. Telegram passes
 * the code with «Старт»; in VK the client sends the code as a message.
 */
export async function issueProjectInvite(partnerId:string,channel:Channel,project:{title:string;description:string;deadline:string|null}) {
  if(!channelEnabled(channel)) return null;
  const code="inv_"+nonce();
  const [row]=await prisma.$queryRaw<PublicRow[]>`
    WITH invite AS (
      INSERT INTO icecream.connect_invites(hash,partner_id,channel_id,title,description,deadline,expires_at)
      SELECT ${digest(code)},c.partner_id,c.id,${project.title},${project.description},${project.deadline}::date,now()+interval '30 days'
      FROM icecream.connect_channels c
      JOIN icecream.partner_accounts p ON p.id=c.partner_id AND p.status='active'
      WHERE c.partner_id=${partnerId}::uuid AND c.channel=${channel} AND c.status='connected'
      RETURNING channel_id)
    SELECT c.id,c.channel,c.username,c.external_id FROM invite JOIN icecream.connect_channels c ON c.id=invite.channel_id`;
  if(!row||!address(row)) return null;
  return {code,url:address(row)+(channel==="telegram"?"?start="+code:""),channel};
}
