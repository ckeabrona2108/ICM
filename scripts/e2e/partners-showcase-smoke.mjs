import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { chromium, devices, expect } from "@playwright/test";
import { hash } from "bcryptjs";

import { assertSocialTestDatabaseUrl } from "../test-db/social-test-db-policy.mjs";
import { smokeGuestRequest, startRequestMailCapture } from "./partners-requests-smoke.mjs";
import { smokePartnerWorkspace } from "./partners-workspace-smoke.mjs";

const databaseUrl = process.env.SOCIAL_TEST_DATABASE_URL;
assertSocialTestDatabaseUrl(databaseUrl);
assert.equal(process.env.DATABASE_URL, databaseUrl, "Run this through the isolated PostgreSQL launcher.");

const baseURL = process.env.PARTNERS_TEST_BASE_URL ?? "http://127.0.0.1:3339";
const appUrl = new URL(baseURL);
assert.ok(appUrl.protocol === "http:" && appUrl.hostname === "127.0.0.1" && appUrl.port);
assert.equal(appUrl.origin, baseURL);

const screenshots = "output/partners-v2";
const testId = randomUUID().slice(0, 8);
const emails = Object.fromEntries(["admin", "partner-a", "partner-b", "artist"].map((role) => [role, `partners-${role}-${testId}@example.test`]));
const slug = `northline-studio-${testId}`;
const publicPath = `/partner/${slug}`;
const servicePath = `${publicPath}/services/vocal-mixing`;
const brandName = "Northline Studio";
const serviceTitle = "Сведение вокала";
const testWorkspace = process.env.PARTNERS_SMOKE_WORKSPACE === "1";
const password = "LocalShowcaseTest123!";
const db = new PrismaClient({ datasourceUrl: databaseUrl });
let browser;
let smtp;

async function expectStatus(response, expected) {
  assert.equal(response.status(), expected, `${response.url()} (${response.status()}): ${response.status() === expected ? "" : await response.text()}`);
}

async function login(page, email) {
  const csrf = await page.request.get("/api/auth/csrf");
  await expectStatus(csrf, 200);
  const { csrfToken } = await csrf.json();
  const response = await page.request.post("/api/auth/callback/credentials", {
    form: { csrfToken, email, password, callbackUrl: baseURL, json: "true" }
  });
  assert.ok(response.ok(), "Credentials callback failed.");
  const session = await page.request.get("/api/auth/session");
  assert.equal((await session.json()).user?.email, email, "No authenticated session.");
}

async function seed() {
  const passwordHash = await hash(password, 10);
  for (const [role, email] of Object.entries(emails)) {
    const { id } = await db.user.create({
      data: { email, name: `Проверка витрин ${role} ${testId}`, password: passwordHash, emailVerified: new Date(), isAdmin: role === "admin" }
    });
    if (role.startsWith("partner-")) {
      await db.$executeRaw`
        INSERT INTO icecream.partner_accounts (user_id, slug, brand_name)
        VALUES (${id}::uuid, ${`${role}-${testId}`}, ${brandName})
      `;
    }
  }
}

async function change(page, data, status = 200) {
  const response = await page.request.post("/api/partner/showcase", { data });
  await expectStatus(response, status);
  return response.json();
}

