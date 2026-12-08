/**
 * Daily (idempotent) check of the partners' monthly minimum: on the first run of a new month it
 * looks at the month that just ended, warns partners who fell short and switches partner mode off
 * for those short two months in a row. Messages go to the cabinet bell, email and messengers.
 */
import type { PrismaClient } from "@prisma/client";

import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { PARTNER_MONTHLY_MINIMUM, runPartnerMonthlyCheck } from "@/lib/partner-account";

const MONTHS = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];

function monthName(month: string): string {
  return MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
}

export async function runPartnerMonthlyJob(prisma: PrismaClient, now: Date = new Date()) {
  return runPartnerMonthlyCheck(prisma, {
    now,
    notify: async ({ partner, outcome, accepted, month }) => {
      const warn = outcome === "warn";
      await deliverUserNotificationSafely(prisma, {
        id: `partner-${outcome}-${partner.id}-${month}`,
        userId: partner.userId,
        kind: warn ? "partner_minimum_warning" : "partner_disabled",
        title: warn ? "Партнёрский кабинет: план месяца не выполнен" : "Партнёрский кабинет выключен",
        message: warn
          ? `В ${monthName(month)} принято ${accepted} из ${PARTNER_MONTHLY_MINIMUM} релизов. Если и в этом месяце будет меньше ${PARTNER_MONTHLY_MINIMUM}, кабинет станет обычным, а загрузка — платной.`
          : `Второй месяц подряд принято меньше ${PARTNER_MONTHLY_MINIMUM} релизов (в ${monthName(month)} — ${accepted}). Кабинет стал обычным: все релизы на месте, новые оплачиваются по тарифам.`,
        href: warn ? "/dashboard/partner" : "/dashboard/subscription",
        sendTelegram: true,
        sendVk: true,
        resetReadState: true
      });
    }
  });
}
