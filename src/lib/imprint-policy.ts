import { z } from "zod";

export const DEFAULT_IMPRINT = "ICECREAMMUSIC";
export const imprintStatuses = {
  UNSET: "Не настроен", PENDING: "На проверке", CHANGES: "Требуются изменения",
  APPROVED: "Одобрен", REJECTED: "Отклонён", SUSPENDED: "Приостановлен"
};
export type ImprintStatus = keyof typeof imprintStatuses;
export type ImprintRow = {
  active: boolean;
  status: ImprintStatus;
  reason: string | null;
  name: string | null;
  revision: number;
  basis: string;
};

export class ImprintError extends Error {}

export function validImprintName(name: string) {
  if (!/^[\p{L}\p{N}][\p{L}\p{N} '&().’-]{1,79}$/u.test(name) || /\d{8}|\.{2}|\.\p{L}{2,}/u.test(name)) return false;
  // Manual proof of ownership and supplier review are still mandatory.
  const key = name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return !/(icecreammusic|sony|universal|warner|spotify|applemusic|zvonko|звoнко|звонко|сонимьюзик|porn|порно|nazi)/u.test(key);
}

const name = z.string().max(120).transform(value => value.normalize("NFKC").replace(/ +/g, " ").trim())
  .refine(validImprintName, "Проверьте название, символы и права на бренд.");
const revision = z.number().int().positive();
export const userImprintCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit"), revision, name, rights: z.literal(true) }).strict(),
  z.object({ action: z.literal("reset"), revision }).strict()
]);
export const thresholdValue = z.number().int().min(1).max(9_999_999_999);
export const adminImprintCommand = z.union([
  z.object({ action: z.literal("threshold"), threshold: thresholdValue }).strict(),
  z.object({
    action: z.enum(["approve","changes","reject","suspend","grant","revoke"]),
    userId: z.string().uuid(), revision: revision.optional(), reason: z.string().trim().min(1).max(500)
  }).strict()
]);
export type UserCommand = z.infer<typeof userImprintCommand>;
export type AdminCommand = z.infer<typeof adminImprintCommand>;

export function approvedImprint(row: ImprintRow | undefined) {
  return row?.active && row.status === "APPROVED" && row.name && validImprintName(row.name) ? row.name : null;
}

export function transitionImprint(row: ImprintRow, command: UserCommand | Exclude<AdminCommand, { action: "threshold" }>): ImprintRow {
  if (row.revision !== command.revision) throw new ImprintError("Данные изменились. Обновите страницу.");
  const next = { ...row, revision: row.revision + 1 };
  if (command.action === "grant" || command.action === "revoke") {
    return { ...next, active: command.action === "grant", basis: command.action === "grant" ? "ADMIN" : "REVOKED" };
  }
  if (!row.active) throw new ImprintError("Нет доступа к собственному импринту.");
  if (command.action === "submit" || command.action === "reset") {
    if (row.status === "SUSPENDED") throw new ImprintError("Использование приостановлено.");
    return command.action === "submit"
      ? { ...next, name: command.name, status: "PENDING", reason: null }
      : { ...next, name: null, status: "UNSET", reason: null };
  }
  const allowed = command.action === "suspend" ? row.status === "APPROVED" : ["PENDING","SUSPENDED"].includes(row.status);
  if (!allowed || !row.name || (command.action === "approve" && !validImprintName(row.name))) {
    throw new ImprintError("Решение недоступно для этой заявки.");
  }
  const status = { approve: "APPROVED", changes: "CHANGES", reject: "REJECTED", suspend: "SUSPENDED" } as const;
  return { ...next, status: status[command.action], reason: command.reason };
}
