export type Channel = "telegram" | "vk";
export type Button = { label:string; data?:string; url?:string };
export type Attachment = { fileId:string; name:string; mime:string; size:number };
export type Incoming = {channelId:string;eventId:string;peer:string;sender:string;name:string;text:string;messageId:string;edited?:boolean;attachment?:Attachment};
export const labels = {
  new:"Новая заявка", reviewing:"На рассмотрении", negotiating:"Согласование условий",
  awaiting_sources:"Ожидаются исходники", in_progress:"В работе", in_review:"На согласовании",
  changes_requested:"Требуются изменения", ready:"Финальный мастер готов", approved:"Подтверждён клиентом",
  completed:"Завершён", cancelled:"Отменён"
};
export type Status = keyof typeof labels;
export const categories = ["Исходники вокала","Инструментал","Демозаписи","Референсы","Версии сведения","Промежуточные результаты","Финальный мастер","Другие ссылки"] as const;
export type Conversation = {
  id:string; name:string; channel: Channel|"internal"; lastMessage:string; updatedAt:string; unread:number;
  service:string|null; status:string|null; registered:boolean; archived:boolean; internalHref?:string; connected:boolean;
};
export type Order = {id:string;title:string;description:string;service:string;price:number|null;currency:string;deadline:string|null;status:Status;requestId:string|null;approvedMaterialId:string|null;studioRequested:boolean;releaseId:string|null};
export type Material = {id:string;orderId:string;title:string;category:string;url:string;author:string;createdAt:string;version:number;comment:string};
export type Message = {id:string;body:string;kind:"in"|"out"|"note"|"status";state:"queued"|"sending"|"accepted"|"failed"|null;createdAt:string;orderId:string|null;attachment:Omit<Attachment,"fileId">|null};
export type Detail = {messages:Message[];orders:Order[];materials:Material[];activeOrderId:string|null;quickReplies:string[];nextCursor:string|null};
// POST /api/partner/connect returns {ok:true, releaseId?} or {error:string}
export type Action = {contactId:string} & (
 | {action:"send"|"note";body:string;orderId?:string}
 | {action:"archive";archived:boolean}
 | {action:"read"}
 | {action:"select"|"release"|"studio_draft";orderId:string}
 | {action:"create"|"update";orderId?:string;title:string;description:string;service:string;price:number|null;currency:string;deadline:string|null}
 | {action:"status";orderId:string;status:Status}
 | {action:"material";orderId:string;title:string;category:string;url:string;comment:string}
 | {action:"approve";orderId:string;materialId:string}
);
