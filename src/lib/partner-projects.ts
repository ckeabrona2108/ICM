import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { partner_projects, Prisma } from "@prisma/client";

import { canReceiveAccountEmail, escapeEmailHtml, sendAccountEmail } from "@/lib/account-security";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { requestContactIds } from "@/lib/partner-requests";
import { sendPartnerNotification } from "@/lib/partner-notifications";
import { readLabelRelease } from "@/lib/partner-project-release";
import { projectTransitions, type ProjectAction, type ProjectsAction, type ProjectStatus } from "@/lib/partner-project-schema";
import { ShowcaseError } from "@/lib/partner-showcase";
import { prisma } from "@/lib/prisma";
import { absoluteSiteUrl } from "@/lib/site-metadata";

type Db = Prisma.TransactionClient;
type Access = { row: partner_projects; role: "partner" | "client" };
type CreateInput = Extract<ProjectsAction, { action: "create" }>;
const HOUR_MS = 60 * 60_000;
const INVITE_TTL_MS = 7 * 24 * HOUR_MS;
const MASTER_MIMES = ["audio/wav", "audio/x-wav", "audio/wave", "audio/flac", "audio/x-flac"];

function hashInvite(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function makeInvite() {
  const token = randomBytes(32).toString("base64url");
  return { token, data: {
    invite_hash: hashInvite(token), invite_expires_at: new Date(Date.now() + INVITE_TTL_MS), invited_at: new Date()
  } };
}

async function sendInvitation(email: string, token: string, mail = sendAccountEmail) {
  const link = absoluteSiteUrl(`/dashboard/projects?invite=${encodeURIComponent(token)}`);
  try {
    await mail({
      to: email, subject: "Приглашение в проект ICECREAMMUSIC",
      text: `Вас пригласили в закрытый музыкальный проект. Войдите в аккаунт с этим подтверждённым email и примите приглашение: ${link}`,
      html: `<p>Вас пригласили в закрытый музыкальный проект. Войдите в аккаунт с этим подтверждённым email.</p><p><a href="${escapeEmailHtml(link)}">Открыть приглашение</a></p>`
    });
    return true;
  } catch {
    console.error("[partner-projects] invitation delivery failed");
    return false;
  }
}

function summary(row: partner_projects, role: Access["role"]) {
  return {
    id: row.id, title: row.title, description: row.description, status: row.status,
    deadline: row.deadline?.toISOString().slice(0, 10) ?? null, role,
    unread: role === "partner" ? row.partner_unread : row.client_unread,
    updatedAt: row.updated_at.toISOString()
  };
}

async function requirePartner(db: Db, userId: string) {
  if (!await getActivePartnerAccount(db, userId)) throw new ShowcaseError(403, "Проекты доступны только партнёрам.");
}

async function canInvite(db: Db, email: string) {
  const user = await db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
  return Boolean(user && await getActivePartnerAccount(db, user.id));
}

async function isInternal(db: Db, row: partner_projects) {
  if (row.client_user_id) return !await getActivePartnerAccount(db, row.client_user_id);
  return row.status !== "awaiting_confirmation" || !await canInvite(db, row.invite_email);
}

export async function listProjects(userId: string) {
  await requirePartner(prisma, userId);
  const rows = await prisma.partner_projects.findMany({
      where: { OR: [{ partner_user_id: userId }, { client_user_id: userId }] },
      orderBy: [{ updated_at: "desc" }, { id: "desc" }], take: 100
    });
  return { projects: rows.map((row) => summary(row, row.partner_user_id === userId ? "partner" : "client")), canCreate: true };
}

export async function accessProject(db: Db, id: string, userId: string, lock = false): Promise<Access> {
  await requirePartner(db, userId);
  const membership = { id, OR: [{ partner_user_id: userId }, { client_user_id: userId }] };
  if (lock) {
    const locked = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM icecream.partner_projects
      WHERE id = ${id}::uuid AND (partner_user_id = ${userId}::uuid OR client_user_id = ${userId}::uuid)
      FOR UPDATE
    `;
    if (!locked.length) throw new ShowcaseError(404, "Проект не найден.");
  }
  const row = await db.partner_projects.findFirst({ where: membership });
  if (!row) throw new ShowcaseError(404, "Проект не найден.");
  return { row, role: row.partner_user_id === userId ? "partner" : "client" };
}

export function requireWritableProject(row: partner_projects) {
  if (["awaiting_confirmation", "cancelled", "completed"].includes(row.status)) {
    throw new ShowcaseError(409, "Изменения в этом проекте сейчас недоступны.");
  }
}

export async function createProject(userId: string, input: CreateInput, mail = sendAccountEmail) {
  if (Boolean(input.requestId) === Boolean(input.email)) {
    throw new ShowcaseError(400, "Укажите принятую заявку или email клиента.");
  }
  const invite = makeInvite();
  const project = await prisma.$transaction(async (db) => {
    const [account] = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM icecream.partner_accounts WHERE user_id = ${userId}::uuid AND status = 'active' FOR UPDATE
    `;
    if (!account) throw new ShowcaseError(403, "Создание проектов доступно партнёрам.");
    const where = { partner_id: account.id };
    let email = input.email;
    if (input.requestId) {
      await db.$queryRaw`
        SELECT id FROM icecream.partner_requests WHERE id = ${input.requestId}::uuid AND partner_id = ${account.id}::uuid FOR UPDATE
      `;
      const request = await db.partner_requests.findFirst({ where: { ...where, id: input.requestId, confirmed_at: { not: null } } });
      if (!request) throw new ShowcaseError(404, "Заявка не найдена.");
      const existing = await db.partner_projects.findUnique({ where: { request_id: request.id }, select: { id: true } });
      if (existing) return { id: existing.id, email: null };
      if (request.status !== "accepted") throw new ShowcaseError(409, "Сначала примите заявку.");
      if ((await requestContactIds(db, account.id, [request.id])).has(request.id)) {
        throw new ShowcaseError(409, "Заявка уже связана с заказом Partner Connect.");
      }
      email = request.client_email;
    }
    const owner = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    if (!email || !canReceiveAccountEmail(email) || email.toLowerCase() === owner.email.toLowerCase()) {
      throw new ShowcaseError(400, "Укажите действующий email клиента.");
    }
    const sentRecently = await db.partner_projects.count({
      where: { ...where, created_at: { gte: new Date(Date.now() - HOUR_MS) } }
    });
    if (sentRecently >= 12) throw new ShowcaseError(429, "Лимит приглашений исчерпан. Повторите попытку позже.");
    const shared = await canInvite(db, email);
    const created = await db.partner_projects.create({
      data: {
        ...where, partner_user_id: userId, request_id: input.requestId, title: input.title, description: input.description,
        deadline: input.deadline ? new Date(input.deadline) : null, status: shared ? "awaiting_confirmation" : "in_progress",
        invite_email: email, ...(shared ? invite.data : {})
      }, select: { id: true }
    });
    if (input.requestId) await db.partner_requests.update({
      where: { id: input.requestId },
      data: { status: "project", history: { create: { status: "project", actor_id: userId } } }
    });
    return { ...created, email: shared ? email : null };
  });
  return {
    projectId: project.id,
    ...(project.email ? { invitationSent: await sendInvitation(project.email, invite.token, mail) } : {})
  };
}

