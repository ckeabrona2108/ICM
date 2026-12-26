/**
 * Loaded before every unit test (npm test). @prisma/client reads the project's .env on import, so
 * without this a test could write to the live database and storage or send real emails and bot messages.
 * A variable that is already set is never replaced by .env, so every secret is set to an empty value
 * and the database to an address where nothing listens.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

const roots = new Set([process.cwd()]);
// In a git worktree node_modules is a link to the main checkout, and so is the .env that gets read.
try {
  roots.add(dirname(realpathSync(join(process.cwd(), "node_modules"))));
} catch {}

for (const root of roots) {
  for (const name of [".env", ".env.local"]) {
    const file = join(root, name);
    if (!existsSync(file)) continue;
    for (const match of readFileSync(file, "utf8").matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gmu)) {
      if (match[1] !== "NODE_ENV") process.env[match[1]] = "";
    }
  }
}
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:9/test";
process.env.DIRECT_URL = process.env.DATABASE_URL;
// An address must stay an address: some modules parse it on import.
process.env.NEXTAUTH_URL = "http://localhost:3000";
