import assert from "node:assert/strict";
import { expect } from "@playwright/test";

import { readTestMailText } from "./partners-requests-smoke.mjs";

const collection = "/api/partner-projects";
const dashboard = "/dashboard/projects";
const requests = "/dashboard/partner/requests";

async function openMessages(page) {
  // The tabs exist only on narrow screens; on desktop chat and files sit side by side.
  const tab = page.getByRole("tablist", { name: "Разделы проекта" }).getByRole("tab", { name: "Переписка" });
  if (await tab.isVisible()) await tab.click();
}

async function expectStatus(page, label) {
  await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
}

async function sendMessage(page, body) {
  await page.getByLabel("Новое сообщение").fill(body);
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(page.getByText(body, { exact: true })).toBeVisible();
}

export async function smokePartnerWorkspace({
  admin, baseURL, client, guest, otherPartner, partner, unrelatedArtist,
  request, messages, screenshots, addClient, verifyClient, signInClient
}) {
  const title = "Мастеринг сингла «Ночной маршрут»";
  const description = "Подготовить мастер к выпуску и согласовать финальную версию.";
  const openingMessage = "Начнём с исходников вокала и инструментала. Подойдёт WAV 24 бит.";
  const reply = "Соберу чистые дорожки и подготовлю референс к вечеру.";
  const newProject = { action: "create", title, description, requestId: request.requestId };

  await addClient(request.email);
  await partner.goto(requests);
  await partner.getByRole("button", { name: new RegExp(request.name, "u") }).click();
  await partner.getByRole("button", { name: "Принять", exact: true }).click();
  await partner.getByRole("link", { name: "Создать проект", exact: true }).click();
  await expect(partner.getByRole("heading", { name: "Проект из заявки" })).toBeVisible();
  await partner.getByLabel("Название проекта").fill(title);
  await partner.getByLabel("Описание", { exact: true }).fill(description);
  await partner.getByRole("button", { name: "Создать проект", exact: true }).click();
  await partner.waitForURL(/\/dashboard\/projects\/[0-9a-f-]{36}$/u);
  const projectPath = new URL(partner.url()).pathname;
  const projectId = projectPath.split("/").at(-1);
  const detail = `${collection}/${projectId}`;
  await expect(partner.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expectStatus(partner, "Ожидает подтверждения");

  const invitationMail = messages.get(request.email);
  const invitationText = readTestMailText(invitationMail);
  const link = invitationText.match(/https?:\/\/[^\s]+\/dashboard\/projects\?invite=[A-Za-z0-9_-]{43}/u)?.[0];
  assert.ok(link, "Project invitation URL is missing from the SMTP message.");
  const invite = new URL(link);
  assert.equal(invite.origin, baseURL);
  const token = invite.searchParams.get("invite");

  const repeated = await partner.request.post(collection, { data: newProject });
  assert.equal(repeated.status(), 200);
  assert.deepEqual(await repeated.json(), { projectId });
  assert.equal(messages.get(request.email), invitationMail, "A repeated request must not resend the invitation.");
  const converted = await (await partner.request.get("/api/partner/requests?status=project")).json();
  assert.equal(converted.rows[0].id, request.requestId);

  assert.equal((await guest.request.get(detail)).status(), 401);
  assert.equal((await otherPartner.request.get(detail)).status(), 404);
  assert.equal((await admin.request.get(detail)).status(), 403);
  assert.equal((await unrelatedArtist.request.post(collection, { data: { action: "join", token } })).status(), 403);
  assert.equal((await partner.request.post(detail, { data: { action: "message", body: openingMessage } })).status(), 409);
  assert.deepEqual((await (await otherPartner.request.get(collection)).json()).projects, []);

  assert.equal((await unrelatedArtist.request.get(collection)).status(), 403);
  await unrelatedArtist.goto(dashboard);
  await unrelatedArtist.waitForURL((url) => url.pathname === "/dashboard");
  await expect(unrelatedArtist.locator('a[href="/dashboard/projects"]')).toHaveCount(0);
  const invitePath = invite.pathname + invite.search;
  await client.goto(invitePath);
  await client.waitForURL((url) => url.pathname === "/login");
  assert.equal(new URL(client.url()).searchParams.get("callbackUrl"), invitePath);
  await signInClient(request.email, invitePath);
  await expect(client.getByRole("heading", { name: "Вас пригласили в проект" })).toBeVisible();
  const dismissInstallPrompt = client.getByRole("button", { name: "Скрыть", exact: true });
  if (await dismissInstallPrompt.isVisible()) await dismissInstallPrompt.click();
  await client.getByRole("button", { name: "Принять приглашение" }).click();
  await expect(client.getByRole("alert").filter({ hasText: "подтверждённым email" })).toBeVisible();
  assert.deepEqual((await (await client.request.get(collection)).json()).projects, []);
  await verifyClient(request.email);
  await client.getByRole("button", { name: "Принять приглашение" }).click();
  await client.waitForURL((url) => url.pathname === projectPath && url.search === "");
  await expectStatus(client, "Ожидаются исходники");
  assert.equal((await client.request.post(collection, { data: { action: "join", token } })).status(), 404);

  await partner.reload();
  await expectStatus(partner, "Ожидаются исходники");
  await partner.screenshot({ path: `${screenshots}/workspace-overview.png`, fullPage: true, animations: "disabled" });
  await openMessages(partner);
  await sendMessage(partner, openingMessage);

  await client.goto(dashboard);
  const projectList = client.getByRole("list", { name: "Ваши проекты" });
  await expect(projectList.getByText("Новые сообщения", { exact: true })).toBeVisible();
  await projectList.getByRole("link", { name: new RegExp(title, "u") }).click();
  await openMessages(client);
  await expect(client.getByText(openingMessage, { exact: true })).toBeVisible();
  if (await dismissInstallPrompt.isVisible()) await dismissInstallPrompt.click();
  await sendMessage(client, reply);
  assert.ok(await client.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await client.screenshot({ path: `${screenshots}/workspace-messages-mobile.png`, fullPage: true, animations: "disabled" });

  await partner.getByRole("button", { name: "Обновить переписку", exact: true }).click();
  await expect(partner.getByText(reply, { exact: true })).toBeVisible();
  await otherPartner.goto(projectPath);
  await expect(otherPartner.getByRole("alert").filter({ hasText: "Проект не найден." })).toBeVisible();
  assert.equal((await otherPartner.request.post(detail, { data: { action: "message", body: "Постороннее сообщение" } })).status(), 404);
  assert.equal((await otherPartner.request.get(`${detail}?before=${projectId}`)).status(), 404);
  console.log("Partner workspace passed: request conversion, SMTP invitation, verified join, role isolation and two-way messages.");
}
