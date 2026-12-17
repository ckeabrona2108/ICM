import type { PrismaClient } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import {
  adjustXp,
  grantAchievement,
  grantReward,
  LegacyAdminError,
  recheckOwner,
  revokeAchievement,
  updateDefinition,
  updateRewardSetting
} from "@/lib/legacy/admin";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const owner = { ownerType: z.enum(["ARTIST", "PARTNER"]), ownerId: z.string().uuid().transform((id) => id.toLowerCase()) };
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("grant"), ...owner, achievementId: z.string().max(8), reason: z.string() }),
  z.object({ action: z.literal("revoke"), ...owner, achievementId: z.string().max(8), reason: z.string() }),
  z.object({ action: z.literal("adjust"), ...owner, delta: z.number(), reason: z.string() }),
  z.object({ action: z.literal("recheck"), ...owner }),
  z.object({ action: z.literal("definition"), achievementId: z.string().max(8), patch: z.record(z.unknown()), reason: z.string() }),
  z.object({ action: z.literal("reward_setting"), rewardKey: z.string().max(40), enabled: z.boolean(), terms: z.string().optional(), limit: z.number().int().optional(), reason: z.string() }),
  z.object({ action: z.literal("grant_reward"), ...owner, rewardKey: z.string().max(40), reason: z.string() })
]);

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 });
  const db = prisma as unknown as PrismaClient;
  const adminId = auth.session.user.id;
  const body = parsed.data;
  try {
    switch (body.action) {
      case "grant":
        return NextResponse.json({ result: await grantAchievement(db, { ...body, adminId }) });
      case "revoke":
        return NextResponse.json({ result: await revokeAchievement(db, { ...body, adminId }) });
      case "adjust":
        return NextResponse.json({ result: await adjustXp(db, { ...body, adminId }) });
      case "recheck":
        return NextResponse.json({ result: await recheckOwner(db, { ...body, adminId }) });
      case "definition":
        return NextResponse.json({ result: await updateDefinition(db, { ...body, adminId }) });
      case "reward_setting":
        await updateRewardSetting(db, { ...body, adminId });
        return NextResponse.json({ ok: true });
      case "grant_reward":
        await grantReward(db, { ...body, adminId });
        return NextResponse.json({ ok: true });
    }
  } catch (error) {
    if (error instanceof LegacyAdminError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[legacy-admin] action failed", error);
    return NextResponse.json({ error: "Не удалось выполнить действие" }, { status: 500 });
  }
}
