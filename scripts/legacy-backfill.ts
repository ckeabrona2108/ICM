/**
 * ICECREAMMUSIC LEGACY — historical backfill CLI.
 *
 *   npx tsx scripts/legacy-backfill.ts                       # dry run, all artists and partners (read only)
 *   npx tsx scripts/legacy-backfill.ts --scope artists --limit 200
 *   npx tsx scripts/legacy-backfill.ts --user <uuid>         # one artist
 *   npx tsx scripts/legacy-backfill.ts --partner <uuid>      # one partner account
 *   npx tsx scripts/legacy-backfill.ts --after ARTIST:<uuid> # resume after a cursor
 *   npx tsx scripts/legacy-backfill.ts --apply --confirm-production   # writes (needs the migration + owner's OK)
 *
 * The report (JSON + summary) goes to output/legacy/backfill-<timestamp>.json.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { PrismaClient } from "@prisma/client";

import { runBackfill, type BackfillOptions } from "../src/lib/legacy/backfill";

async function main() {
  const { values } = parseArgs({
    options: {
      apply: { type: "boolean" },
      "confirm-production": { type: "boolean" },
      user: { type: "string" },
      partner: { type: "string" },
      scope: { type: "string" },
      batch: { type: "string" },
      "pause-ms": { type: "string" },
      after: { type: "string" },
      limit: { type: "string" }
    }
  });
  if (values.apply && !values["confirm-production"]) {
    console.error("--apply пишет в базу. Добавьте --confirm-production только после разрешения владельца проекта.");
    process.exit(2);
  }
  const { user, partner, scope } = values;
  if ((user !== undefined && partner !== undefined) || (scope !== undefined && (user !== undefined || partner !== undefined))) {
    throw new Error("Укажите либо --scope, либо одного владельца через --user или --partner.");
  }
  const options: BackfillOptions = {
    scope: user !== undefined || partner !== undefined ? "one" : ((scope as BackfillOptions["scope"]) ?? "all"),
    ownerType: user !== undefined ? "ARTIST" : partner !== undefined ? "PARTNER" : undefined,
    ownerId: user ?? partner,
    dryRun: !values.apply,
    batchSize: Number(values.batch ?? 50),
    pauseMs: Number(values["pause-ms"] ?? 250),
    after: values.after,
    limit: values.limit === undefined ? undefined : Number(values.limit),
    onProgress: (line) => console.log(line)
  };

  const prisma = new PrismaClient();
  const started = Date.now();
  try {
    const report = await runBackfill(prisma, options);
    const dir = join(process.cwd(), "output", "legacy");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `backfill-${options.dryRun ? "dry-run" : "apply"}-${new Date().toISOString().replace(/[:.]/gu, "-")}.json`);
    writeFileSync(file, JSON.stringify({ options: { ...options, onProgress: undefined }, durationMs: Date.now() - started, ...report }, null, 2));
    const top = Object.entries(report.byAchievement).sort((a, b) => b[1] - a[1]).slice(0, 15);
    console.log(`\n${options.dryRun ? "DRY RUN — ничего не записано" : "APPLY"}: ${report.processed} владельцев, ${report.failed} ошибок, ${(Date.now() - started) / 1000} c`);
    console.log(`XP всего: ${report.xpTotal}; уровни после: ${JSON.stringify(report.levels)}`);
    console.log("Чаще всего:", top.map(([id, count]) => `${id}×${count}`).join(", "));
    console.log("Недоступные источники:", JSON.stringify(report.unavailableMetrics));
    console.log(`Курсор для продолжения: ${report.cursor ?? "—"}`);
    console.log(`Отчёт: ${file}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
