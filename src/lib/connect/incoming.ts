import { queueLegacySync } from "@/lib/legacy/sync";
import { randomUUID } from "node:crypto";

import { inPartnerWeek, scheduleSchema } from "@/lib/partner-week";
import { partnerSiteUrl } from "@/lib/partner-site";
import { partnerConnectSettingsSchema, type PartnerConnectSettings } from "@/lib/partner-connect-settings";
import { prisma } from "@/lib/prisma";
import { digest } from "./links";
import { decision, extractLinks, transition, type OrderState } from "./orders";
import { append, demoMode, drain, notify, type DB } from "./outbox";
import { cloudWarning, downloadLimit } from "./provider-events";
import { confirmRelease, requestStudioRelease } from "./release";
import { labels, type Button, type Incoming } from "./types";

/**
 * Every message a client writes to a partner's own bot or community lands here, whatever the
 * channel: the adapters only turn provider updates into `Incoming`. The client needs no account:
 * a contact is the pair (channel, chat), never a made-up user.
 */

type Contact = {
  id: string; partner_id: string; active_order_id: string | null; created: boolean; last_auto_at: Date | null;
  schedule?: unknown; brand_name: string; partner_slug: string; settings: unknown; channel: string;
};

const AUTO_REPLY_GAP_MS = 3 * 60 * 60 * 1000;
const mb = (bytes: number) => (bytes / 1048576).toLocaleString("ru-RU", { maximumFractionDigits: 1 });

function settingsOf(contact: Contact): PartnerConnectSettings {
  return partnerConnectSettingsSchema.catch(partnerConnectSettingsSchema.parse({})).parse(contact.settings ?? {});
}

/** Inside "10:00-19:00" by Moscow time; no hours set means always open. */
export function withinHours(hours: string, now = new Date()): boolean {
  if (!hours) return true;
  const time = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Moscow" }).format(now);
  const [start, end] = hours.split("-");
  return time >= start && time < end;
}

function studioName(contact: Contact, settings: PartnerConnectSettings) {
  return settings.studioName || contact.brand_name;
}

function menu(contact: Contact, settings: PartnerConnectSettings): Button[] {
  return [
    ...(settings.showPrices ? [{ label: "Услуги и цены", data: "/services" }] : []),
    ...(settings.showShowcase ? [{ label: "Открыть витрину", url: partnerSiteUrl(contact.partner_slug) }] : []),
    ...(settings.showContact ? [{ label: "Связаться со специалистом", data: "/contact" }] : [])
  ].filter((button) => !button.url || button.url.startsWith("https://"));
}

function greeting(contact: Contact, settings: PartnerConnectSettings) {
  const name = studioName(contact, settings);
  const text = settings.greeting || `Привет! Добро пожаловать в ${name}. Здесь можно заказать услугу, прислать демо или ссылку на материалы и связаться со специалистом.`;
  return text;
}

/** The current prices, read from the published showcase: the bot never keeps its own copy. */
async function priceList(db: DB, contact: Contact) {
  const [row] = await db.$queryRaw<{ published: { services?: Array<{ title: string; amount: number | null; priceType: string; visible?: boolean; hidden?: boolean; archived?: boolean }> } | null }[]>`
    SELECT published FROM icecream.partner_showcases WHERE partner_id=${contact.partner_id}::uuid`;
  const services = (row?.published?.services ?? []).filter((item) => item.visible !== false && !item.hidden && !item.archived).slice(0, 15);
  if (!services.length) return "Список услуг пока не опубликован. Напишите, что нужно сделать, и специалист ответит.";
  const price = (item: (typeof services)[number]) => {
    if (item.priceType === "free") return "бесплатно";
    if (item.amount === null) return "по договорённости";
    const value = item.amount.toLocaleString("ru-RU");
    return item.priceType === "from" ? `от ${value} ₽` : item.priceType === "hourly" ? `${value} ₽/час` : `${value} ₽`;
  };
  return ["Услуги и цены:", ...services.map((item) => `• ${item.title} — ${price(item)}`)].join("\n");
}

