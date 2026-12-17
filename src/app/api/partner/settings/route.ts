import { NextResponse } from "next/server";
import { z } from "zod";

import {
  completePartnerOnboarding,
  ONBOARDING_API_OPTIONS,
  ONBOARDING_ARTIST_OPTIONS,
  ONBOARDING_RELEASE_OPTIONS,
  PARTNER_RELEASE_CHANNELS,
  PARTNER_RELEASE_MODES,
  PartnerOnboardingError,
  readPartnerStudioAvailability,
  type OnboardingApiAnswer,
  type PartnerReleaseChannel,
  type PartnerReleaseMode
} from "@/lib/partner-onboarding";
import { SPECIALTIES } from "@/lib/partner-showcase-schema";
import { requirePartner } from "@/lib/partner-studio-auth";
import { prisma } from "@/lib/prisma";

const inputSchema = z.object({
  brandName: z.string().trim().min(2, "Введите имя или название партнёра.").max(80),
  specialties: z.array(z.enum(SPECIALTIES)).min(1, "Выберите хотя бы одно направление.").max(SPECIALTIES.length),
  releaseMode: z.custom<PartnerReleaseMode>((value) => PARTNER_RELEASE_MODES.some(({ id }) => id === value)),
  releaseChannel: z.custom<PartnerReleaseChannel>((value) => PARTNER_RELEASE_CHANNELS.some(({ id }) => id === value)).nullable(),
  wantsApi: z.custom<OnboardingApiAnswer>((value) => ONBOARDING_API_OPTIONS.some(({ id }) => id === value)).nullable(),
  releasesPerMonth: z.enum(ONBOARDING_RELEASE_OPTIONS).nullable(),
  artistsPerMonth: z.enum(ONBOARDING_ARTIST_OPTIONS).nullable()
});

export async function PUT(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Настройки доступны в активном партнёрском кабинете.");
  if ("error" in auth) return auth.error;
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Ожидается запрос в формате JSON." }, { status: 415 });
  }
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    const issue = input.error.issues[0];
    const error = issue?.path[0] === "releaseMode" ? "Выберите, как вы выпускаете музыку." : issue?.message;
    return NextResponse.json({ error: error ?? "Проверьте ответы и попробуйте ещё раз." }, { status: 400 });
  }
  try {
    const state = await prisma.$transaction(async (db) => {
      const setup = await completePartnerOnboarding(db, {
        partnerId: auth.partner.id, userId: auth.userId, currentBrandName: auth.partner.brandName, input: input.data
      });
      const studioAvailable = await readPartnerStudioAvailability(db, auth.partner.id, setup);
      return { setup, studioAvailable };
    });
    return NextResponse.json(state, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof PartnerOnboardingError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("[partner/settings] save failed", error);
    return NextResponse.json({ error: "Не удалось сохранить настройки. Попробуйте ещё раз." }, { status: 500 });
  }
}
