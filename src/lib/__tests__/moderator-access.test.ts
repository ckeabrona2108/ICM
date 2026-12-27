import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { authOptions } from "@/lib/auth";
import { inviteModerator, isActiveModerator, ModeratorInviteError } from "@/lib/moderator-access";
import { prisma } from "@/lib/prisma";
import { buildReleaseSubmittedEmail, emailModeratorsReleaseSubmitted } from "@/lib/release-submitted-notice";
import { MODERATOR_SECTIONS } from "@/lib/staff-role";

const PAGES = "src/app/(admin)/admin";
const API = "src/app/api/admin";
/** What a moderator may call: the requests of their sections, and signing out. */
const MODERATOR_API = ["releases", "gut", "video-shots", "partner-codes", "support/tickets", "verification", "playlists", "moderation-report/download"];

function files(root: string, name: string): string[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => path.basename(file) === name);
}
const inside = (file: string, sections: string[]) => sections.some((section) => file.startsWith(`${section}/`));

test("every admin page checks access itself, and only the moderator's sections let a moderator in", () => {
  const sections = MODERATOR_SECTIONS.map((section) => section.replace("/admin/", ""));
  for (const file of files(PAGES, "page.tsx")) {
    // A client page is guarded by the layout next to it.
    const source = file === "playlists/page.tsx" ? readFileSync(`${PAGES}/playlists/layout.tsx`, "utf8") : readFileSync(`${PAGES}/${file}`, "utf8");
    if (inside(file, sections)) {
      assert.match(source, /await requireStaffPage\(\)/u, file);
    } else {
      assert.match(source, /await requireAdminPage\(\)|role !== "ADMIN"/u, file);
      assert.doesNotMatch(source, /requireStaffPage/u, file);
    }
  }
});

test("only the moderator's own requests accept a moderator", () => {
  for (const file of files(API, "route.ts")) {
    const source = readFileSync(`${API}/${file}`, "utf8");
    const open = /isModerationStaff|canManageReleases/u.test(source);
    if (file === "logout/route.ts") continue;
    assert.equal(open, inside(file, MODERATOR_API), file);
  }
});

type Access = { activated_at: Date | null } | null;
const accessDb = (row: Access) => ({ moderator_access: { findUnique: async () => row } }) as never;

test("an invitation gives nothing until the password is set, and a failed check gives nothing", async () => {
  assert.equal(await isActiveModerator(accessDb(null), "u"), false);
  assert.equal(await isActiveModerator(accessDb({ activated_at: null }), "u"), false);
  assert.equal(await isActiveModerator(accessDb({ activated_at: new Date() }), "u"), true);
  const original = console.error;
  console.error = () => {};
  try {
    const broken = { moderator_access: { findUnique: async () => { throw new Error("down"); } } } as never;
    assert.equal(await isActiveModerator(broken, "u"), false);
  } finally {
    console.error = original;
  }
});

test("a signed-in moderator loses the role as soon as the access is removed", async () => {
  const table = prisma.moderator_access as unknown as { findUnique: unknown };
  const original = table.findUnique;
  const roleFor = async (role: string, row: Access) => {
    table.findUnique = async () => row;
    const session = await authOptions.callbacks!.session!({ session: { user: {} }, token: { sub: "u", role } } as never);
    return (session.user as { role: string }).role;
  };
  try {
    assert.equal(await roleFor("MODERATOR", { activated_at: new Date() }), "MODERATOR");
    assert.equal(await roleFor("MODERATOR", null), "USER");
    assert.equal(await roleFor("ADMIN", null), "ADMIN");
    assert.equal(await roleFor("USER", { activated_at: new Date() }), "USER");
  } finally {
    table.findUnique = original;
  }
});

test("an admin cannot be invited", async () => {
  const db = { user: { findMany: async () => [] } } as never;
  await assert.rejects(
    inviteModerator(db, { email: "Boss@example.test", invitedBy: "a", baseUrl: "https://x.test", isAdminEmail: (email) => email === "boss@example.test" }, async () => {}),
    ModeratorInviteError
  );
});

test("each moderator gets a letter, and one failed letter does not stop the others", async () => {
  const sent: string[] = [];
  const db = { moderator_access: { findMany: async () => ["a@x.test", "b@x.test"].map((email) => ({ user: { email } })) } } as never;
  const original = console.error;
  console.error = () => {};
  try {
    await emailModeratorsReleaseSubmitted(
      { releaseId: "r1", releaseTitle: "Полночь", artistName: "Алекс" },
      { prisma: db, send: async ({ to }) => { sent.push(String(to)); if (to === "a@x.test") throw new Error("smtp"); return true; } }
    );
  } finally {
    console.error = original;
  }
  assert.deepEqual(sent, ["a@x.test", "b@x.test"]);
});

test("the letter names the release, links to it and escapes the artist's text", () => {
  const letter = buildReleaseSubmittedEmail({ releaseId: "r1", releaseTitle: "<b>Hit</b>", artistName: "A\nB", newArtists: ["C"] });
  assert.match(letter.text, /\/admin\/releases\/r1/u);
  assert.match(letter.html, /&lt;b&gt;Hit/u);
  assert.doesNotMatch(letter.subject, /\n/u);
  assert.match(letter.text, /новая карточка: C/u);
});
