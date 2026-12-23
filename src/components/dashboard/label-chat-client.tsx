"use client";

import { ChatThread } from "@/components/dashboard/partner-platform-chat-ui";

/** The artist's side of the chat: the label's name and logo on top, the thread below. */
export function LabelChatClient({ brandName, logoUrl, accentColor, replyTo }: { brandName: string; logoUrl: string | null; accentColor: string; replyTo: string | null }) {
  return (
    <div className="mx-auto grid max-w-[860px] gap-4 pb-10">
      <div className="flex items-center gap-3">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" className="h-11 w-11 rounded-2xl object-cover" />
        ) : (
          <span className="grid h-11 w-11 place-items-center rounded-2xl text-[18px] font-bold text-white" style={{ background: accentColor }}>{brandName.slice(0, 1).toUpperCase()}</span>
        )}
        <div className="min-w-0">
          <h1 className="text-[24px] font-semibold text-white">Чат с {brandName}</h1>
          <p className="text-[13px] text-white/50">Вопросы по релизам, договору и выплатам. Ответ придёт сюда и на почту.</p>
        </div>
      </div>
      <section className="rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-4 sm:p-5">
        <ChatThread
          url="/api/label/chat"
          side="artist"
          postUrl="/api/label/chat"
          postBody={(text) => ({ text })}
          otherName={brandName}
          emptyText={`Напишите ${brandName} — например, про сроки релиза или выплату.`}
        />
      </section>
      {replyTo ? <p className="text-[12.5px] text-white/40">Если удобнее почтой: {replyTo}</p> : null}
    </div>
  );
}
