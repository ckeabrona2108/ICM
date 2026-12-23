import { createHash, randomInt, randomUUID } from "node:crypto";

import {
  checkYooKassaShopCredentials,
  createYooKassaPayment,
  getYooKassaPayment,
  isConfirmedYooKassaPayment
} from "@/lib/yookassa";

/**
 * The cashiers a label can connect. Each one is used only with the label's own keys: artists pay
 * the label directly. We create the payment and later ask that cashier whether it is paid.
 */
export type OnlineCashier = "yookassa" | "tbank" | "robokassa";

export interface CashierKeys {
  /** yookassa shopId, tbank TerminalKey, robokassa MerchantLogin. */
  login: string;
  /** yookassa secret key, tbank password, robokassa password #1. */
  secret: string;
  /** robokassa password #2. */
  secret2: string | null;
}

export interface CreatedCashierPayment {
  providerPaymentId: string;
  confirmationUrl: string;
}

export interface CashierPaymentState {
  paid: boolean;
  amountRub: number | null;
  /** Our own marks inside the payment, where the cashier keeps them (yookassa metadata, tbank order id). */
  ref: string | null;
  releaseId: string | null;
  partnerId: string | null;
}

export interface CashierProvider {
  check(keys: CashierKeys): Promise<boolean>;
  create(params: {
    keys: CashierKeys;
    amountRub: number;
    description: string;
    returnUrl: string;
    notificationUrl: string;
    email: string | null;
    ref: string;
    releaseId: string;
    partnerId: string;
    purpose: string;
  }): Promise<CreatedCashierPayment>;
  state(params: { keys: CashierKeys; providerPaymentId: string }): Promise<CashierPaymentState>;
}

export const CASHIER_LABEL: Record<OnlineCashier | "manual", string> = {
  yookassa: "ЮKassa",
  tbank: "Т-Касса (Т-Банк)",
  robokassa: "Robokassa",
  manual: "Свои реквизиты — любой банк или ссылка на оплату"
};

// ---------- ЮKassa ----------

const yookassa: CashierProvider = {
  check: (keys) => checkYooKassaShopCredentials({ shopId: keys.login, secretKey: keys.secret }),
  async create(params) {
    const credentials = { shopId: params.keys.login, secretKey: params.keys.secret };
    const base = {
      credentials,
      amountRub: params.amountRub,
      description: params.description,
      returnUrl: params.returnUrl,
      idempotenceKey: params.ref,
      metadata: { purpose: params.purpose, partnerId: params.partnerId, releaseId: params.releaseId, ref: params.ref }
    };
    // A shop with 54-FZ receipts needs the payer's email; a shop without them may refuse a receipt.
    // Try with the email first and fall back to a plain payment.
    let payment;
    try {
      payment = await createYooKassaPayment({ ...base, customerEmail: params.email });
    } catch (error) {
      if (!params.email) throw error;
      payment = await createYooKassaPayment({ ...base, idempotenceKey: `${params.ref}-n`, customerEmail: null });
    }
    if (!payment.confirmationUrl) throw new Error("yookassa: no confirmation url");
    return { providerPaymentId: payment.providerPaymentId, confirmationUrl: payment.confirmationUrl };
  },
  async state(params) {
    const details = await getYooKassaPayment(params.providerPaymentId, { shopId: params.keys.login, secretKey: params.keys.secret });
    return {
      paid: isConfirmedYooKassaPayment(details),
      amountRub: details.amountRub,
      ref: details.metadata.ref ?? null,
      releaseId: details.metadata.releaseId ?? null,
      partnerId: details.metadata.partnerId ?? null
    };
  }
};

// ---------- Т-Касса (Т-Банк, ex Tinkoff) ----------

const TBANK_API = "https://securepay.tinkoff.ru/v2";

/** Token: SHA-256 of the root scalar values plus Password, sorted by key name. */
export function tbankToken(params: Record<string, unknown>, password: string): string {
  const flat: Record<string, string> = { Password: password };
  for (const [key, value] of Object.entries(params)) {
    if (key === "Token" || value === null || value === undefined || typeof value === "object") continue;
    flat[key] = String(value);
  }
  const joined = Object.keys(flat)
    .sort()
    .map((key) => flat[key])
    .join("");
  return createHash("sha256").update(joined).digest("hex");
}