async function upsertContact(db: DB, event: Incoming): Promise<Contact | null> {
  const [row] = await db.$queryRaw<Contact[]>`
    WITH channel AS (
      SELECT h.id, h.partner_id, h.settings, h.channel, p.brand_name, p.slug,
             (SELECT draft->'schedule' FROM icecream.partner_showcases WHERE partner_id=h.partner_id) AS schedule FROM icecream.connect_channels h
      JOIN icecream.partner_accounts p ON p.id=h.partner_id AND p.status='active'
      WHERE h.id=${event.channelId}::uuid AND h.status='connected'
    ), saved AS (
      INSERT INTO icecream.connect_contacts(partner_id,channel_id,peer,sender,name)
      SELECT partner_id,id,${event.peer},${event.sender},${event.name || "Клиент"} FROM channel
      ON CONFLICT(channel_id,peer,sender) DO UPDATE SET name=excluded.name,archived=false,updated_at=clock_timestamp()
      RETURNING id,partner_id,active_order_id,last_auto_at,(xmax=0) AS created
    )
    SELECT saved.*, channel.brand_name, channel.slug AS partner_slug, channel.settings, channel.channel, channel.schedule
    FROM saved JOIN channel ON channel.partner_id=saved.partner_id`;
  return row ?? null;
}

/** "/start icm_…" from Telegram or the bare code from VK: one-time, short-lived, bound to this channel. */
async function linkRequest(db: DB, contact: Contact, event: Incoming, code: string): Promise<string | null> {
  const [link] = await db.$queryRaw<{ request_id: string; service_title: string | null; description: string; budget: string }[]>`
    UPDATE icecream.connect_links l SET used_at=now()
    FROM icecream.partner_requests r
    WHERE l.hash=${digest(code)} AND l.channel_id=${event.channelId}::uuid AND l.used_at IS NULL AND l.expires_at>now()
      AND r.id=l.request_id AND r.partner_id=${contact.partner_id}::uuid
    RETURNING l.request_id, r.service_title, r.description, r.budget`;
  if (!link) return null;
  const [order] = await db.$queryRaw<{ id: string }[]>`
    INSERT INTO icecream.connect_orders(partner_id,contact_id,request_id,title,description,service)
    VALUES(${contact.partner_id}::uuid,${contact.id}::uuid,${link.request_id}::uuid,
      ${(link.service_title || "Заявка с витрины").slice(0, 120)},${link.description.slice(0, 3500)},${(link.service_title ?? "").slice(0, 120)})
    ON CONFLICT(request_id) DO NOTHING RETURNING id`;
  if (!order) return null;
  // Sent without email: opening the bot by the one-time link is what confirms the request.
  const confirmed = await db.$executeRaw`UPDATE icecream.partner_requests SET confirmed_at=now(),status='reviewing'
    WHERE id=${link.request_id}::uuid AND confirmed_at IS NULL AND code_digest IS NULL`;
  if (confirmed) {
    await db.$executeRaw`INSERT INTO icecream.partner_request_history(request_id,status) VALUES(${link.request_id}::uuid,'reviewing')`;
  }
  await db.$executeRaw`UPDATE icecream.connect_contacts SET active_order_id=${order.id}::uuid WHERE id=${contact.id}::uuid`;
  await db.$executeRaw`UPDATE icecream.partner_requests SET status='reviewing' WHERE id=${link.request_id}::uuid AND status='new'`;
  await append(db, contact.id, order.id, `Заявка с витрины привязана к диалогу: ${link.service_title || "услуга не выбрана"}`, "status");
  await db.$executeRaw`INSERT INTO icecream.connect_events(partner_id,kind,entity_id) VALUES(${contact.partner_id}::uuid,'external_request',${order.id}::uuid)`;
  contact.active_order_id = order.id;
  return order.id;
}