export async function joinProject(userId: string, token: string) {
  await requirePartner(prisma, userId);
  const digest = hashInvite(token);
  return prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM icecream.partner_projects WHERE invite_hash = ${digest} FOR UPDATE`;
    const invite = await db.partner_projects.findUnique({ where: { invite_hash: digest } });
    if (!invite || invite.status !== "awaiting_confirmation" || !invite.invite_expires_at || invite.invite_expires_at <= new Date()) {
      throw new ShowcaseError(404, "Приглашение недействительно или просрочено.");
    }
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, emailVerified: true } });
    if (!user.emailVerified || user.email.toLowerCase() !== invite.invite_email.toLowerCase() || invite.partner_user_id === userId) {
      throw new ShowcaseError(403, "Войдите в аккаунт с подтверждённым email, на который отправлено приглашение.");
    }
    await db.partner_projects.update({
      where: { id: invite.id },
      data: { client_user_id: userId, status: "awaiting_sources", invite_hash: null, invite_expires_at: null }
    });
    if (invite.request_id) await db.partner_requests.updateMany({
      where: { id: invite.request_id, partner_id: invite.partner_id, client_user_id: null },
      data: { client_user_id: userId }
    });
    return { projectId: invite.id };
  });
}

export async function resendProjectInvitation(id: string, userId: string, mail = sendAccountEmail) {
  const invite = makeInvite();
  const email = await prisma.$transaction(async (db) => {
    const { row, role } = await accessProject(db, id, userId, true);
    if (role !== "partner" || row.status !== "awaiting_confirmation" || await isInternal(db, row)) {
      throw new ShowcaseError(409, "Приглашение уже обработано.");
    }
    if (row.invited_at && Date.now() - row.invited_at.getTime() < 15 * 60_000) {
      throw new ShowcaseError(429, "Повторить отправку можно через 15 минут после предыдущей попытки.");
    }
    await db.partner_projects.update({ where: { id }, data: invite.data });
    return row.invite_email;
  });
  return { ok: true, invitationSent: await sendInvitation(email, invite.token, mail) };
}

export async function readProject(id: string, userId: string, before?: string) {
  return prisma.$transaction(async (db) => {
    const { row, role } = await accessProject(db, id, userId, true);
    const messageScope = { project_id: id };
    if (before && !await db.partner_project_messages.count({ where: { ...messageScope, id: before } })) {
      throw new ShowcaseError(400, "Страница переписки недоступна.");
    }
    const [messages, files, reviews, request] = await Promise.all([
      db.partner_project_messages.findMany({
        where: messageScope, ...(before ? { cursor: { id: before }, skip: 1 } : {}),
        orderBy: [{ created_at: "desc" }, { id: "desc" }], take: 31
      }),
      db.partner_project_files.findMany({
        where: { project_id: id, state: "ready" }, orderBy: { created_at: "desc" }
      }),
      db.partner_project_reviews.findMany({
        where: { project_id: id }, orderBy: { created_at: "desc" }, take: 30
      }),
      row.request_id ? db.partner_requests.findFirst({
        where: { id: row.request_id, partner_id: row.partner_id },
        select: { service_title: true }
      }) : null
    ]);
    if (!before && (role === "partner" ? row.partner_unread : row.client_unread)) {
      await db.partner_projects.update({
        where: { id }, data: role === "partner"
          ? { partner_unread: false, partner_read_at: new Date(), updated_at: row.updated_at }
          : { client_unread: false, client_read_at: new Date(), updated_at: row.updated_at }
      });
    }
    const author = (authorId: string) => authorId === row.partner_user_id ? "partner" as const : "client" as const;
    return {
      storageReady: (await import("@/lib/partner-project-storage")).partnerProjectStorageReady(),
      project: {
        ...summary(row, role), internal: await isInternal(db, row),
        // The draft belongs either to the client (released by themselves) or to the studio (on its label).
        releaseId: row.release_id && (await db.release.findUnique({ where: { id: row.release_id }, select: { userId: true } }))?.userId === userId ? row.release_id : null,
        labelRelease: await readLabelRelease(db, id),
        proposedId: row.proposed_file_id, approvedId: row.approved_file_id,
        createdAt: row.created_at.toISOString(), fromRequest: Boolean(request), serviceTitle: request?.service_title ?? null
      },
      messages: messages.slice(0, 30).map((message) => ({
        id: message.id, author: author(message.author_id), body: message.body,
        createdAt: message.created_at.toISOString(), attachmentIds: message.attachment_ids
      })),
      files: files.map((file) => ({
        id: file.id, name: file.name, label: file.label, comment: file.comment,
        kind: file.kind, mime: file.mime, sizeBytes: file.size_bytes, author: author(file.author_id),
        createdAt: file.created_at.toISOString()
      })),
      reviews: reviews.map((entry) => ({
        id: entry.id, fileId: entry.file_id, decision: entry.decision, comment: entry.comment,
        author: author(entry.actor_id), createdAt: entry.created_at.toISOString()
      })),
      nextCursor: messages.length > 30 ? messages[29].id : null
    };
  });
}

type CoreAction = Extract<ProjectAction, { action: "message" | "status" | "propose" | "review" }>;

export async function changeProject(id: string, userId: string, action: CoreAction) {
  const notification = await prisma.$transaction(async (db) => {
    const { row, role } = await accessProject(db, id, userId, true);
    const where = { id };
    const internal = await isInternal(db, row);
    const other = role === "partner" ? row.client_user_id : row.partner_user_id;
    if (action.action === "status") {
      if (action.status === row.status) return null;
      if (role !== "partner" || !projectTransitions(row.status as ProjectStatus, internal).includes(action.status)) {
        throw new ShowcaseError(409, "Переход в этот статус сейчас недоступен.");
      }
      await db.partner_projects.update({
        where, data: {
          status: action.status, ...(action.status === "cancelled" || internal ? { invite_hash: null, invite_expires_at: null } : {})
        }
      });
      if (row.request_id && (action.status === "completed" || action.status === "cancelled")) {
        const result = await db.partner_requests.updateMany({
          where: { id: row.request_id, partner_id: row.partner_id, status: "project" },
          data: { status: action.status }
        });
        if (result.count) await db.partner_request_history.create({
          data: { request_id: row.request_id, status: action.status, actor_id: userId }
        });
      }
      return null;
    }
    requireWritableProject(row);
    if (internal) throw new ShowcaseError(409, "Внутренний проект не поддерживает переписку и согласование.");
    if (action.action === "message") {
      const attachmentIds = [...new Set(action.attachmentIds)];
      if (!action.body && !attachmentIds.length) throw new ShowcaseError(400, "Добавьте сообщение или файл.");
      if (attachmentIds.length && await db.partner_project_files.count({
        where: { id: { in: attachmentIds }, project_id: id, state: "ready" }
      }) !== attachmentIds.length) throw new ShowcaseError(404, "Файл не найден.");
      const message = await db.partner_project_messages.create({
        data: { project_id: id, author_id: userId, body: action.body, attachment_ids: attachmentIds }
      });
      await db.partner_projects.update({
        where, data: role === "partner" ? { client_unread: true } : { partner_unread: true }
      });
      return { id: message.id, userId: other, title: "Сообщение в проекте", message: "Откройте проект, чтобы прочитать новое сообщение." };
    }
    const file = await db.partner_project_files.findFirst({
      where: { id: action.fileId, project_id: id, state: "ready" }
    });
    if (!file || !MASTER_MIMES.includes(file.mime) || !["version", "result"].includes(file.kind)) {
      throw new ShowcaseError(404, "Мастер WAV или FLAC не найден.");
    }
    if (action.action === "propose") {
      if (role !== "partner") throw new ShowcaseError(403, "Мастер предлагает партнёр.");
      if (row.proposed_file_id === file.id && row.status === "in_review") return null;
      if (row.approved_file_id === file.id) throw new ShowcaseError(409, "Эта версия уже утверждена.");
      const event = await db.partner_project_reviews.create({
        data: { project_id: id, file_id: file.id, actor_id: userId, decision: "proposed", comment: "" }
      });
      await db.partner_projects.update({ where, data: { proposed_file_id: file.id, status: "in_review" } });
      return { id: event.id, userId: other, title: "Мастер на согласовании", message: "В проекте предложена версия финального мастера." };
    }
    if (role !== "client") throw new ShowcaseError(403, "Мастер утверждает заказчик.");
    if (row.proposed_file_id !== file.id || row.status !== "in_review") {
      throw new ShowcaseError(409, "На согласовании уже другая версия.");
    }
    if (action.decision === "changes" && !action.comment) throw new ShowcaseError(400, "Опишите, что нужно изменить.");
    const event = await db.partner_project_reviews.create({
      data: { project_id: id, file_id: file.id, actor_id: userId, decision: action.decision, comment: action.comment }
    });
    await db.partner_projects.update({
      where, data: action.decision === "approve"
        ? { approved_file_id: file.id, status: "master_approved" }
        : { status: "changes_requested" }
    });
    return { id: event.id, userId: other, title: "Решение по мастеру", message: "Решение заказчика доступно в проекте." };
  });
  if (notification?.userId) {
    await sendPartnerNotification({
      ...notification, userId: notification.userId, kind: "partner_project_update", href: `/dashboard/projects/${id}`
    });
  }
  return { ok: true };
}

export async function prepareProjectFile(id: string, userId: string, input: Extract<ProjectAction, { action: "upload" }>) {
  const { createPartnerProjectUpload } = await import("@/lib/partner-project-storage");
  const fileId = randomUUID();
  return prisma.$transaction(async (db) => {
    const { row } = await accessProject(db, id, userId, true);
    requireWritableProject(row);
    await db.partner_project_files.deleteMany({
      where: { project_id: id, state: "uploading", upload_expires_at: { lte: new Date() } }
    });
    const quota = await db.partner_project_files.aggregate({
      where: { project_id: id }, _sum: { size_bytes: true }, _count: true
    });
    if ((quota._sum.size_bytes ?? 0) + input.sizeBytes > 2 * 1024 ** 3 || quota._count >= 250) {
      throw new ShowcaseError(413, "Лимит проекта — 250 файлов и 2 ГиБ.");
    }
    const upload = await createPartnerProjectUpload({
      projectId: id, fileId, fileName: input.name, sizeBytes: input.sizeBytes, contentType: input.mime
    });
    await db.partner_project_files.create({
      data: {
        id: fileId, project_id: id, author_id: userId, name: upload.fileName, mime: upload.contentType,
        size_bytes: upload.sizeBytes, kind: input.kind, label: input.label, comment: input.comment,
        storage_key: upload.key, state: "uploading", upload_expires_at: upload.expiresAt
      }
    });
    return { fileId, url: upload.url, headers: upload.headers };
  });
}

export async function finishProjectFile(id: string, userId: string, fileId: string) {
  const { finalizePartnerProjectUpload, removePartnerProjectFile } = await import("@/lib/partner-project-storage");
  let copiedKey: string | null = null;
  const notification = await prisma.$transaction(async (db) => {
    const { row, role } = await accessProject(db, id, userId, true);
    const file = await db.partner_project_files.findFirst({ where: { id: fileId, project_id: id, author_id: userId } });
    if (!file) throw new ShowcaseError(404, "Файл не найден.");
    if (file.state === "ready") return null;
    requireWritableProject(row);
    const ready = await finalizePartnerProjectUpload({
      projectId: id, fileId, fileName: file.name, sizeBytes: file.size_bytes,
      contentType: file.mime, key: file.storage_key, expiresAt: file.upload_expires_at
    });
    copiedKey = ready.key;
    await db.partner_project_files.update({
      where: { id: fileId }, data: { state: "ready", storage_key: ready.key, mime: ready.contentType }
    });
    await db.partner_projects.update({ where: { id }, data: { updated_at: new Date() } });
    return file.kind === "version" && !await isInternal(db, row) ? role === "partner" ? row.client_user_id : row.partner_user_id : null;
  }, { timeout: 45_000 }).catch(async (error: unknown) => {
    if (copiedKey) {
      try {
        const referenced = await prisma.partner_project_files.count({
          where: { id: fileId, project_id: id, storage_key: copiedKey, state: "ready" }
        });
        if (!referenced) await removePartnerProjectFile({ projectId: id, key: copiedKey });
      } catch {
        console.warn("[partner-projects] unable to confirm or clean up finalized file", fileId);
      }
    }
    throw error;
  });
  if (notification) {
    await sendPartnerNotification({
      id: fileId, userId: notification, kind: "partner_project_update", href: `/dashboard/projects/${id}`,
      title: "Новая версия аудио", message: "В музыкальном проекте появилась новая версия."
    });
  }
  return { ok: true };
}

export async function readProjectFile(id: string, userId: string, fileId: string, inline: boolean) {
  const { signPartnerProjectDownload } = await import("@/lib/partner-project-storage");
  await accessProject(prisma, id, userId);
  const file = await prisma.partner_project_files.findFirst({ where: { id: fileId, project_id: id, state: "ready" } });
  if (!file) throw new ShowcaseError(404, "Файл не найден.");
  return signPartnerProjectDownload({ projectId: id, key: file.storage_key, fileName: file.name, inline });
}

export async function renameProjectFile(id: string, userId: string, fileId: string, label: string) {
  await prisma.$transaction(async (db) => {
    const { row, role } = await accessProject(db, id, userId, true);
    requireWritableProject(row);
    const changed = await db.partner_project_files.updateMany({
      where: {
        id: fileId, project_id: id, state: "ready", kind: { in: ["version", "result"] },
        ...(role === "client" ? { author_id: userId } : {})
      },
      data: { label }
    });
    if (!changed.count) throw new ShowcaseError(404, "Версия не найдена.");
  });
  return { ok: true };
}
