import { promises as dns } from "node:dns";

import type { PrismaClient } from "@prisma/client";

import { PartnerPlatformError, readPartnerPlatformSettings, updatePartnerPlatformSettings, type PartnerPlatformDomain } from "@/lib/partner-platform";

/**
 * A partner's own domain, connected without us touching anything:
 * 1. the partner adds one DNS record (CNAME music.label.ru → partners.icecreammusic.net);
 * 2. «Проверить» (or the background re-check) sees the record point at us;
 * 3. we ask our proxy (Nginx Proxy Manager, its API) to add the host and get a Let's Encrypt
 *    certificate for it;
 * 4. the domain goes live: the middleware and the server read active domains from the database.
 * Without NPM_API_* settings step 3 is left to the admin (one button in /admin/partners/api).
 */

export const PARTNER_DOMAIN_TARGET = process.env.PARTNER_DOMAIN_TARGET?.trim() || "partners.icecreammusic.net";

type Resolver = { cname: (host: string) => Promise<string[]>; a: (host: string) => Promise<string[]> };
const systemResolver: Resolver = {
  cname: (host) => dns.resolveCname(host),
  a: (host) => dns.resolve4(host)
};

/** The host points at us: a CNAME to our target, or the same A records as our target. */
export async function partnerDomainPointsToUs(host: string, resolver: Resolver = systemResolver): Promise<{ ok: boolean; found: string }> {
  const cnames = await resolver.cname(host).catch(() => [] as string[]);
  const ours = (name: string) => {
    const clean = name.toLowerCase().replace(/\.$/u, "");
    return clean === PARTNER_DOMAIN_TARGET || clean.endsWith(".icecreammusic.net") || clean === "icecreammusic.net";
  };
  if (cnames.some(ours)) return { ok: true, found: cnames.join(", ") };
  const [theirs, target] = await Promise.all([resolver.a(host).catch(() => [] as string[]), resolver.a(PARTNER_DOMAIN_TARGET).catch(() => [] as string[])]);
  if (theirs.length && target.length && theirs.every((ip) => target.includes(ip))) return { ok: true, found: theirs.join(", ") };
  return { ok: false, found: cnames[0] ?? theirs.join(", ") };
}

// ---------- Nginx Proxy Manager ----------

type ProxyConfig = { url: string; email: string; password: string; forwardHost: string; forwardPort: number; certEmail: string };

function proxyConfig(): ProxyConfig | null {
  const url = process.env.NPM_API_URL?.trim();
  const email = process.env.NPM_API_EMAIL?.trim();
  const password = process.env.NPM_API_PASSWORD?.trim();
  if (!url || !email || !password) return null;
  return {
    url: url.replace(/\/+$/u, ""),
    email,
    password,
    forwardHost: process.env.NPM_FORWARD_HOST?.trim() || "icecream_frontend_new",
    forwardPort: Number(process.env.NPM_FORWARD_PORT) || 3000,
    certEmail: process.env.NPM_CERT_EMAIL?.trim() || email
  };
}

export function isProxyAutomationConfigured(): boolean {
  return proxyConfig() !== null;
}

type Fetch = typeof fetch;

async function npm(config: ProxyConfig, fetcher: Fetch, path: string, init: { method?: string; token?: string; body?: unknown } = {}) {
  const response = await fetcher(`${config.url}${path}`, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    // Getting a certificate takes Let's Encrypt up to a minute.
    signal: AbortSignal.timeout(120_000)
  });
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | Array<Record<string, unknown>> | null;
  if (!response.ok) {
    const message = json && !Array.isArray(json) ? String((json.error as { message?: unknown } | undefined)?.message ?? "") : "";
    throw new Error(`npm ${path} ${response.status} ${message}`.trim());
  }
  return json;
}

