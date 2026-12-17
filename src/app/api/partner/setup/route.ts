import { NextResponse } from "next/server";

import { finishExperience } from "@/lib/partner-experience-server";
import { readStudioSettings, writeStudioSettings } from "@/lib/partner-studio";
import { completePartnerOnboarding, readPartnerOnboarding } from "@/lib/partner-onboarding";
import { ShowcaseError, readShowcaseCabinet, updateShowcase } from "@/lib/partner-showcase";
import { profileSchema, serviceSchema, showcaseSlug } from "@/lib/partner-showcase-schema";
import { buildSetupProfile, buildSetupService, setupSchema } from "@/lib/partner-setup";
import { requirePartner } from "@/lib/partner-studio-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * The partner's first-visit setup: saves the answers, fills the showcase profile and services
 * from them and sends the showcase for review. Running it again updates the same services.
 */
export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;

  const parsed = setupSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Проверьте ответы." }, { status: 400 });
  }
  const answers = parsed.data;
  const { partner, userId } = auth;

  try {
    const current = await readShowcaseCabinet(partner.id);
    const slug = showcaseSlug.safeParse(partner.slug).success ? partner.slug : `${partner.slug}-studio`.slice(0, 50);
    const profile = profileSchema.safeParse(buildSetupProfile(answers, { slug, prior: current.draft, accountEmail: null }));
    if (!profile.success) {
      const issue = profile.error.issues[0];
      const message = issue?.path[0] === "contacts" ? "Проверьте контакты: Telegram, email или телефон." : issue?.message;
      return NextResponse.json({ error: message ?? "Проверьте ответы." }, { status: 400 });
    }
    const services = answers.services.map((service, index) => serviceSchema.safeParse(buildSetupService(service, index, answers.workMode)));
    const broken = services.find((service) => !service.success);
    if (broken && !broken.success) {
      return NextResponse.json({ error: `Услуга: ${broken.error.issues[0]?.message ?? "проверьте цену"}` }, { status: 400 });
    }

    if (answers.details?.studio && !answers.specialties.includes("Студия звукозаписи")) {
      throw new ShowcaseError(400, "Выберите направление «Студия звукозаписи».");
    }
    await updateShowcase(partner, { action: "saveProfile", profile: profile.data }, answers.details?.portfolio);
    const existing = new Map(current.services.filter((service) => !service.archived).map((service) => [service.slug, service.id]));
    for (const result of services) {
      if (!result.success) continue;
      await updateShowcase(partner, { action: "saveService", id: existing.get(result.data.slug), service: result.data });
    }
    const studio = answers.details?.studio;
    if (studio) {
      const prior = await readStudioSettings(prisma, partner.id);
      const lines = (text: string) => text.split(/[,\n]/u).map((part) => part.trim()).filter(Boolean);
      const names = new Set(prior.services.map(({ title }) => title));
      const newServices = [...new Set(lines(studio.services ?? ""))].filter((title) => !names.has(title));
      await writeStudioSettings(prisma, { partnerId: partner.id, userId, value: {
        ...prior,
        title: studio.title || prior.title || answers.brandName,
        description: studio.description ?? prior.description,
        address: studio.address ?? prior.address,
        tagline: studio.format ?? prior.tagline,
        pricePerHour: studio.pricePerHour ?? prior.pricePerHour,
        photos: [...new Set([...prior.photos, ...(studio.photos ?? [])])],
        contacts: { ...prior.contacts, phone: studio.phone ?? prior.contacts.phone },
        services: [...prior.services, ...newServices.map((title) => ({ title, price: "" }))],
        equipment: studio.equipment === undefined && studio.instruments === undefined ? prior.equipment :
          [...prior.equipment, ...lines(studio.equipment ?? ""), ...lines(studio.instruments ?? "")]
      } });
    }
    const previous = await readPartnerOnboarding(prisma, partner.id);
    await completePartnerOnboarding(prisma, {
      partnerId: partner.id,
      userId,
      currentBrandName: partner.brandName,
      input: {
        brandName: answers.brandName,
        specialties: answers.specialties,
        wantsApi: previous?.wantsApi,
        releaseMode: answers.survey?.releaseMode ?? previous?.releaseMode,
        releaseChannel: answers.survey?.releaseChannel ?? previous?.releaseChannel,
        artistsPerMonth: answers.artistsPerMonth ?? previous?.artistsPerMonth,
        releasesPerMonth: answers.releasesPerMonth ?? previous?.releasesPerMonth
      }
    });
    const after = await readShowcaseCabinet(partner.id);
    if (answers.submitForReview && after.reviewStatus !== "suspended") await updateShowcase(partner, { action: "submit" });
    await finishExperience(partner.id, answers.survey);
    return NextResponse.json({ ok: true, reviewStatus: (await readShowcaseCabinet(partner.id)).reviewStatus });
  } catch (error) {
    if (error instanceof ShowcaseError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[partner/setup] save failed", error);
    return NextResponse.json({ error: "Не удалось сохранить. Попробуйте ещё раз." }, { status: 500 });
  }
}
