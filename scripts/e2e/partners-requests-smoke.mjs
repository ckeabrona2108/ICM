import assert from "node:assert/strict";
import { createServer } from "node:net";
import { expect } from "@playwright/test";

const publicEndpoint = "/api/public/partner-requests";
const inboxEndpoint = "/api/partner/requests";
const reportsEndpoint = "/api/admin/partner-request-reports";

// A loopback-only SMTP sink for synthetic @example.test recipients. It never forwards mail.
export async function startRequestMailCapture(port) {
  const messages = new Map();
  const sockets = new Set();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding("utf8");
    socket.setTimeout(15_000, () => socket.destroy());
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    socket.write("220 partners-smoke.local ESMTP\r\n");

    let buffer = "";
    let recipient;
    let message;
    socket.on("data", (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (message) {
          if (line === ".") {
            messages.set(recipient, message.join("\r\n"));
            message = undefined;
            socket.write("250 Stored locally\r\n");
          } else {
            message.push(line);
          }
          continue;
        }
        if (/^EHLO /iu.test(line)) {
          socket.write("250-partners-smoke.local\r\n250 AUTH PLAIN\r\n");
        } else if (line === "AUTH PLAIN " + Buffer.from("\0smoke\0local-test-only").toString("base64")) {
          socket.write("235 Authenticated\r\n");
        } else if (/^MAIL FROM:/iu.test(line) || line === "RSET") {
          recipient = undefined;
          socket.write("250 OK\r\n");
        } else if (/^RCPT TO:/iu.test(line)) {
          recipient = /^RCPT TO:<([a-z0-9-]+@example\.test)>/iu.exec(line)?.[1];
          socket.write(recipient ? "250 Local recipient\r\n" : "550 Test recipient only\r\n");
        } else if (line === "DATA" && recipient) {
          message = [];
          socket.write("354 Send data\r\n");
        } else if (line === "QUIT") {
          socket.end("221 Closing connection\r\n");
          return;
        } else {
          socket.write("502 Command unavailable\r\n");
        }
      }
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    messages,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

export function readTestMailText(message) {
  assert.ok(message, "SMTP fixture did not receive mail for the request.");
  const part = message.split(/\r\n--[^\r\n]+\r\n/u).find((section) => /^Content-Type: text\/plain/imu.test(section));
  assert.ok(part, "Test email has no text/plain part.");
  const split = part.indexOf("\r\n\r\n");
  assert.ok(split >= 0, "Test email is missing a body.");
  const encoding = /^Content-Transfer-Encoding: (\S+)/imu.exec(part.slice(0, split))?.[1];
  const body = part.slice(split + 4);
  if (encoding === "base64") return Buffer.from(body, "base64").toString("utf8");
  if (encoding !== "quoted-printable") return body;
  const latin1 = body.replace(/=\r\n/gu, "").replace(/=([0-9A-F]{2})/giu, (_, byte) => String.fromCharCode(Number.parseInt(byte, 16)));
  return Buffer.from(latin1, "latin1").toString("utf8");
}

export async function smokeGuestRequest({ guest, partner, otherPartner, admin, testId, slug, screenshots, messages }) {
  const email = `request-${testId}@example.test`;
  const name = "Александра Ритм";
  const description = "Нужно свести вокал для независимого сингла. Есть три дорожки и инструментал.";
  const payload = {
    action: "start", partnerSlug: slug, serviceSlug: "vocal-mixing", email, name, description, consent: true
  };
  const form = guest.locator("#request");
  await expect(form.getByRole("heading", { name: "Оставить заявку" })).toBeVisible();
  expect((await guest.request.post(publicEndpoint, { data: { ...payload, consent: false } })).status()).toBe(400);
  expect((await guest.request.post(publicEndpoint, { data: { ...payload, website: "trap" } })).status()).toBe(202);
  assert.equal(messages.size, 0, "The honeypot must not send email.");

  await form.getByLabel("Имя", { exact: true }).fill(name);
  await form.getByLabel("Email", { exact: true }).fill(email);
  await form.getByLabel("Описание задачи").fill(description);
  await form.getByLabel(/Согласен на обработку данных/u).check();
  const start = guest.waitForResponse((response) =>
    new URL(response.url()).pathname === publicEndpoint && response.request().method() === "POST"
  );
  await form.getByRole("button", { name: "Получить код" }).click();
  const startResponse = await start;
  assert.equal(startResponse.status(), 202, await startResponse.text());
  const { requestId } = await startResponse.json();
  await expect(form.getByRole("heading", { name: "Подтвердите email" })).toBeVisible();
  await form.screenshot({ path: `${screenshots}/request-confirm-mobile.png`, animations: "disabled" });

  const text = readTestMailText(messages.get(email));
  const codes = [...new Set(text.match(/\b\d{8}\b/gu) ?? [])];
  assert.equal(codes.length, 1, "Expected exactly one distinct verification code in the mail.");
  const [code] = codes;
  const confirm = (value) => guest.request.post(publicEndpoint, { data: { action: "confirm", requestId, code: value } });

  await partner.goto("/dashboard/partner/requests");
  await expect(partner.getByText("Заявок пока нет")).toBeVisible();
  expect((await guest.request.post(publicEndpoint, { data: payload })).status()).toBe(409);
  expect((await confirm(code === "00000000" ? "00000001" : "00000000")).status()).toBe(400);
  assert.equal((await (await partner.request.get(inboxEndpoint)).json()).rows.length, 0);

  await form.getByLabel("Восьмизначный код").fill(code);
  await form.getByRole("button", { name: "Подтвердить заявку" }).click();
  await expect(form.getByRole("heading", { name: "Заявка отправлена" })).toBeVisible();
  await expect(form.getByRole("link", { name: "Зарегистрироваться" })).toHaveAttribute("href", "/register");
  expect((await confirm(code)).status()).toBe(400);
  const notifications = await (await partner.request.get("/api/dashboard/notifications")).json();
  const alerts = notifications.items.filter((item) => item.kind === "partner_request_confirmed");
  assert.equal(alerts.length, 1, "The confirmed request should produce one cabinet notification.");
  assert.equal(alerts[0].href, "/dashboard/partner/requests");
  assert.ok(!JSON.stringify(alerts[0]).includes(email));
  assert.deepEqual((await (await otherPartner.request.get(inboxEndpoint)).json()).rows, []);
  expect((await otherPartner.request.post(inboxEndpoint, {
    data: { id: requestId, action: "update", status: "accepted", note: "Чужая заметка" }
  })).status()).toBe(404);

  await partner.reload();
  await partner.getByRole("button", { name: new RegExp(name, "u") }).click();
  await expect(partner.getByRole("link", { name: email })).toBeVisible();
  await partner.getByRole("button", { name: "Рассматриваю", exact: true }).click();
  await expect(partner.getByText("Статус: на рассмотрении.")).toBeVisible();
  await partner.getByLabel("Заметка для себя").fill("Согласовать формат исходников.");
  await partner.getByRole("button", { name: "Сохранить заметку", exact: true }).click();
  await expect(partner.getByText("Заметка сохранена.")).toBeVisible();
  const history = partner.locator("details").filter({ hasText: "История" });
  await history.locator("summary").click();
  await expect(history.getByText(/На рассмотрении/u)).toBeVisible();
  await partner.screenshot({ path: `${screenshots}/requests-inbox.png`, fullPage: true, animations: "disabled" });
  partner.once("dialog", (dialog) => void dialog.accept());
  await partner.getByRole("button", { name: "Это спам" }).click();
  await expect(partner.getByText("Жалоба на спам отправлена модераторам.")).toBeVisible();

  expect((await otherPartner.request.get(reportsEndpoint)).status()).toBe(403);
  const reports = await admin.request.get(reportsEndpoint);
  assert.equal(reports.status(), 200);
  const report = (await reports.json()).rows.find((item) => item.id === requestId);
  assert.ok(report);
  assert.equal(report.email, undefined);
  assert.equal(report.note, undefined);
  await admin.goto("/admin/partners/request-reports");
  const reportCard = admin.getByRole("listitem").filter({ hasText: description });
  await reportCard.getByRole("button", { name: "Рассмотреть жалобу" }).click();
  await reportCard.getByLabel("Решение", { exact: true }).selectOption("legitimate");
  await reportCard.getByLabel("Причина").fill("Запрос подтверждён клиентом и соответствует теме услуги.");
  await reportCard.getByRole("button", { name: "Сохранить решение" }).click();
  await expect(reportCard.getByText("Жалоба отклонена", { exact: true })).toBeVisible();
  await admin.screenshot({ path: `${screenshots}/request-moderation.png`, fullPage: true, animations: "disabled" });
  console.log("Guest confirmation, request isolation, inbox and request moderation passed with loopback SMTP.");
  return { requestId, email, name };
}