/** Adds the host to our proxy with its own certificate (once: an existing host is left as it is). */
export async function addPartnerDomainToProxy(host: string, fetcher: Fetch = fetch): Promise<"added" | "exists"> {
  const config = proxyConfig();
  if (!config) throw new Error("proxy automation is not configured");
  const token = (await npm(config, fetcher, "/api/tokens", { method: "POST", body: { identity: config.email, secret: config.password } })) as { token?: string };
  if (!token?.token) throw new Error("npm: no token");
  const hosts = ((await npm(config, fetcher, "/api/nginx/proxy-hosts", { token: token.token })) ?? []) as Array<{ domain_names?: string[] }>;
  if (hosts.some((row) => row.domain_names?.includes(host))) return "exists";
  await npm(config, fetcher, "/api/nginx/proxy-hosts", {
    method: "POST",
    token: token.token,
    body: {
      domain_names: [host],
      forward_scheme: "http",
      forward_host: config.forwardHost,
      forward_port: config.forwardPort,
      access_list_id: 0,
      certificate_id: "new",
      ssl_forced: true,
      http2_support: true,
      hsts_enabled: false,
      hsts_subdomains: false,
      caching_enabled: false,
      block_exploits: true,
      allow_websocket_upgrade: true,
      advanced_config: "",
      locations: [],
      meta: { letsencrypt_agree: true, letsencrypt_email: config.certEmail, dns_challenge: false }
    }
  });
  return "added";
}

export interface DomainCheckResult {
  domain: PartnerPlatformDomain | null;
  /** What the partner sees next to the button. */
  message: string;
}

/**
 * «Проверить»: DNS → proxy and certificate → live. Safe to repeat: a live domain stays live,
 * an existing proxy host is not added twice.
 */
export async function checkAndConnectPartnerDomain(
  prisma: PrismaClient,
  params: { partnerId: string; userId: string | null; now?: Date },
  deps: { resolver?: Resolver; fetcher?: Fetch } = {}
): Promise<DomainCheckResult> {
  const settings = await readPartnerPlatformSettings(prisma, params.partnerId);
  const domain = settings.domain;
  if (!domain) throw new PartnerPlatformError("Сначала впишите домен.");
  if (domain.status === "active") return { domain, message: "Домен подключён." };

  const now = (params.now ?? new Date()).toISOString();
  const save = async (patch: Partial<PartnerPlatformDomain>) => {
    const next = await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) =>
      current.domain?.host === domain.host ? { ...current, domain: { ...current.domain, ...patch, checkedAt: now } } : current
    );
    return next.domain;
  };

  const pointed = await partnerDomainPointsToUs(domain.host, deps.resolver);
  if (!pointed.ok) {
    const error = pointed.found
      ? `Запись ведёт не к нам (${pointed.found}). Нужна CNAME на ${PARTNER_DOMAIN_TARGET}.`
      : `Записи пока не видно. Добавьте CNAME ${domain.host} → ${PARTNER_DOMAIN_TARGET}; обновление DNS занимает от 5 минут до нескольких часов.`;
    return { domain: await save({ checkError: error }), message: error };
  }
  if (!isProxyAutomationConfigured()) {
    const error = "Запись найдена. Подключаем сертификат — обычно это занимает до часа, мы пришлём уведомление.";
    return { domain: await save({ checkError: error }), message: error };
  }
  try {
    await addPartnerDomainToProxy(domain.host, deps.fetcher);
  } catch (error) {
    console.error("[partner-domain] proxy set-up failed", { partnerId: params.partnerId, host: domain.host, error });
    const message = "Запись найдена, но сертификат пока не выпустился. Попробуйте через 10 минут.";
    return { domain: await save({ checkError: message }), message };
  }
  return { domain: await save({ status: "active", checkError: null }), message: "Готово: кабинет открывается на вашем домене." };
}

/** Every live custom domain → partner slug (read by the middleware through /api/public/partner-domains). */
export async function listActivePartnerDomains(prisma: PrismaClient): Promise<Record<string, string>> {
  const rows = await prisma.$queryRawUnsafe<Array<{ host: string | null; slug: string }>>(
    `SELECT s.value_json->'domain'->>'host' AS host, a.slug
       FROM icecream.platform_settings s
       JOIN icecream.partner_accounts a ON a.id::text = substring(s.key from 18)
      WHERE s.key LIKE 'partner_platform:%' AND s.value_json->'domain'->>'status' = 'active' AND a.status = 'active'`
  );
  return Object.fromEntries(rows.filter((row) => row.host).map((row) => [row.host!.toLowerCase(), row.slug]));
}