/** An invitation from the partner: one-time, for 30 days, bound to this channel. Returns the project title. */
async function acceptInvite(db: DB, contact: Contact, event: Incoming, code: string): Promise<string | null> {
  const [invite] = await db.$queryRaw<{ hash: string; title: string; description: string; deadline: Date | null }[]>`
    UPDATE icecream.connect_invites SET used_at=now()
    WHERE hash=${digest(code)} AND channel_id=${event.channelId}::uuid AND partner_id=${contact.partner_id}::uuid
      AND used_at IS NULL AND expires_at>now()
    RETURNING hash, title, description, deadline`;
  if (!invite) return null;
  const [order] = await db.$queryRaw<OrderState[]>`
    INSERT INTO icecream.connect_orders(partner_id,contact_id,title,description,service,deadline)
    VALUES(${contact.partner_id}::uuid,${contact.id}::uuid,${invite.title},${invite.description},${invite.title},${invite.deadline}::date)
    RETURNING id,partner_id,contact_id,request_id,title,status`;
  await db.$executeRaw`UPDATE icecream.connect_invites SET order_id=${order.id}::uuid WHERE hash=${invite.hash}`;
  await db.$executeRaw`UPDATE icecream.connect_contacts SET active_order_id=${order.id}::uuid WHERE id=${contact.id}::uuid`;
  contact.active_order_id = order.id;
  await transition(db, order, "new", false);
  return invite.title;
}

