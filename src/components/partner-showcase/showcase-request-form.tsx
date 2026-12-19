"use client";

import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import React, { useEffect, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import type { Channel } from "@/lib/connect/types";
import { channelNames, privacyPolicyPath } from "./channel-notice";

type ServiceOption = { slug: string; title: string };
type RequestLink = { url: string; code?: string };
type Step =
  | { kind: "details" }
  | { kind: "verify"; requestId: string; orderUrl?: string }
  | { kind: "success"; channel?: Channel; link?: RequestLink; orderUrl?: string };

const emptyFields = {
  name: "",
  channel: "",
  email: "",
  serviceSlug: "",
  description: "",
  desiredDate: "",
  budget: "",
  details: "",
  consent: false
};

type ApiResult = { error?: string; requestId?: string; confirmed?: boolean; link?: RequestLink; orderUrl?: string };

async function sendRequest(payload: unknown, fallbackError: string): Promise<ApiResult> {
  const response = await fetch("/api/public/partner-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => null) as ApiResult | null;
  if (!response.ok || !result) {
    throw new Error(typeof result?.error === "string" ? result.error : fallbackError);
  }
  return result;
}

export function ShowcaseRequestForm({
  partnerSlug,
  serviceSlug,
  channels = [],
  services = [],
  subject,
  beat
}: {
  partnerSlug: string;
  serviceSlug?: string;
  channels?: Channel[];
  services?: ServiceOption[];
  /**
   * What the client is buying, picked on the showcase (a beat and its licence). The form then asks only for a
   * name, a contact and an optional comment, and the request text starts with this line.
   */
  subject?: string;
  /** The beat and licence bought: the server records the order and returns its personal page. */
  beat?: { itemId: string; license: number };
}) {
  const [step, setStep] = useState<Step>({ kind: "details" });
  const [fields, setFields] = useState(emptyFields);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // With Telegram or VK picked the email is optional and no code is sent: the chat confirms the request.
  const [chosen, setChosen] = useState<Channel | "">("");
  const heading = useRef<HTMLHeadingElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (step.kind === "verify") codeInput.current?.focus();
    if (step.kind === "success") heading.current?.focus();
  }, [step.kind]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || step.kind === "success") return;
    const form = new FormData(event.currentTarget);
    const get = (name: string) => String(form.get(name) ?? "").trim();
    busy.current = true;
    setSubmitting(true);
    setError("");

    const fallbackError = step.kind === "verify"
      ? "Не удалось подтвердить заявку. Попробуйте ещё раз."
      : "Не удалось отправить код. Попробуйте ещё раз.";

    try {
      if (step.kind === "verify") {
        const channel = channels.find((value) => value === fields.channel);
        const response = await sendRequest({
          action: "confirm",
          channel,
          requestId: step.requestId,
          code: get("code")
        }, fallbackError);
        if (response.confirmed !== true) throw new Error(fallbackError);
        setFields(emptyFields);
        setStep({ kind: "success", channel, link: response.link, orderUrl: step.orderUrl });
        return;
      }

      const details = {
        name: get("name"),
        channel: get("channel"),
        email: get("email"),
        serviceSlug: serviceSlug || get("serviceSlug"),
        description: subject ? [subject, get("description")].filter(Boolean).join("\n\n") : get("description"),
        desiredDate: get("desiredDate"),
        budget: get("budget"),
        details: get("details"),
        consent: form.has("consent")
      };
      setFields(details);
      const chat = channels.find((value) => value === details.channel);
      const response = await sendRequest({
        action: "start",
        partnerSlug,
        serviceSlug: details.serviceSlug || undefined,
        name: details.name,
        email: details.email,
        channel: chat,
        description: details.description,
        desiredDate: details.desiredDate || undefined,
        budget: details.budget || undefined,
        details: details.details || undefined,
        consent: details.consent,
        website: get("website"),
        beat
      }, fallbackError);
      const orderUrl = typeof response.orderUrl === "string" ? response.orderUrl : undefined;
      if (typeof response.requestId !== "string" || !response.requestId) throw new Error(fallbackError);
      if (chat) {
        if (!response.link) throw new Error(fallbackError);
        setFields(emptyFields);
        setChosen("");
        setStep({ kind: "success", channel: chat, link: response.link, orderUrl });
        return;
      }
      setStep({ kind: "verify", requestId: response.requestId, orderUrl });
    } catch (reason) {
      setError(reason instanceof TypeError ? fallbackError : reason instanceof Error ? reason.message : fallbackError);
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  return (
    <section
      id="request"
      aria-labelledby="partner-request-title"
      className="scroll-mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6"
    >
      {step.kind === "success" ? (
        <div>
          <div className="flex items-center gap-2">
            <CheckCircle2 aria-hidden="true" size={23} className="shrink-0 text-emerald-300" />
            <h2 id="partner-request-title" ref={heading} tabIndex={-1} className="text-xl font-semibold">
              Заявка отправлена
            </h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {step.channel
              ? "Остался один шаг: откройте чат, и заявка сразу придёт партнёру."
              : "Партнёр получил заявку и сможет ответить на подтверждённый email."}
          </p>
          {step.orderUrl ? (
            <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.04] p-4 text-sm leading-relaxed">
              <p>
                Сохраните страницу заказа: на ней появятся файлы и PDF-лицензия, когда партнёр подтвердит оплату.
                Туда же можно написать, если вы оплатили, а файлы не пришли.
              </p>
              <a href={step.orderUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block font-semibold text-white underline underline-offset-4">
                Открыть страницу заказа
              </a>
            </div>
          ) : null}
          {step.channel && step.link ? (
            <div className="mt-4">
              <p className="text-sm leading-relaxed">
                {step.channel === "vk" ? (
                  <>Отправьте в сообщения сообщества одноразовый код <code className="select-all break-all font-bold">{step.link.code}</code>.</>
                ) : "Откройте Telegram и нажмите «Запустить» в чате с ботом."}{" "}
                На привязку заявки есть 15 минут. Не пересылайте ссылку или код другим людям.
              </p>
              <Button asChild size="lg" className="mt-4 rounded-xl bg-accent px-4 hover:bg-accent/90">
                <a href={step.link.url} target="_blank" rel="noreferrer">Перейти в {channelNames[step.channel]}</a>
              </Button>
            </div>
          ) : step.channel ? (
            <p className="mt-2 text-sm text-amber-200">Не удалось создать ссылку для чата. Отправьте заявку ещё раз.</p>
          ) : (
            <>
              <p className="mt-2 text-sm text-muted-foreground">Аккаунт понадобится только для работы над проектом по приглашению партнёра.</p>
              <Button asChild size="lg" className="mt-4 rounded-xl bg-accent px-4 hover:bg-accent/90">
                <Link href="/register">Зарегистрироваться</Link>
              </Button>
            </>
          )}
        </div>
      ) : (
        <>
          <h2 id="partner-request-title" className="text-2xl font-semibold">
            {step.kind === "verify" ? "Подтвердите email" : subject ? "Куда ответить" : "Оставить заявку"}
          </h2>
          {step.kind === "details" && subject ? (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Оставьте контакт: партнёр получит заявку и напишет вам сам. Регистрироваться не нужно, оплата — по договорённости с партнёром.
            </p>
          ) : null}
          <form onSubmit={submit} aria-busy={submitting} className="mt-5 space-y-4">
            <fieldset disabled={submitting} className="min-w-0 space-y-4">
              {step.kind === "verify" ? (
                <div>
                  <Label htmlFor="partner-request-code">Восьмизначный код</Label>
                  <p id="partner-request-email-hint" className="mb-3 break-words text-sm text-muted-foreground">
                    Отправили письмо на {fields.email}. Проверьте папку «Спам», если письма нет.
                  </p>
                  <Input
                    ref={codeInput}
                    id="partner-request-code"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    pattern="[0-9]{8}"
                    maxLength={8}
                    aria-describedby="partner-request-email-hint"
                    className="max-w-56 tracking-widest"
                  />
                </div>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="min-w-0">
                      <Label htmlFor="partner-request-name">{beat ? "Имя и фамилия — для лицензии" : "Имя"}</Label>
                      <Input id="partner-request-name" name="name" autoComplete="name" defaultValue={fields.name} required maxLength={120} />
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor="partner-request-email">Email{chosen ? " · необязательно" : ""}</Label>
                      <Input id="partner-request-email" name="email" type="email" autoComplete="email" defaultValue={fields.email} required={!chosen} maxLength={254} />
                    </div>
                  </div>
                  {channels.length ? (
                    <div>
                      <Label htmlFor="partner-request-channel">Как с вами связаться?</Label>
                      <Select
                        id="partner-request-channel"
                        name="channel"
                        defaultValue={fields.channel}
                        onChange={(event) => setChosen(channels.find((value) => value === event.target.value) ?? "")}
                        options={[
                          { label: "Email", value: "" },
                          ...channels.map((channel) => ({ label: channelNames[channel], value: channel }))
                        ]}
                      />
                      <p className="mt-2 text-sm text-muted-foreground">
                        {chosen
                          ? `Код на почту не нужен: после отправки откроется ${channelNames[chosen]}, нажмите там «${chosen === "vk" ? "Отправить код" : "Запустить"}».`
                          : "Ответ придёт на почту после подтверждения кодом. Или выберите мессенджер — тогда без кода."}
                      </p>
                    </div>
                  ) : null}
                  {!serviceSlug && !subject && services.length ? (
                    <div>
                      <Label htmlFor="partner-request-service">Услуга</Label>
                      <Select
                        id="partner-request-service"
                        name="serviceSlug"
                        defaultValue={fields.serviceSlug}
                        options={[
                          { label: "Без конкретной услуги", value: "" },
                          ...services.map(({ slug, title }) => ({ label: title, value: slug }))
                        ]}
                      />
                    </div>
                  ) : null}
                  <div>
                    <Label htmlFor="partner-request-description">{subject ? "Комментарий · необязательно" : "Описание задачи"}</Label>
                    {subject ? (
                      <Textarea id="partner-request-description" name="description" rows={2} maxLength={1500}
                        placeholder="Например, нужен трек-аут к пятнице" />
                    ) : (
                      <Textarea id="partner-request-description" name="description" rows={4} defaultValue={fields.description} required minLength={10} maxLength={2000} />
                    )}
                  </div>
                  {subject ? null : <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="min-w-0">
                      <Label htmlFor="partner-request-date">Желаемый срок</Label>
                      <Input id="partner-request-date" name="desiredDate" type="date" defaultValue={fields.desiredDate} />
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor="partner-request-budget">Ориентировочный бюджет</Label>
                      <Input id="partner-request-budget" name="budget" defaultValue={fields.budget} maxLength={80} />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="partner-request-details">Дополнительная информация</Label>
                    <Textarea id="partner-request-details" name="details" rows={2} defaultValue={fields.details} maxLength={1200} />
                  </div>
                  </>}
                  <div hidden aria-hidden="true">
                    <input type="text" name="website" tabIndex={-1} autoComplete="off" />
                  </div>
                  <div className="flex items-start gap-3 text-sm leading-relaxed text-white/75">
                    <input id="partner-request-consent" type="checkbox" name="consent" required defaultChecked={fields.consent} className="mt-1 size-4 shrink-0 accent-accent" />
                    <div>
                      <label htmlFor="partner-request-consent">Согласен на обработку данных для рассмотрения заявки.</label>{" "}
                      <a href={privacyPolicyPath} target="_blank" rel="noreferrer" className="text-white underline underline-offset-4">
                        Политика конфиденциальности
                      </a>
                    </div>
                  </div>
                  {beat ? (
                    <details className="text-sm leading-relaxed text-white/60">
                      <summary className="cursor-pointer text-white/75">
                        Отправляя заявку, вы принимаете <span className="underline underline-offset-4">порядок покупки бита</span>
                      </summary>
                      <ol className="mt-2 list-decimal space-y-1 pl-5">
                        <li>Продавец бита — партнёр. Договор заключается между вами и партнёром; ICECREAMMUSIC не является его стороной.</li>
                        <li>Оплата идёт партнёру напрямую, ICECREAMMUSIC платежи не принимает. Платите после того, как партнёр свяжется с вами, и сохраните чек.</li>
                        <li>Файлы и лицензия выдаются по личной ссылке после того, как партнёр подтвердит оплату: ссылка действует 7 дней, каждый файл можно скачать 5 раз.</li>
                        <li>Если через сутки после оплаты файлов нет, сообщите об этом на странице заказа. Мы напомним партнёру, а если он не ответит в течение 3 дней и оплата подтверждена, выдадим файлы сами.</li>
                      </ol>
                    </details>
                  ) : null}
                </>
              )}
            </fieldset>
            {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={submitting} size="lg" className="rounded-xl bg-accent px-4 hover:bg-accent/90">
                {step.kind === "verify"
                  ? submitting ? "Подтверждаем…" : "Подтвердить заявку"
                  : chosen
                    ? submitting ? "Отправляем…" : `Отправить и открыть ${channelNames[chosen]}`
                    : submitting ? "Отправляем код…" : "Получить код"}
              </Button>
              {step.kind === "verify" ? (
                <Button
                  type="button"
                  disabled={submitting}
                  variant="ghost"
                  size="lg"
                  className="rounded-xl px-4"
                  onClick={() => {
                    setError("");
                    setStep({ kind: "details" });
                  }}
                >
                  Изменить данные
                </Button>
              ) : null}
            </div>
          </form>
        </>
      )}
    </section>
  );
}
