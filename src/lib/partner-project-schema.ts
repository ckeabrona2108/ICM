import { z } from "zod";

export const PROJECT_STATUS_LABELS = {
  awaiting_confirmation: "Ожидает подтверждения",
  awaiting_sources: "Ожидаются исходники",
  in_progress: "В работе",
  in_review: "На согласовании",
  changes_requested: "Требуются изменения",
  master_approved: "Финальный мастер утверждён",
  completed: "Завершён",
  cancelled: "Отменён"
} as const;
export type ProjectStatus = keyof typeof PROJECT_STATUS_LABELS;
export const PROJECT_TRANSITIONS: Record<ProjectStatus, readonly ProjectStatus[]> = {
  awaiting_confirmation: ["cancelled"],
  awaiting_sources: ["in_progress", "cancelled"],
  in_progress: ["awaiting_sources", "cancelled"],
  in_review: ["cancelled"],
  changes_requested: ["in_progress", "cancelled"],
  master_approved: ["completed", "cancelled"],
  completed: [],
  cancelled: []
};
export function projectTransitions(status: ProjectStatus, internal: boolean): readonly ProjectStatus[] {
  if (internal && status === "awaiting_confirmation") return ["in_progress", "cancelled"];
  if (internal && ["in_progress", "changes_requested", "in_review"].includes(status)) {
    return [...PROJECT_TRANSITIONS[status], "completed"];
  }
  return PROJECT_TRANSITIONS[status];
}

const statuses = Object.keys(PROJECT_STATUS_LABELS) as [ProjectStatus, ...ProjectStatus[]];
const uuid = z.string().uuid();
const fileKind = z.enum(["source", "reference", "result", "version"]);
const deadline = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).refine((value) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
});
export const MAX_PROJECT_FILE_BYTES = 200 * 1024 * 1024;

export const projectsAction = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"), title: z.string().trim().min(1).max(120), description: z.string().trim().max(2500),
    deadline: deadline.optional(), requestId: uuid.optional(), email: z.string().email().max(254).trim().toLowerCase().optional()
  }),
  z.object({ action: z.literal("join"), token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u) })
]);

export const projectAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("message"), body: z.string().trim().max(4000), attachmentIds: z.array(uuid).max(6).default([]) }),
  z.object({ action: z.literal("status"), status: z.enum(statuses) }),
  z.object({ action: z.literal("propose"), fileId: uuid }),
  z.object({ action: z.literal("review"), fileId: uuid, decision: z.enum(["approve", "changes"]), comment: z.string().trim().max(2500) }),
  z.object({ action: z.literal("upload"), name: z.string().min(1).max(255), sizeBytes: z.number().int().positive().max(MAX_PROJECT_FILE_BYTES),
    mime: z.string().max(150), kind: fileKind, label: z.string().trim().max(120), comment: z.string().trim().max(2500) }),
  z.object({ action: z.literal("finish_upload"), fileId: uuid }),
  z.object({ action: z.literal("rename_file"), fileId: uuid, label: z.string().trim().min(1).max(120) }),
  z.object({ action: z.literal("invite_again") }),
  z.object({ action: z.literal("release") }),
  z.object({ action: z.literal("label_offer") }),
  z.object({ action: z.literal("label_answer"), accept: z.boolean() })
]);
export type ProjectsAction = z.infer<typeof projectsAction>;
export type ProjectAction = z.infer<typeof projectAction>;

export function partnerWorkspaceEnabled() {
  return process.env.PARTNERS_V2_ENABLED === "true" && process.env.PARTNER_REQUESTS_ENABLED === "true"
    && process.env.PARTNER_WORKSPACE_ENABLED === "true";
}