export async function receiveExternal(event: Incoming, demo = false): Promise<void> {
  const notices: Array<{ contactId: string; text: string }> = [];
  let contactId: string | null = null;
  let legacyPartnerId: string | null = null;
  await prisma.$transaction(async (db) => {
    // The provider may deliver the same update twice: the receipt makes the second one a no-op.
    const fresh = await db.$executeRaw`INSERT INTO icecream.connect_receipts(channel_id,event_id)
      SELECT id,${event.eventId} FROM icecream.connect_channels WHERE id=${event.channelId}::uuid
      ON CONFLICT DO NOTHING`;
    if (!fresh) return;
    const contact = await upsertContact(db, event);
    if (!contact) return;
    contactId = contact.id;
    const settings = settingsOf(contact);
    const week = scheduleSchema.safeParse(contact.schedule);

    if (event.edited) {
      await db.$executeRaw`UPDATE icecream.connect_messages SET body=${event.text.slice(0, 4096)}
        WHERE contact_id=${contact.id}::uuid AND kind='in' AND provider_id=${event.messageId}`;
      return;
    }

    const text = event.text.trim();
    const start = /^\/start(?:\s+(\S{1,64}))?$/u.exec(text);
    const code = start?.[1]?.startsWith("icm_") ? start[1] : /^icm_[\w-]{20,60}$/u.test(text) ? text : null;
    const invite = start?.[1]?.startsWith("inv_") ? start[1] : /^inv_[\w-]{20,60}$/u.test(text) ? text : null;
    const command = /^\/(services|price|order|contact|help)$/u.exec(text)?.[1] ?? null;
    const callback = /^(approve|changes)_([\w-]{20,60})$/u.exec(text);

    // What the client wrote, always kept in the chat history.
    let body = event.text.slice(0, 4096);
    let attachment = event.attachment ?? null;
    let tooLarge = false;
    if (attachment && attachment.size > downloadLimit) {
      tooLarge = true;
      body = [body, `Файл «${attachment.name}» (${mb(attachment.size)} МБ) больше лимита ${mb(downloadLimit)} МБ, бот не может его получить.`].filter(Boolean).join("\n");
      attachment = null;
    } else if (attachment && !body) body = `Файл «${attachment.name}»`;
    if (callback) body = callback[1] === "approve" ? "Нажал «Подтвердить результат»" : "Нажал «Запросить изменения»";
    if (code) body = "Перешёл по ссылке из заявки";
    if (invite) body = "Открыл приглашение в проект";
    if (/^release_[\w-]{43}$/u.test(text)) body = "Отправил код привязки аккаунта";
    const studio = /^studio_[\w-]{43}$/u.test(text);
    if (studio) body = "Нажал «Выпустить через студию»";

    // The first thing the client writes after «Запросить изменения» is what to change: it is marked
    // as such in the chat and sent to the partner in full, so the request never arrives empty.
    let changesFor: string | null = null;
    if (!callback && !code && !invite && !command && !start && !studio && !/^release_/u.test(text) && contact.active_order_id) {
      const [open] = await db.$queryRaw<{ title: string }[]>`
        SELECT o.title FROM icecream.connect_orders o
        WHERE o.id=${contact.active_order_id}::uuid AND o.status='changes_requested'
          AND NOT EXISTS (SELECT 1 FROM icecream.connect_messages m WHERE m.contact_id=${contact.id}::uuid AND m.order_id=o.id
            AND m.kind='in' AND m.body NOT LIKE 'Нажал «%' AND m.created_at>(
              SELECT MAX(x.created_at) FROM icecream.connect_messages x WHERE x.contact_id=${contact.id}::uuid
                AND x.order_id=o.id AND x.kind='status' AND x.body=o.title||' · '||${labels.changes_requested}))`;
      if (open) {
        changesFor = open.title;
        body = "Что поправить:\n" + body;
      }
    }

    const saved = await db.$executeRaw`
      INSERT INTO icecream.connect_messages(contact_id,order_id,kind,body,provider_id,attachment)
      VALUES(${contact.id}::uuid,${contact.active_order_id}::uuid,'in',${body},${event.messageId},${attachment ? JSON.stringify(attachment) : null}::jsonb)
      ON CONFLICT DO NOTHING`;
    if (!saved) return;
    await db.$executeRaw`UPDATE icecream.connect_contacts SET unread=unread+1,updated_at=clock_timestamp() WHERE id=${contact.id}::uuid`;
    if (contact.created) {
      await db.$executeRaw`INSERT INTO icecream.connect_events(partner_id,kind,entity_id) VALUES(${contact.partner_id}::uuid,'external_contact',${contact.id}::uuid)`;
    }

    const reply = (message: string, buttons?: Button[]) => append(db, contact.id, contact.active_order_id, message, "out", buttons);
    let auto = false;

    if (invite) {
      const project = await acceptInvite(db, contact, event, invite);
      if (project) {
        legacyPartnerId = contact.partner_id;
        await append(db, contact.id, contact.active_order_id,
          `${greeting(contact, settings)}\n\nПроект «${project}» открыт. Сюда специалист будет присылать файлы и версии, а вы сможете подтвердить результат кнопкой. Пишите в этот чат, если есть вопросы.`,
          "out", menu(contact, settings));
        notices.push({ contactId: contact.id, text: `Клиент принял приглашение в проект «${project}».` });
        auto = true;
      } else {
        await reply("Приглашение устарело или уже использовано. Напишите сюда, и специалист ответит.");
      }
    } else if (code) {
      const orderId = await linkRequest(db, contact, event, code);
      if (orderId) {
        legacyPartnerId = contact.partner_id;
        await reply(`${greeting(contact, settings)}\n\n${settings.autoReply || "Заявка получена. Специалист ответит здесь, в этом чате."}`, menu(contact, settings));
        notices.push({ contactId: contact.id, text: "Клиент открыл чат по заявке с витрины." });
        auto = true;
      } else {
        await reply("Ссылка из заявки устарела или уже использована. Просто напишите сюда, что нужно сделать, и специалист ответит.");
      }
    } else if (callback) {
      const orderId = await decision(db, contact.id, callback[2], callback[1] === "approve");
      if (!orderId) await reply("Эта кнопка больше не действует. Если нужно, напишите специалисту.");
      else if (callback[1] === "approve") notices.push({ contactId: contact.id, text: "Клиент подтвердил результат." });
      else {
        const [order] = await db.$queryRaw<{ title: string }[]>`SELECT title FROM icecream.connect_orders WHERE id=${orderId}::uuid`;
        await reply(`Понял, нужны правки в «${order?.title ?? "заказе"}». Напишите одним сообщением, что именно изменить: например, «вокал громче, убрать шипение на 0:45, припев короче». Можно приложить файл или ссылку.`);
        notices.push({ contactId: contact.id, text: "Клиент попросил изменения и сейчас опишет, что поправить." });
      }
    } else if (studio) {
      const order = await requestStudioRelease(contact.id, text);
      if (!order) await reply("Эта кнопка больше не действует. Если нужно, напишите специалисту.");
      else {
        await reply(`Готово! Заявка на выпуск «${order.title}» передана ${studioName(contact, settings)}. Студия напишет здесь, чтобы уточнить имя артиста, обложку и дату релиза.`);
        if (order.fresh) notices.push({ contactId: contact.id, text: `Клиент просит выпустить «${order.title}» через вас.` });
      }
    } else if (/^release_[\w-]{43}$/u.test(text)) {
      await reply(await confirmRelease(contact.id, text));
    } else if (command === "services" || command === "price") {
      await reply(await priceList(db, contact), menu(contact, settings).filter((button) => button.data !== "/services"));
    } else if (command === "order") {
      const [order] = await db.$queryRaw<{ title: string; status: string }[]>`
        SELECT title,status FROM icecream.connect_orders WHERE id=${contact.active_order_id}::uuid`;
      await reply(order ? `${order.title}: ${labels[order.status as keyof typeof labels] ?? order.status}` : "Активного заказа пока нет. Напишите, что нужно сделать.");
    } else if (command === "contact") {
      await reply("Специалист получил уведомление и ответит в этом чате.");
      notices.push({ contactId: contact.id, text: "Клиент просит связаться." });
    } else if (start || command === "help") {
      if (contact.created || command === "help" || !contact.last_auto_at) {
        await reply(greeting(contact, settings), menu(contact, settings));
        auto = true;
      }
    } else {
      if (contact.active_order_id) await extractLinks(db, contact.active_order_id, event.text, "Клиент");
      if (tooLarge) await reply(cloudWarning);
      const quiet = contact.last_auto_at && Date.now() - contact.last_auto_at.getTime() < AUTO_REPLY_GAP_MS;
      if (contact.created) {
        await reply(greeting(contact, settings), menu(contact, settings));
        auto = true;
      } else if (settings.awayMessage && !quiet && !changesFor && !(week.success ? inPartnerWeek(week.data) : withinHours(settings.workingHours))) {
        await reply(settings.awayMessage);
        auto = true;
      }
      if (changesFor) {
        await reply("Спасибо, передал специалисту. Он ответит здесь и пришлёт новую версию.");
        notices.push({ contactId: contact.id, text: `Правки в «${changesFor}»: ${event.text.slice(0, 300)}` });
      } else notices.push({ contactId: contact.id, text: `Новое сообщение: ${body.slice(0, 120)}` });
    }
    // Automatic replies at most once in a few hours, so two bots can never answer each other in a loop.
    if (auto) await db.$executeRaw`UPDATE icecream.connect_contacts SET last_auto_at=now() WHERE id=${contact.id}::uuid`;
  });

  if (legacyPartnerId && !demoMode(demo)) queueLegacySync(prisma, "PARTNER", legacyPartnerId);
  if (!contactId) return;
  for (const notice of notices) await notify(notice.contactId, randomUUID(), notice.text).catch(() => null);
  if (!demoMode(demo)) await drain(contactId).catch(() => null);
}
