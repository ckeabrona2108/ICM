import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import {
  experienceDraft,
  surveySchema,
  type ExperienceDraft,
  type Survey,
} from "./partner-experience";

const draftKey = (partnerId: string) => "partner_experience:" + partnerId;
const surveyKey = (partnerId: string) => "partner_survey:" + partnerId;
export async function readExperience(id: string) {
  const rows = await prisma.platform_settings.findMany({
    where: { key: { in: [draftKey(id), surveyKey(id)] } },
    select: { key: true, value_json: true },
  });
  const draftRow = rows.find((row) => row.key === draftKey(id))?.value_json;
  const draft = experienceDraft.safeParse(draftRow);
  const survey = surveySchema.safeParse(
    rows.find((row) => row.key === surveyKey(id))?.value_json ?? draftRow,
  );
  return {
    draft: draft.success ? draft.data : null,
    survey: survey.success ? survey.data : undefined,
  };
}
function write(key: string, data: ExperienceDraft | Survey) {
  const value_json = data as Prisma.InputJsonValue;
  return prisma.platform_settings.upsert({
    where: { key },
    create: { id: crypto.randomUUID(), key, value_json },
    update: { value_json },
  });
}
export async function storeExperience(id: string, data: ExperienceDraft) {
  await write(draftKey(id), data);
}
export async function finishExperience(id: string, survey?: Survey) {
  await prisma.$transaction([
    ...(survey ? [write(surveyKey(id), survey)] : []),
    prisma.platform_settings.deleteMany({ where: { key: draftKey(id) } }),
  ]);
}
