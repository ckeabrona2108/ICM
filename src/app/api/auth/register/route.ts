import { Prisma } from "@prisma/client";
import { deliverPartnerWebhookSafe } from "@/lib/partner-platform-webhooks";
import { NextResponse } from "next/server";
import { z } from "zod";

import { hashPassword } from "@/lib/password";
import { notifyUserRegistered } from "@/lib/account-lifecycle-notifications";
import { createLegacyUser, findLegacyUserByEmail, isMissingCanonicalUserTable } from "@/lib/legacy-user-store";
import { prisma } from "@/lib/prisma";
import { bindReferralAfterSignUp } from "@/lib/referral-binding";
import { isAnyPrismaColumnMissingError } from "@/lib/prisma-errors";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";
import { ARTIST_PROFILE_TYPES } from "@/lib/artist-profile-type";
import { readPartnerSlugFromHost, refreshConnectedPartnerDomains } from "@/lib/partner-account";
import { addPartnerPlatformMember, getOpenPartnerPlatformBySlug } from "@/lib/partner-platform";
import { notifyPlatformSignupSafe } from "@/lib/partner-platform-notify";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  stageName: z.string().trim().max(120).optional(),
  artistProfileType: z.enum(ARTIST_PROFILE_TYPES).default("artist"),
  email: z.string().email().transform((value) => value.trim().toLowerCase()),
  password: z.string().min(8).max(128),
  referralCode: z.string().trim().max(32).optional()
});

export async function POST(request: Request) {
  const limited = enforceRateLimit({
    key: `auth:register:${getRequestIp(request)}`,
    limit: 5,
    windowMs: 60 * 60_000
  });
  if (limited) return limited;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: "Проверьте заполнение полей" }, { status: 400 });
  }

  // On a partner's address the artist signs up to the partner's platform, if it is open.
  await refreshConnectedPartnerDomains(prisma);
  const hostSlug = readPartnerSlugFromHost(request.headers.get("host"));
  const platformPartner = hostSlug ? await getOpenPartnerPlatformBySlug(prisma, hostSlug) : null;
  if (hostSlug && !platformPartner) {
    return NextResponse.json({ error: "Регистрация на этой платформе сейчас закрыта." }, { status: 403 });
  }

  const { email, password, artistProfileType } = parsed.data;
  const profileName = (parsed.data.stageName || parsed.data.name).trim();

  const existing = await prisma.user.findFirst({
    where: {
      email: {
        equals: email,
        mode: "insensitive"
      }
    },
    select: { id: true }
  }).catch(async (error) => {
    if (!isMissingCanonicalUserTable(error)) throw error;
    const legacyUser = await findLegacyUserByEmail(prisma, email);
    return legacyUser ? { id: legacyUser.id } : null;
  });
  if (existing) {
    return NextResponse.json({ error: "Пользователь с таким email уже существует" }, { status: 409 });
  }

  const passwordHash = await hashPassword(password);

  let user: { id: string; email: string; name: string };
  try {
    user = await prisma.user.create({
      data: {
        email,
        name: profileName,
        password: passwordHash,
        artistProfileType
      },
      select: {
        id: true,
        email: true,
        name: true
      }
    });
  } catch (error) {
    if (isMissingCanonicalUserTable(error)) {
      try {
        const legacyUser = await createLegacyUser(prisma, {
          email,
          name: profileName,
          passwordHash,
          artistProfileType
        });
        user = {
          id: legacyUser.id,
          email: legacyUser.email,
          name: legacyUser.name
        };
      } catch (legacyError) {
        if (
          legacyError instanceof Prisma.PrismaClientKnownRequestError &&
          legacyError.code === "P2002"
        ) {
          return NextResponse.json({ error: "Пользователь с таким email уже существует" }, { status: 409 });
        }
        throw legacyError;
      }
    } else if (
      isAnyPrismaColumnMissingError(error, [
        "user.artistProfileType",
        "artistProfileType",
        "user.aiTokenBalance",
        "aiTokenBalance",
        "user.aiPendingTokenBalance",
        "aiPendingTokenBalance"
      ])
    ) {
      let rows: Array<{ id: string; email: string; name: string }>;
      try {
        rows = await prisma.$queryRaw<Array<{ id: string; email: string; name: string }>>(Prisma.sql`
          INSERT INTO "icecream"."user" ("email", "name", "password", "artistProfileType")
          VALUES (${email}, ${profileName}, ${passwordHash}, ${artistProfileType})
          RETURNING "id", "email", "name"
        `);
      } catch (artistProfileTypeError) {
        if (
          !isAnyPrismaColumnMissingError(artistProfileTypeError, [
            "user.artistProfileType",
            "artistProfileType"
          ])
        ) {
          throw artistProfileTypeError;
        }
        rows = await prisma.$queryRaw<Array<{ id: string; email: string; name: string }>>(Prisma.sql`
          INSERT INTO "icecream"."user" ("email", "name", "password")
          VALUES (${email}, ${profileName}, ${passwordHash})
          RETURNING "id", "email", "name"
        `);
      }

      const createdUser = rows[0];
      if (!createdUser) {
        return NextResponse.json({ error: "Не удалось создать аккаунт" }, { status: 500 });
      }
      user = createdUser;
    } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Пользователь с таким email уже существует" }, { status: 409 });
    } else {
      console.error("[auth/register] create failed", error);
      return NextResponse.json({ error: "Не удалось создать аккаунт" }, { status: 500 });
    }
  }

  if (platformPartner) {
    await addPartnerPlatformMember(prisma, { userId: user.id, partnerId: platformPartner.id });
    await notifyPlatformSignupSafe({ partner: platformPartner, artistUserId: user.id, artistName: user.name });
    await deliverPartnerWebhookSafe(prisma, {
      partnerId: platformPartner.id,
      event: "artist.joined",
      data: { artistId: user.id, name: user.name, email: user.email }
    });
  } else {
    await notifyUserRegistered(prisma, user.id);
    await bindReferralAfterSignUp(user.id, parsed.data.referralCode);
  }

  return NextResponse.json(
    {
      ok: true,
      user
    },
    { status: 201 }
  );
}
