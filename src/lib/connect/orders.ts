import { z } from "zod";
import { labels, categories, type Status, type Action } from "./types";
import { append, type DB } from "./outbox";
import { digest, nonce } from "./links";

export class ConnectError extends Error {}
export function ensure(value:unknown, message="Диалог или заказ недоступен."): asserts value {
  if(!value) throw new ConnectError(message);
}
export function secureLink(value:string) {
  try {
    const url=new URL(value);
    return /^https:\/\//i.test(value) && !/[\s\\]/u.test(value) && url.protocol==="https:" && !url.username && !url.password && value.length<=1800;
  } catch { return false; }
}

const id=z.string().uuid();
const base=z.object({contactId:id});
const title=z.string().trim().min(1).max(120);
const order=base.extend({orderId:id});
const fields={title,service:title,description:z.string().trim().max(3500),price:z.number().min(0).max(100000000).nullable(),
  currency:z.enum(["RUB","USD","EUR"]),deadline:z.string().date().nullable()};
export const actionSchema=z.discriminatedUnion("action",[
  base.extend({action:z.enum(["send","note"]),body:z.string().trim().min(1).max(3500),orderId:id.optional()}),
  base.extend({action:z.literal("archive"),archived:z.boolean()}), base.extend({action:z.literal("read")}),
  base.extend({action:z.literal("create"),...fields}),order.extend({action:z.literal("update"),...fields}),
  order.extend({action:z.enum(["select","release","studio_draft"])}),
  order.extend({action:z.literal("status"),status:z.enum(Object.keys(labels) as [Status,...Status[]])}),
  order.extend({action:z.literal("material"),title,category:z.enum(categories),url:z.string().refine(secureLink),comment:z.string().trim().max(500)}),
  order.extend({action:z.literal("approve"),materialId:id})
]);

export async function material(db:DB,orderId:string,url:string,author:string,category="Другие ссылки",title="Ссылка",comment="") {
  ensure(secureLink(url),"Нужна HTTPS-ссылка без логина и пароля.");
  await db.$executeRaw`INSERT INTO icecream.connect_materials(order_id,title,category,url,author,version,comment)
    SELECT ${orderId}::uuid,${title},${category},${url},${author},COALESCE(MAX(version),0)+1,${comment}
    FROM icecream.connect_materials WHERE order_id=${orderId}::uuid AND category=${category}`;
}

