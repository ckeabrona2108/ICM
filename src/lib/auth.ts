import { randomUUID } from "node:crypto";

import type { NextAuthOptions } from "next-auth";
import { decode, type JWTDecodeParams } from "next-auth/jwt";
import { cookies } from "next/headers";
import CredentialsProvider from "next-auth/providers/credentials";
import {
  isSharedSessionCookieEnabled,
  resolveAuthRedirect,
  SHARED_SESSION_COOKIE,
  SHARED_SESSION_COOKIE_OPTIONS
} from "@/lib/shared-session-cookie";
import type { OAuthConfig, Provider } from "next-auth/providers/index";
import YandexProvider from "next-auth/providers/yandex";
import { z } from "zod";

import { checkAdminLoginCode, isAdminLoginCodeRequired, sendAdminLoginCode } from "@/lib/admin-login-code";
import { isActiveModerator } from "@/lib/moderator-access";
import { verifyPassword } from "@/lib/password";
import { isSignInEnded } from "@/lib/sign-in-revocation";
import { findLegacyUsersForLogin, isMissingCanonicalUserTable } from "@/lib/legacy-user-store";
import { prisma } from "@/lib/prisma";
import { isAnyPrismaColumnMissingError } from "@/lib/prisma-errors";
import { resolveNextAuthSecret } from "@/lib/auth-secret";
import { consumeRateLimit, getRequestIp } from "@/lib/rate-limit";
import { normalizeNextImageSrc } from "@/lib/image-src";
import { decodeOAuthLinkIntent, OAUTH_LINK_COOKIE } from "@/lib/oauth-link-intent";
import {
  isOAuthProvider,
  linkOAuthIdentity,
  readOAuthEnv,
  resolveOAuthUser,
  type OAuthProviderId
} from "@/lib/oauth-login";
import { getTelegramLoginConfig, verifyTelegramLogin, type TelegramLoginConfig } from "@/lib/telegram-login";
import { getTelegramAppBotConfig, verifyTelegramInitData, type TelegramAppBotConfig } from "@/lib/telegram-mini-app";
import { markTelegramMessagesReachable } from "@/lib/telegram-notification-channel";
import { exchangeVkIdCode, fetchVkIdUserInfo, getVkIdClientId, type VkIdUserInfo } from "@/lib/vk-id";

const nextAuthSecret = resolveNextAuthSecret();
const sessionMaxAgeSeconds = Number(process.env.NEXTAUTH_SESSION_MAX_AGE ?? 60 * 60 * 24 * 30);
const maxSessionEmailLength = 254;
const maxSessionNameLength = 160;
const maxSessionImageLength = 2_048;

const loginSchema = z.object({
  email: z.string().trim().min(1),
  password: z.string().min(4),
  /** The code from the letter: the second step of an admin's sign-in. */
  code: z.string().max(32).optional()
});

function normalizeLoginIdentifier(value: string) {
  return value.trim().toLowerCase();
}

function limitSessionText(value: string | null | undefined, maxLength: number) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function resolveSessionImage(value: string | null | undefined) {
  if (value?.trim().startsWith("data:")) return null;
  return limitSessionText(normalizeNextImageSrc(value), maxSessionImageLength);
}

function shouldUseLegacyUserStore(error: unknown) {
  return (
    isMissingCanonicalUserTable(error) ||
    isAnyPrismaColumnMissingError(error, [
      "user.password",
      "password",
      "user.avatar",
      "avatar",
      "user.isAdmin",
      "isAdmin"
    ])
  );
}