try {
  await mkdir(screenshots, { recursive: true });
  if (testWorkspace || process.env.PARTNERS_SMOKE_REQUESTS === "1") {
    const port = Number(process.env.PARTNERS_TEST_SMTP_PORT ?? "25291");
    assert.ok(Number.isInteger(port) && port > 1024 && port <= 65535, "Invalid loopback SMTP port.");
    smtp = await startRequestMailCapture(port);
  }
  await seed();
  browser = await chromium.launch();
  const admin = await browser.newPage({ baseURL, viewport: { width: 1440, height: 1000 } });
  const a = await browser.newPage({ baseURL });
  const b = await browser.newPage({ baseURL });
  const artist = await browser.newPage({ baseURL });
  const guest = await browser.newPage({ ...devices["iPhone 13"], defaultBrowserType: "chromium", baseURL });
  await guest.route("https://partners-fixture.test/**", (route) =>
    route.fulfill({ path: "public/landing/ai-gallery/ai-cover-5.webp", contentType: "image/webp" })
  );

  await login(admin, emails.admin);
  await login(a, emails["partner-a"]);
  await login(b, emails["partner-b"]);
  await login(artist, emails.artist);
  await expectStatus(await guest.request.get("/api/admin/partner-showcases"), 401);
  await expectStatus(await artist.request.get("/api/admin/partner-showcases"), 403);
  await expectStatus(await artist.request.get("/api/partner/showcase"), 403);
  await expectStatus(await admin.request.get("/api/admin/partner-showcases?cursor=invalid"), 400);
  console.log("Published-route and API access use distinct guest, artist, partner and administrator sessions.");

  await change(a, {
    action: "saveProfile",
    profile: {
      slug, brandName, coverUrl: "https://partners-fixture.test/cover.webp", summary: "Запись и сведение для независимых артистов", bio: "Работаем со студийными записями, домашними демо и концертными тейками.",
      specialties: ["Студия звукозаписи", "Звукорежиссёр"], country: "Россия", city: "Санкт-Петербург", genres: ["Альтернатива", "Электроника"], workMode: "hybrid", contacts: ["studio@northline.example.test"]
    }
  });
  const draft = await change(a, {
    action: "saveService",
    service: { slug: "vocal-mixing", title: serviceTitle, category: "Сведение", summary: "Подготовка вокала к релизу", description: "Сведение вокальных дорожек и баланс с инструменталом.", priceType: "fixed", amount: 4500, currency: "RUB", visible: true, imageUrl: "https://partners-fixture.test/service.webp", turnaround: "3 дня", revisions: 2 }
  });
  await change(a, {
    action: "savePortfolio",
    item: { title: "Ночной маршрут", kind: "image", client: "Northline", url: "https://partners-fixture.test/portfolio.webp", role: "Сведение и мастеринг", rightsConfirmed: true, featured: true }
  });
  assert.equal((await (await b.request.get("/api/partner/showcase")).json()).draft, null);
  await change(b, {
    action: "saveProfile",
    profile: { slug: `second-${testId}`, brandName: "Второй партнёр", summary: "Отдельная витрина", specialties: ["Битмейкер"] }
  });
  await change(b, { action: "archiveService", id: draft.services[0].id }, 404);
  await change(a, { action: "submit" });
  await expectStatus(await guest.request.get(publicPath), 404);
  await a.goto("/partner/preview");
  await expect(a.getByRole("heading", { name: brandName, exact: true })).toBeVisible();

  await admin.goto("/admin/partners/showcases");
  const card = admin.getByRole("article").filter({ has: admin.getByRole("heading", { name: brandName, exact: true }) }).filter({ hasText: slug });
  const cardHeader = card.locator("header");
  await expect(cardHeader.getByText("На проверке", { exact: true })).toBeVisible();
  await card.getByText("Данные витрины", { exact: true }).click();
  await card.getByText("Услуги (1)", { exact: true }).click();
  if (!smtp) await admin.screenshot({ path: `${screenshots}/admin-review.png`, fullPage: true, animations: "disabled" });
  await card.getByRole("button", { name: "Подтвердить", exact: true }).click();
  await card.getByRole("button", { name: "Сохранить решение" }).click();
  await expect(cardHeader.getByText("Подтверждена", { exact: true })).toBeVisible();

  await change(a, { action: "publish" });
  await expectStatus(await guest.goto(publicPath), 200);
  await expect(guest.getByRole("heading", { name: brandName, exact: true })).toBeVisible();
  await expect(guest.getByRole("heading", { name: "Портфолио" })).toBeVisible();
  await expect(guest.locator('meta[property="og:title"]')).toHaveAttribute("content", brandName);
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (!smtp) await guest.screenshot({ path: `${screenshots}/showcase-mobile.png`, fullPage: true, animations: "disabled" });

  await expectStatus(await guest.goto(servicePath), 200);
  await expect(guest.getByRole("heading", { name: serviceTitle, exact: true })).toBeVisible();
  await expect(guest.locator('meta[property="og:title"]')).toHaveAttribute("content", `${serviceTitle} — ${brandName}`);
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (!smtp) await guest.screenshot({ path: `${screenshots}/service-mobile.png`, fullPage: true, animations: "disabled" });

  if (smtp) {
    const request = await smokeGuestRequest({ guest, partner: a, otherPartner: b, admin, testId, slug, screenshots, messages: smtp.messages });
    if (testWorkspace) {
      const client = await browser.newPage({ ...devices["iPhone 13"], defaultBrowserType: "chromium", baseURL });
      await smokePartnerWorkspace({
        admin, baseURL, client, guest, otherPartner: b, partner: a, unrelatedArtist: artist,
        request, messages: smtp.messages, screenshots,
        async addClient(email) {
          emails.projectClient = email;
          const { id } = await db.user.create({
            data: { email, name: `Клиент рабочего проекта ${testId}`, password: await hash(password, 10), emailVerified: null }
          });
          await db.$executeRaw`
            INSERT INTO icecream.partner_accounts (user_id, slug, brand_name)
            VALUES (${id}::uuid, ${`client-${testId}`}, 'Client Studio')
          `;
        },
        async verifyClient(email) {
          await db.user.update({ where: { email }, data: { emailVerified: new Date() } });
        },
        async signInClient(email, invitePath) {
          await client.getByLabel(/Email/u).fill(email);
          await client.getByLabel("Пароль").fill(password);
          await client.getByRole("button", { name: "Войти", exact: true }).click();
          await client.waitForURL((url) => url.pathname + url.search === invitePath);
        }
      });
    }
    await admin.goto("/admin/partners/showcases");
    await card.getByText("Услуги (1)", { exact: true }).click();
  }

  if (process.env.PARTNERS_SMOKE_ANALYTICS === "1") {
    const owner = await db.user.findUniqueOrThrow({ where: { email: emails["partner-a"] }, select: { id: true } });
    const [account] = await db.$queryRaw`SELECT id FROM icecream.partner_accounts WHERE user_id = ${owner.id}::uuid`;
    const scope = { partner_id: account.id };
    await expect.poll(() => db.partner_showcase_views.count({ where: scope })).toBe(2);
    const repeated = await guest.request.post("/api/public/partner-analytics", {
      data: { partnerSlug: slug, serviceSlug: "vocal-mixing" },
      headers: { "user-agent": await guest.evaluate(() => navigator.userAgent) }
    });
    await expectStatus(repeated, 204);
    assert.equal(await db.partner_showcase_views.count({ where: scope }), 2);
    const cookie = (await guest.context().cookies()).find(({ name }) => name === "icm_partner_attribution");
    assert.ok(cookie?.httpOnly, "Attribution cookie was not set after an eligible visit.");
    const referralEmail = `referral-${testId}@example.test`;
    emails.referral = referralEmail;
    await expectStatus(await guest.request.post("/api/auth/register", {
      data: { name: "Referring listener", email: referralEmail, password }
    }), 201);
    const registered = await db.user.findUniqueOrThrow({ where: { email: referralEmail }, select: { id: true } });
    assert.equal(await db.partner_showcase_attributions.count({ where: { ...scope, user_id: registered.id } }), 1);
    await a.goto("/dashboard/partner/analytics?period=7");
    await expect(a.getByRole("heading", { name: "Аналитика витрины" })).toBeVisible();
    await expect(a.getByText("Просмотры услуг", { exact: true })).toBeVisible();
    await expect(a.getByRole("heading", { name: "Ссылка с атрибуцией" })).toBeVisible();
    await a.screenshot({ path: `${screenshots}/analytics.png`, fullPage: true, animations: "disabled" });
    await b.goto("/dashboard/partner/analytics");
    await expect(b.getByText("За этот период просмотров пока нет")).toBeVisible();
  }

  await card.getByRole("button", { name: "Скрыть услугу" }).click();
  await card.getByLabel("Причина решения").fill("Проверка публикации услуги в тестовой среде");
  await card.getByRole("button", { name: "Сохранить решение" }).click();
  await expect(card.getByText("Скрыта модератором")).toBeVisible();
  await expectStatus(await guest.request.get(servicePath), 404);

  await card.getByRole("button", { name: "Приостановить" }).click();
  await card.getByLabel("Причина решения").fill("Проверка снятия витрины с публикации");
  await card.getByRole("button", { name: "Сохранить решение" }).click();
  await expect(cardHeader.getByText("Приостановлена", { exact: true })).toBeVisible();
  await expectStatus(await guest.request.get(publicPath), 404);
  console.log(`Partner Showcase smoke passed. Screenshots saved in ${screenshots}.`);
} finally {
  await browser?.close();
  await smtp?.close();
  await db.user.deleteMany({ where: { email: { in: Object.values(emails) } } });
  await db.$disconnect();
}