export async function extractLinks(db:DB,orderId:string|null,body:string,author:string) {
  if (!orderId) return;
  for (const raw of new Set((body.match(/https:\/\/[^\s<>"']+/giu) ?? []).slice(0,8))) {
    const url=raw.replace(/[.,!;]+$/u,"");
    if (secureLink(url)) await material(db,orderId,url,author,"Другие ссылки",new URL(url).hostname);
  }
}

export async function audit(db:DB,partnerId:string,kind:string,entityId:string) {
  await db.$executeRaw`INSERT INTO icecream.connect_events(partner_id,kind,entity_id) VALUES(${partnerId}::uuid,${kind},${entityId}::uuid)`;
}

export type OrderState={id:string;partner_id:string;contact_id:string;request_id:string|null;title:string;status:Status};
export async function transition(db:DB,row:OrderState,status:Status,send:boolean) {
  await db.$executeRaw`UPDATE icecream.connect_orders SET status=${status},updated_at=now(),
    approval_hash=CASE WHEN ${status}='in_review' THEN approval_hash ELSE NULL END WHERE id=${row.id}::uuid`;
  if(row.request_id) {
    const mapped=["new","reviewing","negotiating","completed","cancelled"].includes(status)?status:"project";
    const changed=await db.partner_requests.updateMany({where:{id:row.request_id,partner_id:row.partner_id,status:{not:mapped}},data:{status:mapped}});
    if(changed.count) await db.partner_request_history.create({data:{request_id:row.request_id,status:mapped}});
  }
  const body=row.title+" · "+labels[status];
  await append(db,row.contact_id,row.id,body,"status");
  if (send) await append(db,row.contact_id,row.id,body);
  await audit(db,row.partner_id,status,row.id);
}

export async function editOrder(db:DB,partnerId:string,a:Action,connected:boolean,notifyStatus:boolean) {
  const c=a.contactId;
  if (a.action==="create") {
    const [row]=await db.$queryRaw<OrderState[]>`INSERT INTO icecream.connect_orders
      (partner_id,contact_id,title,description,service,price,currency,deadline)
      VALUES(${partnerId}::uuid,${c}::uuid,${a.title},${a.description},${a.service},${a.price},${a.currency},${a.deadline}::date) RETURNING *`;
    await db.$executeRaw`UPDATE icecream.connect_contacts SET active_order_id=${row.id}::uuid WHERE id=${c}::uuid`;
    await transition(db,row,"new",false);
    return;
  }
  ensure("orderId" in a && a.orderId);
  const [row]=await db.$queryRaw<OrderState[]>`SELECT * FROM icecream.connect_orders
    WHERE id=${a.orderId}::uuid AND contact_id=${c}::uuid AND partner_id=${partnerId}::uuid FOR UPDATE`;
  ensure(row);
  if (a.action==="select") {
    await db.$executeRaw`UPDATE icecream.connect_contacts SET active_order_id=${row.id}::uuid WHERE id=${c}::uuid`;
    return;
  }
  ensure(!["completed","cancelled"].includes(row.status),"Заказ закрыт.");
  if(a.action==="status") {
    ensure(!["approved","in_review"].includes(a.status) && (a.status==="completed")===(row.status==="approved")
      && (row.status!=="in_review" || a.status==="cancelled"),"Для завершения требуется подтверждение клиента.");
    if(a.status!==row.status) await transition(db,row,a.status,connected&&notifyStatus);
    return;
  }
  ensure(row.status!=="approved","Результат уже принят.");
  if(a.action==="update") {
    ensure(row.status!=="in_review","Заказ уже на согласовании.");
    await db.$executeRaw`UPDATE icecream.connect_orders SET title=${a.title},description=${a.description},service=${a.service},
      price=${a.price},currency=${a.currency},deadline=${a.deadline}::date,updated_at=now() WHERE id=${row.id}::uuid`;
    await audit(db,partnerId,"updated",row.id);
    return;
  }
  ensure(connected,"Канал отключён.");
  if(a.action==="material") {
    await material(db,row.id,a.url,"Партнёр",a.category,a.title,a.comment);
    await append(db,c,row.id,[a.title,a.url,a.comment].filter(Boolean).join("\n"));
  } else if(a.action==="approve") {
    const [file]=await db.$queryRaw<{url:string;version:number}[]>`SELECT url,version FROM icecream.connect_materials
      WHERE id=${a.materialId}::uuid AND order_id=${row.id}::uuid AND category='Финальный мастер' AND author='Партнёр'`;
    ensure(file,"Выберите финальный мастер этого заказа.");
    const code=nonce();
    await db.$executeRaw`UPDATE icecream.connect_orders SET pending_material_id=${a.materialId}::uuid,
      approval_hash=${digest(code)},approval_expires_at=now()+interval '7 days' WHERE id=${row.id}::uuid`;
    await transition(db,row,"in_review",false);
    await append(db,c,row.id,`${row.title} · Финальный мастер, версия ${file.version}\n${file.url}\nПроверьте результат в течение 7 дней.`,"out",approvalButtons(code));
  }
}

export async function decision(db:DB,contactId:string,token:string,approve:boolean) {
  const [row]=await db.$queryRaw<OrderState[]>`UPDATE icecream.connect_orders SET
    approved_material_id=CASE WHEN ${approve} THEN pending_material_id ELSE NULL END,
    approved_at=CASE WHEN ${approve} THEN now() ELSE NULL END, approval_hash=NULL
    WHERE contact_id=${contactId}::uuid AND status='in_review' AND approval_hash=${digest(token)}
    AND approval_expires_at>now() RETURNING *`;
  if (!row) return null;
  await transition(db,row,approve?"approved":"changes_requested",true);
  return row.id;
}

/** The buttons a client gets with a result to accept: the code is stored only as a digest. */
export const approvalButtons=(code:string)=>[
  {label:"Подтвердить результат",data:"approve_"+code},{label:"Запросить изменения",data:"changes_"+code},
  {label:"Связаться со специалистом",data:"/contact"}
];

/**
 * A file the studio's bot has already handed to the client, written into the order: a version in
 * its materials (the file itself stays only in the messenger) and, for a final master, the request
 * to accept it, answered by the same buttons as a linked master.
 */
export async function recordSentFile(db:DB,row:OrderState,file:{title:string;category:string;comment:string;providerId:string},code:string|null) {
  const [saved]=await db.$queryRaw<{id:string}[]>`INSERT INTO icecream.connect_materials(order_id,title,category,url,author,version,comment)
    SELECT ${row.id}::uuid,${file.title},${file.category},${"file:"+file.providerId},'Партнёр',COALESCE(MAX(version),0)+1,${file.comment}
    FROM icecream.connect_materials WHERE order_id=${row.id}::uuid AND category=${file.category} RETURNING id`;
  if (code) {
    await db.$executeRaw`UPDATE icecream.connect_orders SET pending_material_id=${saved.id}::uuid,
      approval_hash=${digest(code)},approval_expires_at=now()+interval '7 days' WHERE id=${row.id}::uuid`;
    await transition(db,row,"in_review",false);
  }
  return saved.id;
}
