import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { chromium, expect } from "@playwright/test";

import { assertSocialTestDatabaseUrl } from "../test-db/social-test-db-policy.mjs";
import prismaModule from "@/lib/prisma";
import passwordModule from "@/lib/password";
import partnerModule from "@/lib/partner-account";

const { prisma } = prismaModule;
const { hashPassword } = passwordModule;
const { enablePartnerAccount } = partnerModule;

const database = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
assert.equal(process.env.DATABASE_URL, database.url);
assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
const baseURL = process.env.PARTNERS_TEST_BASE_URL ?? "http://127.0.0.1:3343";
const storageOrigin = "http://127.0.0.1:3344";
const [partnerId, artistId, adminId] = [randomUUID(), randomUUID(), randomUUID()];
const userIds = [partnerId, artistId, adminId];
const projectId = randomUUID();
const storagePrefix = "/private-fixture/";
const fileName = "Согласованный мастер.wav";
const etag = '"local-test-etag"';
const sampleRate = 8000;
const sampleCount = sampleRate * 2;
const wav = Buffer.alloc(44 + sampleCount * 2);
wav.write("RIFF", 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24);
wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(sampleCount * 2, 40);
const objects = new Map();
const fetched = [];
let copies = 0;
let staged = 0;
const fixture = createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, storageOrigin);
  response.setHeader("Access-Control-Allow-Origin", baseURL);
  if (request.method === "OPTIONS") {
    response.writeHead(204, {"Access-Control-Allow-Methods": "PUT, GET, OPTIONS", "Access-Control-Allow-Headers": "content-type,range"}).end();
    return;
  }
  if (request.method === "PUT" && pathname.startsWith(`${storagePrefix}project-staging/`)) {
    const signed = searchParams.get("X-Amz-SignedHeaders")?.split(";") ?? [];
    if (!searchParams.has("X-Amz-Signature") || !signed.includes("content-length") || !signed.includes("content-type") || request.headers["content-type"] !== "audio/wav" || Number(request.headers["content-length"]) !== wav.length) {
      response.writeHead(400).end();
      return;
    }
    const chunks = [];
    request.on("data", (part) => chunks.push(part));
    request.on("end", () => {
      const bytes = Buffer.concat(chunks);
      if (!bytes.equals(wav)) return response.writeHead(400).end();
      staged += 1;
      objects.set(pathname, bytes);
      response.writeHead(200, {ETag: etag}).end();
    });
    return;
  }
  if (request.method === "PUT" && request.headers["x-amz-copy-source"]) {
    const source = `/${request.headers["x-amz-copy-source"]}`;
    if (!objects.has(source) || objects.has(pathname) || !["project-files", "release-masters"].some((prefix) => pathname.startsWith(`${storagePrefix}${prefix}/`))) {
      response.writeHead(412).end();
      return;
    }
    objects.set(pathname, Buffer.from(objects.get(source)));
    if (pathname.startsWith(`${storagePrefix}release-masters/`)) copies += 1;
    response.writeHead(200, { "Content-Type": "application/xml" }).end('<CopyObjectResult><ETag>"local-test-etag"</ETag><LastModified>2026-12-13T00:00:00Z</LastModified></CopyObjectResult>');
    return;
  }
  const bytes = objects.get(pathname);
  if (!bytes || !["GET", "HEAD"].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  const match = /^bytes=(\d+)-(\d*)$/u.exec(request.headers.range ?? "");
  const start = match ? Number(match[1]) : 0;
  const end = match?.[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1;
  const headers = { "Content-Type": "audio/wav", "Content-Length": end - start + 1, ETag: etag,
    "Accept-Ranges": "bytes", "Cache-Control": "private, no-store" };
  if (searchParams.has("response-content-disposition")) headers["Content-Disposition"] = searchParams.get("response-content-disposition");
  if (match) headers["Content-Range"] = `bytes ${start}-${end}/${bytes.length}`;
  if (request.method === "GET") fetched.push({ path: pathname, ranged: Boolean(match), signed: searchParams.has("X-Amz-Signature") });
  response.writeHead(match ? 206 : 200, headers).end(request.method === "GET" ? bytes.subarray(start, end + 1) : undefined);
});
await new Promise((resolve) => fixture.listen(3344, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.ICM_TEST_CHROMIUM || undefined });
  const password = "ReleaseBridge000!";
  const hash = await hashPassword(password);
  const email = (id) => `${id}@example.test`;
  await prisma.user.createMany({ data: userIds.map((id) => ({
    id, email: email(id), name: "Fixture release browser", password: hash, isAdmin: id === adminId, emailVerified: new Date()
  })) });
  const partner = await enablePartnerAccount(prisma, {
    userId: partnerId, adminId, input: { slug: `bridge-browser-${partnerId.slice(0, 8)}`, brandName: "Local release fixture" }
  });
  await enablePartnerAccount(prisma, {
    userId: artistId, adminId, input: { slug: `client-${artistId.slice(0, 8)}`, brandName: "Client Studio" }
  });
  await prisma.partner_projects.create({ data: { id: projectId, partner_id: partner.id, partner_user_id: partnerId,
    client_user_id: artistId, title: "Проверяемый релиз", description: "Project only", status: "in_progress", invite_email: email(artistId) } });
  const createContext = async (id) => {
    const context = await browser.newContext({ baseURL });
    await context.route("**/*", (route) => [baseURL, storageOrigin].includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
    if (id) {
      const csrf = await context.request.get("/api/auth/csrf");
      assert.equal(csrf.status(), 200, await csrf.text());
      const { csrfToken } = await csrf.json();
      const login = await context.request.post("/api/auth/callback/credentials", {
        form: { csrfToken, email: email(id), password, callbackUrl: baseURL, json: "true" }
      });
      assert.equal(login.status(), 200, await login.text());
      const session = await context.request.get("/api/auth/session");
      assert.equal((await session.json()).user?.email, email(id));
    }
    return context;
  };
  const guest = await createContext();
  const artist = await createContext(artistId);
  const collaborator = await createContext(partnerId);
  const admin = await createContext(adminId);
  const projectPath = `/dashboard/projects/${projectId}`;
  const partnerPage = await collaborator.newPage();
  await partnerPage.goto(projectPath, {waitUntil: "domcontentloaded"});
  await partnerPage.getByRole("tab", {name: /^Версии/u}).click();
  await partnerPage.getByLabel("Аудиофайл версии").setInputFiles({name: fileName, mimeType: "audio/wav", buffer: wav});
  await partnerPage.getByLabel("Название файла").fill("Master V1");
  await partnerPage.getByRole("button", {name: "Загрузить", exact: true}).click();
  const propose = partnerPage.getByRole("button", {name: "Предложить как мастер"});
  await expect(propose).toBeVisible({timeout: 30_000});
  assert.equal(staged, 1);
  const file = await prisma.partner_project_files.findFirstOrThrow({where: {project_id: projectId, state: "ready"}});
  const sourcePath = `${storagePrefix}${file.storage_key}`;
  assert.ok(objects.get(sourcePath)?.equals(wav));
  const downloadPath = `/api/partner-projects/${projectId}/files/${file.id}`;
  assert.equal((await guest.request.get(downloadPath, {maxRedirects: 0})).status(), 401);
  assert.equal((await admin.request.get(downloadPath, {maxRedirects: 0})).status(), 404);
  assert.equal((await artist.request.get(downloadPath, {maxRedirects: 0})).status(), 307);
  await propose.click();
  const clientPage = await artist.newPage();
  await clientPage.goto(projectPath, {waitUntil: "domcontentloaded"});
  clientPage.on("dialog", (dialog) => void dialog.accept());
  await clientPage.getByRole("button", {name: "Утвердить мастер"}).click();
  const createButton = clientPage.getByRole("button", { name: "Создать релиз из проекта" });
  await expect(createButton).toBeVisible();
  await mkdir("output/partners-v2", { recursive: true });
  await clientPage.screenshot({ path: "output/partners-v2/workspace-approved-master.png", fullPage: true, animations: "disabled" });

  const create = (ctx) => ctx.request.post(`/api/partner-projects/${projectId}`, { data: { action: "release" } });
  assert.equal((await create(collaborator)).status(), 404);
  await createButton.click();
  await clientPage.waitForURL(/\/dashboard\/releases\/[0-9a-f-]{36}\/edit$/u);
  const releaseId = new URL(clientPage.url()).pathname.split("/")[3];
  assert.equal((await (await create(artist)).json()).releaseId, releaseId);
  assert.equal(copies, 1);
  const row = () => prisma.release.findUniqueOrThrow({ where: { id: releaseId } });
  const seed = (await row()).roles.submissionData.tracks[0];
  assert.equal(seed.audioFile.fileName, fileName);
  assert.equal(seed.durationSec, undefined);
  const getMedia = (ctx) => ctx.request.get(seed.audioFile.url, { maxRedirects: 0 });
  assert.equal((await getMedia(guest)).status(), 401);
  assert.equal((await getMedia(collaborator)).status(), 404);
  for (const ctx of [artist, admin]) {
    const response = await getMedia(ctx);
    assert.equal(response.status(), 302);
    assert.equal(response.headers()["cache-control"], "private, no-store");
    const signed = new URL(response.headers().location);
    assert.equal(signed.origin, storageOrigin);
    assert.equal(signed.pathname, `${storagePrefix}${seed.audioFile.storageKey}`);
    assert.ok(signed.searchParams.has("X-Amz-Signature"));
  }
  const download = await admin.request.get(`/api/admin/releases/${releaseId}/files/track-1-audio/download`, { maxRedirects: 0 });
  assert.equal(download.status(), 302, await download.text());
  assert.match(new URL(download.headers().location).searchParams.get("response-content-disposition"), /^attachment;/u);
  objects.delete(sourcePath);

  const edit = await clientPage.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
  assert.equal(edit.status(), 200, await edit.text());
  await clientPage.getByRole("heading", { name: /Новый релиз|Редактирование релиза/iu }).first().waitFor({ timeout: 40_000 });
  const timeout = Date.now() + 10_000;
  while (Date.now() < timeout) {
    const track = (await row()).roles.submissionData.tracks[0];
    if (track.durationSec === 2) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const savedTrack = (await row()).roles.submissionData.tracks[0];
  assert.equal(savedTrack.durationSec, 2);
  assert.equal(savedTrack.audioFile.storageKey, seed.audioFile.storageKey);
  assert.ok(fetched.some(({ path, ranged, signed }) => path === `${storagePrefix}${seed.audioFile.storageKey}` && ranged && signed));
  console.log("Project WAV uploaded, approved and copied once. File access is scoped. The release wizard retained the audio after project source removal.");
} finally {
  try {
    await browser?.close();
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  } finally {
    await prisma.$disconnect();
    fixture.closeAllConnections();
    await new Promise((resolve) => fixture.close(resolve));
  }
}
