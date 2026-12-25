/**
 * Store templates on the server: a list per artist in platform_settings
 * `store_templates:<userId>`, locked on change, no migration.
 */
import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  STORE_TEMPLATE_NAME_MAX,
  STORE_TEMPLATES_LIMIT,
  storeTemplateDataSchema,
  type StoreTemplate
} from "@/lib/store-templates-shared";

const key = (userId: string) => `store_templates:${userId}`;

export class StoreTemplateError extends Error {}

export function parseStoreTemplates(value: unknown): StoreTemplate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { id, name, data } = item as Record<string, unknown>;
    const parsed = storeTemplateDataSchema.safeParse(data);
    return typeof id === "string" && typeof name === "string" && parsed.success ? [{ id, name, data: parsed.data }] : [];
  });
}

export async function listStoreTemplates(prisma: PrismaClient, userId: string): Promise<StoreTemplate[]> {
  const row = await prisma.platform_settings.findUnique({ where: { key: key(userId) }, select: { value_json: true } });
  return parseStoreTemplates(row?.value_json);
}

async function changeList(prisma: PrismaClient, userId: string, change: (list: StoreTemplate[]) => StoreTemplate[]) {
  return prisma.$transaction(async (tx) => {
    const k = key(userId);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${k}))`;
    const row = await tx.platform_settings.findUnique({ where: { key: k }, select: { value_json: true } });
    const next = change(parseStoreTemplates(row?.value_json));
    const value_json = next as unknown as Prisma.InputJsonValue;
    await tx.platform_settings.upsert({
      where: { key: k },
      create: { key: k, value_json, updated_by_id: userId },
      update: { value_json, updated_by_id: userId }
    });
    return next;
  });
}

/** Saving under a name that already exists updates that template. */
export async function saveStoreTemplate(prisma: PrismaClient, userId: string, input: { name?: unknown; data?: unknown }) {
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/gu, " ") : "";
  if (!name) throw new StoreTemplateError("Введите название шаблона.");
  if (name.length > STORE_TEMPLATE_NAME_MAX) throw new StoreTemplateError(`Название — до ${STORE_TEMPLATE_NAME_MAX} символов.`);
  const parsed = storeTemplateDataSchema.safeParse(input.data);
  if (!parsed.success) throw new StoreTemplateError("Выберите площадки и страны.");
  return changeList(prisma, userId, (list) => {
    const saved = { id: randomUUID() as string, name, data: parsed.data };
    const index = list.findIndex((item) => item.name.toLowerCase() === name.toLowerCase());
    if (index >= 0) return list.map((item, i) => (i === index ? { ...saved, id: item.id } : item));
    if (list.length >= STORE_TEMPLATES_LIMIT) {
      throw new StoreTemplateError(`Можно хранить до ${STORE_TEMPLATES_LIMIT} шаблонов. Удалите ненужный.`);
    }
    return [...list, saved];
  });
}

export async function deleteStoreTemplate(prisma: PrismaClient, userId: string, templateId: string) {
  return changeList(prisma, userId, (list) => list.filter((item) => item.id !== templateId));
}