async function tbankCall(method: string, keys: CashierKeys, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const payload = { TerminalKey: keys.login, ...body };
  const response = await fetch(`${TBANK_API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, Token: tbankToken(payload, keys.secret) }),
    signal: AbortSignal.timeout(15_000)
  });
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!json) throw new Error(`tbank ${method}: bad answer ${response.status}`);
  return json;
}

const tbank: CashierProvider = {
  async check(keys) {
    // A 1 ₽ order that nobody pays, cancelled right away: proves the terminal and the password.
    const init = await tbankCall("Init", keys, { Amount: 100, OrderId: `check-${randomUUID()}`, Description: "Проверка подключения" }).catch(() => null);
    if (!init || init.Success !== true || !init.PaymentId) return false;
    await tbankCall("Cancel", keys, { PaymentId: String(init.PaymentId) }).catch(() => null);
    return true;
  },
  async create(params) {
    const init = await tbankCall("Init", params.keys, {
      Amount: Math.round(params.amountRub * 100),
      OrderId: params.ref,
      Description: params.description.slice(0, 140),
      SuccessURL: params.returnUrl,
      FailURL: params.returnUrl,
      NotificationURL: params.notificationUrl,
      ...(params.email ? { DATA: { Email: params.email } } : {})
    });
    if (init.Success !== true || typeof init.PaymentURL !== "string" || !init.PaymentId) {
      throw new Error(`tbank Init failed: ${String(init.ErrorCode ?? "")} ${String(init.Message ?? "")}`);
    }
    return { providerPaymentId: String(init.PaymentId), confirmationUrl: init.PaymentURL };
  },
  async state(params) {
    const state = await tbankCall("GetState", params.keys, { PaymentId: params.providerPaymentId });
    if (state.Success !== true) throw new Error(`tbank GetState failed: ${String(state.ErrorCode ?? "")}`);
    return {
      paid: state.Status === "CONFIRMED",
      amountRub: typeof state.Amount === "number" ? state.Amount / 100 : null,
      ref: typeof state.OrderId === "string" ? state.OrderId : null,
      releaseId: null,
      partnerId: null
    };
  }
};

/** Т-Касса notification: the token proves it came from the label's terminal. */
export function verifyTbankNotification(body: Record<string, unknown>, password: string): boolean {
  return typeof body.Token === "string" && body.Token === tbankToken(body, password);
}

// ---------- Robokassa ----------

const ROBOKASSA_PAY = "https://auth.robokassa.ru/Merchant/Index.aspx";
const ROBOKASSA_STATE = "https://auth.robokassa.ru/Merchant/WebService/Service.asmx/OpStateExt";
const md5 = (value: string) => createHash("md5").update(value).digest("hex");

/** Signature of a Result URL notification: md5(OutSum:InvId:Password2[:Shp_…]). */
export function robokassaResultSignature(params: { outSum: string; invId: string; password2: string; shp: Record<string, string> }): string {
  const shp = Object.keys(params.shp)
    .sort()
    .map((key) => `${key}=${params.shp[key]}`);
  return md5([params.outSum, params.invId, params.password2, ...shp].join(":"));
}

function xmlValue(xml: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>([^<]*)</${tag}>`, "u").exec(xml);
  return match ? match[1] : null;
}

const robokassa: CashierProvider = {
  async check(keys) {
    if (!keys.secret2) return false;
    // A random invoice: code 3 ("not found") means the login and password #2 are right.
    const invoice = String(randomInt(900_000_000, 999_999_999));
    const url = `${ROBOKASSA_STATE}?MerchantLogin=${encodeURIComponent(keys.login)}&InvoiceID=${invoice}&Signature=${md5(`${keys.login}:${invoice}:${keys.secret2}`)}`;
    const xml = await fetch(url, { signal: AbortSignal.timeout(15_000) }).then((r) => r.text()).catch(() => "");
    return xmlValue(xml, "Code") === "3";
  },
  async create(params) {
    const invId = String(randomInt(100_000_000, 2_000_000_000));
    const outSum = params.amountRub.toFixed(2);
    const shp = { Shp_ref: params.ref };
    const signature = md5([params.keys.login, outSum, invId, params.keys.secret, `Shp_ref=${params.ref}`].join(":"));
    const query = new URLSearchParams({
      MerchantLogin: params.keys.login,
      OutSum: outSum,
      InvId: invId,
      Description: params.description.slice(0, 100),
      SignatureValue: signature,
      Culture: "ru",
      ...shp,
      ...(params.email ? { Email: params.email } : {})
    });
    return { providerPaymentId: invId, confirmationUrl: `${ROBOKASSA_PAY}?${query.toString()}` };
  },
  async state(params) {
    if (!params.keys.secret2) throw new Error("robokassa: no password #2");
    const invoice = params.providerPaymentId;
    const url = `${ROBOKASSA_STATE}?MerchantLogin=${encodeURIComponent(params.keys.login)}&InvoiceID=${encodeURIComponent(invoice)}&Signature=${md5(`${params.keys.login}:${invoice}:${params.keys.secret2}`)}`;
    const xml = await fetch(url, { signal: AbortSignal.timeout(15_000) }).then((r) => r.text());
    const resultCode = xmlValue(xml, "Code");
    const stateBlock = /<State>([\s\S]*?)<\/State>/u.exec(xml)?.[1] ?? "";
    const stateCode = xmlValue(stateBlock, "Code");
    const sum = xmlValue(xml, "OutSum") ?? xmlValue(xml, "IncSum");
    return {
      paid: resultCode === "0" && stateCode === "100",
      amountRub: sum ? Number(sum.replace(",", ".")) : null,
      ref: null,
      releaseId: null,
      partnerId: null
    };
  }
};

export const CASHIER_PROVIDERS: Record<OnlineCashier, CashierProvider> = { yookassa, tbank, robokassa };