const adminEmails = new Set(
  (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
);

export const isAdminEmail = (email: string) => adminEmails.has(email.toLowerCase());

function resolveUserRole(params: { email: string; isAdmin: boolean | null | undefined }) {
  if (params.isAdmin || adminEmails.has(params.email.toLowerCase())) return "ADMIN" as const;
  return "USER" as const;
}

function toSessionUser(user: {
  id: string;
  email: string;
  name: string | null;
  avatar: string | null;
  isAdmin: boolean | null | undefined;
}) {
  return {
    id: user.id,
    // JWT sessions are stored in cookies. Bound these optional profile fields so
    // malformed legacy data can never make every request exceed header limits.
    email: limitSessionText(user.email, maxSessionEmailLength) ?? user.email,
    name: limitSessionText(user.name, maxSessionNameLength) ?? "",
    image: resolveSessionImage(user.avatar),
    role: resolveUserRole({ email: user.email, isAdmin: user.isAdmin })
  };
}

const LOGIN_IP_LIMIT = 30;
const LOGIN_WINDOW_MS = 15 * 60_000;

/** Caps password attempts per client IP, so one source cannot spray passwords across many accounts. */
export function consumeLoginIpAttempt(ip: string | null | undefined, now = Date.now()) {
  if (!ip || ip === "unknown") return true;
  return consumeRateLimit({ key: `auth:login-ip:${ip}`, limit: LOGIN_IP_LIMIT, windowMs: LOGIN_WINDOW_MS }, now).allowed;
}

export function readLoginRequestIp(req: { headers?: unknown } | null | undefined) {
  const headers = req?.headers;
  if (!headers || typeof headers !== "object") return null;
  const source = headers instanceof Headers
    ? headers
    : new Headers(Object.entries(headers as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  return getRequestIp(new Request("http://localhost/", { headers: source }));
}

async function confirmAdminLogin(admin: { id: string; email: string }, code: string | undefined): Promise<string | null> {
  try {
    return code?.trim() ? await checkAdminLoginCode(prisma, { adminId: admin.id, code }) : await sendAdminLoginCode(prisma, admin);
  } catch (error) {
    console.error("[admin-login] code check failed", error);
    return "AdminCodeMail";
  }
}

export async function authorizeUserCredentials(credentials: unknown, options: { ip?: string | null } = {}) {
  const parsed = loginSchema.safeParse(credentials);
  if (!parsed.success) return null;
  if (!consumeLoginIpAttempt(options.ip)) return null;

  const identifier = normalizeLoginIdentifier(parsed.data.email);
  const rateLimit = consumeRateLimit({
    // The step with a code has its own count, or an admin's sign-in would use up two attempts at a time.
    key: parsed.data.code?.trim() ? `auth:login-code:${identifier}` : `auth:login:${identifier}`,
    limit: 10,
    windowMs: LOGIN_WINDOW_MS
  });
  if (!rateLimit.allowed) return null;

  const users = await prisma.user.findMany({
    where: {
      OR: [
        { email: { equals: identifier, mode: "insensitive" } },
        { name: { equals: parsed.data.email.trim(), mode: "insensitive" } }
      ]
    },
    select: {
      id: true,
      email: true,
      name: true,
      password: true,
      avatar: true,
      isAdmin: true
    },
    take: 2,
    orderBy: {
      id: "asc"
    }
  }).catch(async (error) => {
    // Some deployed databases still use the legacy User table. A missing optional
    // column must not turn a valid login into a 500 response.
    if (!shouldUseLegacyUserStore(error)) throw error;
    const legacyUsers = await findLegacyUsersForLogin(prisma, parsed.data.email);
    return legacyUsers.map((user) => ({
      id: user.id,
      email: user.email,
      name: user.name,
      password: user.password,
      avatar: user.avatar,
      isAdmin: user.role === "ADMIN"
    }));
  });

  if (users.length !== 1) {
    if (users.length > 1) {
      console.error("[auth] ambiguous identifier match during login", { identifier });
    }
    return null;
  }

  const user = users[0];
  if (!user?.password) return null;

  const isPasswordValid = await verifyPassword(parsed.data.password, user.password);
  if (!isPasswordValid) return null;

  const sessionUser = toSessionUser(user);
  if (sessionUser.role === "ADMIN" && isAdminLoginCodeRequired()) {
    // A thrown code reaches the login page as `result.error`; only a right code goes further.
    const refusal = await confirmAdminLogin({ id: user.id, email: user.email }, parsed.data.code);
    if (refusal) throw new Error(refusal);
  }
  // Only a password sign-in opens the moderation sections, as with admins.
  if (sessionUser.role === "USER" && (await isActiveModerator(prisma, user.id))) {
    return { ...sessionUser, role: "MODERATOR" as const };
  }
  return sessionUser;
}

// VK ID is OAuth 2.1 with PKCE and wants the device_id from the callback in the token
// request, which the stock VK provider (old oauth.vk.com) cannot send.
type VkIdProfile = Omit<VkIdUserInfo, "email"> & { email?: string };

function VkIdProvider(clientId: string): OAuthConfig<VkIdProfile> {
  return {
    id: "vk",
    name: "VK ID",
    type: "oauth",
    clientId,
    client: { token_endpoint_auth_method: "none" },
    checks: ["pkce", "state"],
    authorization: { url: "https://id.vk.ru/authorize", params: { scope: "email" } },
    token: {
      url: "https://id.vk.ru/oauth2/auth",
      async request({ params, checks, provider }) {
        const { accessToken } = await exchangeVkIdCode({
          clientId,
          code: params.code ?? "",
          codeVerifier: checks.code_verifier ?? "",
          deviceId: typeof params.device_id === "string" ? params.device_id : "",
          redirectUri: provider.callbackUrl,
          state: params.state ?? ""
        });
        return { tokens: { access_token: accessToken, token_type: "bearer" } };
      }
    },
    userinfo: {
      url: "https://id.vk.ru/oauth2/user_info",
      async request({ tokens }) {
        const info = await fetchVkIdUserInfo({ clientId, accessToken: tokens.access_token ?? "" });
        return { ...info, email: info.email ?? undefined };
      }
    },
    profile(profile) {
      return { id: profile.vkUserId, name: profile.name, email: profile.email ?? null, image: null };
    }
  };
}

// Telegram signs the widget fields with the bot token, so the check is local (see
// telegram-login.ts). Failures carry the error code back to /login?error=<code>.
export async function authorizeTelegramLogin(payload: unknown, config: TelegramLoginConfig) {
  const check = verifyTelegramLogin(payload, config.botToken);
  if (!check.ok) throw new Error("TelegramLoginInvalid");

  const rateLimit = consumeRateLimit({ key: `auth:telegram:${check.telegramUserId}`, limit: 10, windowMs: 15 * 60_000 });
  if (!rateLimit.allowed) throw new Error("TelegramLoginInvalid");

  const resolution = await resolveOAuthUser(
    { provider: "telegram", providerAccountId: check.telegramUserId, email: null, name: check.name },
    { isAdminEmail }
  );
  if (!resolution.ok) throw new Error(resolution.error);
  // The widget asked for permission to write, so the bot may message the artist again.
  await markTelegramMessagesReachable(prisma, check.telegramUserId);
  return toSessionUser(resolution.user);
}

function TelegramProvider(config: TelegramLoginConfig): Provider {
  return CredentialsProvider({
    id: "telegram",
    name: "Telegram",
    credentials: { payload: { label: "Telegram", type: "text" } },
    async authorize(credentials) {
      return authorizeTelegramLogin(credentials?.payload, config);
    }
  });
}

// The cabinet opened inside Telegram (Mini App): Telegram signs the launch data with the cabinet
// bot's token, the check is local (telegram-mini-app.ts). The Telegram account is the same
// "telegram" link as the Login Widget, so a cabinet that linked Telegram opens itself.
export async function authorizeTelegramMiniApp(initData: unknown, config: TelegramAppBotConfig) {
  const check = verifyTelegramInitData(initData, config.botToken);
  if (!check.ok) throw new Error("TelegramLoginInvalid");

  const rateLimit = consumeRateLimit({ key: `auth:telegram:${check.telegramUserId}`, limit: 20, windowMs: 15 * 60_000 });
  if (!rateLimit.allowed) throw new Error("TelegramLoginInvalid");

  const resolution = await resolveOAuthUser(
    { provider: "telegram", providerAccountId: check.telegramUserId, email: null, name: check.name },
    { isAdminEmail }
  );
  if (!resolution.ok) throw new Error(resolution.error);
  return toSessionUser(resolution.user);
}

function TelegramMiniAppProvider(config: TelegramAppBotConfig): Provider {
  return CredentialsProvider({
    id: "telegram-miniapp",
    name: "Telegram Mini App",
    credentials: { initData: { label: "Telegram", type: "text" } },
    async authorize(credentials) {
      return authorizeTelegramMiniApp(credentials?.initData, config);
    }
  });
}

const SESSION_COOKIES = [SHARED_SESSION_COOKIE, "__Secure-next-auth.session-token", "next-auth.session-token"];

/**
 * Reads the session cookie and drops it when the sign-in is over: the password was changed or reset,
 * "sign out on all devices" was pressed, or the account is gone. Runs on every request.
 */
export async function decodeLiveSession(params: JWTDecodeParams) {
  const token = await decode(params);
  if (!token?.sub) return token;
  const isStaff = token.role === "ADMIN" || token.role === "MODERATOR";
  // Staff sign-ins from before this check carry no time: they sign in once more.
  if (isStaff && !token.signedInAt) return null;
  try {
    const [user, ended] = await Promise.all([
      prisma.user.findUnique({ where: { id: token.sub }, select: { email: true, isAdmin: true } }),
      isSignInEnded(prisma, { userId: token.sub, signedInAt: token.signedInAt, signInId: token.signInId })
    ]);
    if (ended || !user) return null;
    if (token.role === "ADMIN") {
      token.email = user.email;
      if (!user.isAdmin && !isAdminEmail(user.email)) token.role = "USER";
    }
  } catch (error) {
    // Refusing here would erase everybody's cookie on a short database break.
    console.error("[auth] sign-in check failed", error);
  }
  return token;
}

// Reads the "connect this provider to my cabinet" intent set by /api/user/linked-accounts/link.
// It only counts while the same cabinet is still signed in in this browser.
async function readOAuthLinkIntent(provider: OAuthProviderId): Promise<{ userId: string } | "invalid" | null> {
  let store: ReturnType<typeof cookies>;
  try {
    store = cookies();
  } catch {
    return null;
  }
  const raw = store.get(OAUTH_LINK_COOKIE)?.value;
  if (!raw) return null;
  try {
    store.delete(OAUTH_LINK_COOKIE);
  } catch {
    // The cookie expires on its own within minutes.
  }
  if (!nextAuthSecret) return "invalid";
  const intent = decodeOAuthLinkIntent(raw, nextAuthSecret);
  if (!intent || intent.provider !== provider) return "invalid";

  const sessionToken = SESSION_COOKIES.map((name) => store.get(name)?.value).find(Boolean);
  const session = sessionToken ? await decodeLiveSession({ token: sessionToken, secret: nextAuthSecret }).catch(() => null) : null;
  return session?.sub === intent.userId ? { userId: intent.userId } : "invalid";
}

function buildOAuthProviders(): Provider[] {
  const providers: Provider[] = [];
  const yandexId = readOAuthEnv("AUTH_YANDEX_ID");
  const yandexSecret = readOAuthEnv("AUTH_YANDEX_SECRET");
  if (yandexId && yandexSecret) {
    providers.push(YandexProvider({ clientId: yandexId, clientSecret: yandexSecret }));
  }
  const vkClientId = getVkIdClientId();
  if (vkClientId) providers.push(VkIdProvider(vkClientId));
  const telegram = getTelegramLoginConfig();
  if (telegram) providers.push(TelegramProvider(telegram));
  const telegramApp = getTelegramAppBotConfig();
  if (telegramApp) providers.push(TelegramMiniAppProvider(telegramApp));
  return providers;
}

export const authOptions: NextAuthOptions = {
  secret: nextAuthSecret,
  session: {
    strategy: "jwt",
    maxAge: sessionMaxAgeSeconds,
    updateAge: 60 * 60 * 24
  },
  jwt: {
    maxAge: sessionMaxAgeSeconds,
    decode: decodeLiveSession
  },
  pages: {
    signIn: "/login",
    error: "/login"
  },
  // On production one session covers www, the bare domain and partner subdomains.
  ...(isSharedSessionCookieEnabled()
    ? { cookies: { sessionToken: { name: SHARED_SESSION_COOKIE, options: SHARED_SESSION_COOKIE_OPTIONS } } }
    : {}),
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        code: { label: "Code", type: "text" }
      },
      async authorize(credentials, req) {
        return authorizeUserCredentials(credentials, { ip: readLoginRequestIp(req) });
      }
    }),
    ...buildOAuthProviders()
  ],
  callbacks: {
    // Sign-in started on www for a partner subdomain returns there (sessions are shared).
    async redirect({ url, baseUrl }) {
      return resolveAuthRedirect(url, baseUrl);
    },
    async signIn({ user, account }) {
      if (account?.type !== "oauth" || !isOAuthProvider(account.provider)) return true;
      const identity = {
        provider: account.provider,
        providerAccountId: account.providerAccountId,
        email: user.email,
        name: user.name
      };

      const intent = await readOAuthLinkIntent(account.provider);
      if (intent) {
        // Returning a URL ends the flow without touching the current session.
        if (intent === "invalid") return "/dashboard/profile?link_error=expired#linked-accounts";
        const link = await linkOAuthIdentity(intent.userId, identity, { isAdminEmail });
        return link.ok
          ? `/dashboard/profile?linked=${account.provider}#linked-accounts`
          : `/dashboard/profile?link_error=${link.error}#linked-accounts`;
      }

      const resolution = await resolveOAuthUser(identity, { isAdminEmail });
      if (!resolution.ok) return `/login?error=${resolution.error}`;
      // Without an adapter NextAuth builds the token from this same object, so the
      // provider profile is swapped for the cabinet it belongs to.
      Object.assign(user, toSessionUser(resolution.user));
      return true;
    },
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.signInId = randomUUID();
        token.signedInAt = Date.now();
        token.role = user.role;
        token.email = limitSessionText(user.email, maxSessionEmailLength) ?? undefined;
        token.name = limitSessionText(user.name, maxSessionNameLength) ?? undefined;
        if ("image" in user) {
          token.picture =
            typeof user.image === "string" ? resolveSessionImage(user.image) ?? undefined : undefined;
        }
      }

      if (typeof token.email === "string" && adminEmails.has(token.email.toLowerCase())) {
        token.role = "ADMIN";
      }

      return token;
    },
    async session({ session, token }) {
      session.signInId = token.signInId;
      if (session.user) {
        session.user.id = token.sub ?? "";
        const role = token.role ?? "USER";
        // Checked on every request, so taking the access away works at once.
        session.user.role = role === "MODERATOR" && !(await isActiveModerator(prisma, token.sub)) ? "USER" : role;
        if (typeof token.name === "string") session.user.name = token.name;
        if (typeof token.picture === "string") {
          session.user.image = normalizeNextImageSrc(token.picture) ?? undefined;
        }
      }
      return session;
    }
  }
};
