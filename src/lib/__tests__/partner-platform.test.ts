import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";

import { partnerSlugForCustomDomain } from "@/lib/partner-account";
import { generatePartnerApiKey, hashPartnerApiKey, authenticatePartnerApiKey } from "@/lib/partner-api-keys";
import { apiReleaseStatus } from "@/lib/partner-api-v1";
import {
  cleanHttpsUrl,
  cleanPartnerDomain,
  contractVersionOf,
  memberSignedCurrentContract,
  parsePartnerPlatformSettings,
  PartnerPlatformError,
  sealPartnerSecret,
  signableContract,
  unsealPartnerSecret
} from "@/lib/partner-platform";
import {
  nextSubmissionMark,
  partnerPlatformCommissionTier,
  partnerPlatformReleasePrice,
  PartnerPlatformReleaseError,
  readPartnerPlatformMark,
  withPartnerPlatformMark,
  type PartnerPlatformReleaseMark
} from "@/lib/partner-platform-release";
import { confirmArtistReleasePayment } from "@/lib/partner-platform-cashier";
import { buildTemplateContract, contractSummary } from "@/lib/partner-platform-contract";
import { PARTNER_DOMAIN_TARGET, partnerDomainPointsToUs } from "@/lib/partner-domain-connect";
import { rebrandMailText } from "@/lib/partner-platform-mail";
import { expenseBalances, parseMarks, setReleaseSplits, splitReportsByArtist } from "@/lib/partner-platform-payouts";
import { splitInviteText } from "@/lib/partner-platform-split-notify";
import type { PrismaClient } from "@prisma/client";
import { statementDocument } from "@/lib/partner-platform-statement";
import { robokassaResultSignature, tbankToken, verifyTbankNotification } from "@/lib/partner-platform-cashier-providers";
import { isPlatformArtistHiddenPath } from "@/lib/partner-platform-scope";
import { cleanWebhookUrl, signPartnerWebhook } from "@/lib/partner-platform-webhooks";
import { buildPartnerAccountPaymentUsage, mergeReleaseRolesPaymentUsage } from "@/lib/release-quota";
import { resolveReleasePartnerCommission } from "@/lib/tariff-commission";

process.env.PARTNER_PLATFORM_KEY = randomBytes(32).toString("base64");

const PARTNER = "2141e1b9-b4d0-4f8d-9cf3-67f3b69bfd94";
const ARTIST = "11111111-2222-4333-8444-555555555555";

function mark(patch: Partial<PartnerPlatformReleaseMark> = {}): PartnerPlatformReleaseMark {
  return {
    partnerId: PARTNER,
    artistUserId: ARTIST,
    state: "review",
    priceRub: 0,
    paid: null,
    pendingPayment: null,
    submittedAt: "2026-12-22T10:00:00.000Z",
    returnedReason: null,
    returnedAt: null,
    sentAt: null,
    ...patch
  };
}

test("a release with a price waits for payment; a free one goes straight to the partner's check", () => {
  assert.equal(nextSubmissionMark({ current: null, partnerId: PARTNER, artistUserId: ARTIST, priceRub: 500 }).state, "awaiting_payment");
  assert.equal(nextSubmissionMark({ current: null, partnerId: PARTNER, artistUserId: ARTIST, priceRub: 0 }).state, "review");
});

test("a paid release returned by the partner is not paid for again", () => {
  const paid = { providerPaymentId: "pay-1", amountRub: 500, paidAt: "2026-12-22T10:00:00.000Z" };
  const next = nextSubmissionMark({ current: mark({ state: "returned", paid, returnedReason: "обложка" }), partnerId: PARTNER, artistUserId: ARTIST, priceRub: 900 });
  assert.equal(next.state, "review");
  assert.equal(next.priceRub, 500);
  assert.deepEqual(next.paid, paid);
  assert.equal(next.returnedReason, null);
});

test("a release the partner already sent cannot be sent to him again", () => {
  assert.throws(() => nextSubmissionMark({ current: mark({ state: "sent" }), partnerId: PARTNER, artistUserId: ARTIST, priceRub: 0 }), PartnerPlatformReleaseError);
});

test("the mark survives a round trip through roles and keeps other roles", () => {
  const roles = withPartnerPlatformMark({ lifecycleState: "draft", other: 1 }, mark({ state: "awaiting_payment", priceRub: 300 }));
  assert.equal((roles as Record<string, unknown>).other, 1);
  assert.equal(readPartnerPlatformMark(roles)?.priceRub, 300);
  assert.equal(readPartnerPlatformMark({ partnerPlatform: { partnerId: PARTNER } }), null);
});

test("price follows the release type", () => {
  const prices = { single: 300, ep: 700, album: 1200 };
  assert.equal(partnerPlatformReleasePrice(prices, "single"), 300);
  assert.equal(partnerPlatformReleasePrice(prices, "ep"), 700);
  assert.equal(partnerPlatformReleasePrice(prices, "album"), 1200);
});

test("commission: 90% plans keep 10%, the lifetime plan keeps 5%", () => {
  const rate = (lifetime: boolean) =>
    resolveReleasePartnerCommission(
      mergeReleaseRolesPaymentUsage({}, buildPartnerAccountPaymentUsage({ partnerAccountId: PARTNER, tier: partnerPlatformCommissionTier(lifetime) }), {})
    )?.rate;
  assert.equal(rate(false), 0.1);
  assert.equal(rate(true), 0.05);
});

test("a sealed secret opens only for its own partner", () => {
  const sealed = sealPartnerSecret(PARTNER, "live_secret_value");
  assert.notEqual(sealed.includes("live_secret_value"), true);
  assert.equal(unsealPartnerSecret(PARTNER, sealed), "live_secret_value");
  assert.throws(() => unsealPartnerSecret(ARTIST, sealed));
});

test("a changed contract is a new version that members must sign again", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  const v1 = contractVersionOf("Текст 1", now);
  const v2 = contractVersionOf("Текст 2", now);
  assert.notEqual(v1, v2);
  const settings = parsePartnerPlatformSettings({ contract: { title: "Договор", text: "Текст 2", version: v2, review: { status: "approved" } } });
  const member = { userId: ARTIST, partnerId: PARTNER, contractVersion: v1, contractSignedAt: now.toISOString(), signedName: "Иван Петров", createdAt: now.toISOString() };
  assert.equal(memberSignedCurrentContract(member, settings), false);
  assert.equal(memberSignedCurrentContract({ ...member, contractVersion: v2 }, settings), true);
});

test("contract: a new version waits for our check, the approved one stays in force", () => {
  const live = { title: "Договор", text: "Старый", version: "v1", review: { status: "approved" } };
  const draft = { title: "Договор", text: "Новый", version: "v2", review: { status: "pending" } };
  const settings = parsePartnerPlatformSettings({ contract: draft, liveContract: live });
  assert.equal(settings.contract?.version, "v2");
  assert.equal(signableContract(settings)?.version, "v1");
  assert.equal(signableContract(parsePartnerPlatformSettings({ contract: draft })), null);
});

test("contract template: the label's share, term and company go into the text and the summary", () => {
  const terms = { artistShare: 65, termYears: 2, payoutPeriod: "half" as const };
  const text = buildTemplateContract({ brandName: "Northline", terms, template: { companyName: "ИП Северов С. С.", companyDetails: "ИНН 7700000000, Москва", city: "г. Москва" } });
  assert.match(text, /65% \(65 процентов\)/u);
  assert.match(text, /2 года/u);
  assert.match(text, /раз в полгода/u);
  assert.match(text, /ИП Северов С\. С\./u);
  assert.deepEqual(contractSummary(terms, "Northline").slice(0, 2), ["Вы получаете 65% дохода от своих релизов", "Выплаты раз в полгода, с отчётом по площадкам"]);
});

test("payouts: report lines split by the artist behind each UPC, at the contract or a personal share", () => {
  const A2 = "22222222-3333-4444-8555-666666666666";
  const quarters = splitReportsByArtist({
    reports: [
      {
        id: "r1",
        quarterLabel: "III квартал 2026",
        periodStart: "2026-07-01",
        items: [
          { platformName: "VK", upc: "0012345", releaseTitle: "A", amount: 100, streams: 10 },
          { platformName: "Яндекс", upc: "12345", releaseTitle: "A", amount: 50, streams: 5 },
          { platformName: "VK", upc: "999", releaseTitle: "B", amount: 40 },
          { platformName: "VK", upc: "777", releaseTitle: "чужой", amount: 1000 }
        ]
      }
    ],
    releases: [
      { id: "rel-a", title: "A", upc: "12345", artist_user_id: ARTIST, name: "Иван", email: "i@x.ru" },
      { id: "rel-b", title: "B", upc: "999", artist_user_id: A2, name: "Мира", email: "m@x.ru" }
    ],
    contractShare: 70,
    marks: { ...parseMarks({}), paid: { [`r1:${A2}`]: "2026-10-05T00:00:00Z" }, shares: { [A2]: 50 } }
  });
  assert.equal(quarters[0].income, 190);
  const ivan = quarters[0].lines.find((line) => line.artistUserId === ARTIST)!;
  const mira = quarters[0].lines.find((line) => line.artistUserId === A2)!;
  assert.equal(ivan.amount, 105);
  assert.equal(ivan.releases[0].streams, 15);
  assert.equal(ivan.platforms.length, 2);
  assert.equal(mira.amount, 20);
  assert.equal(mira.paidAt, "2026-10-05T00:00:00Z");
  assert.equal(quarters[0].labelKeeps, 65);
});

test("payouts: participants take their percent of the artist's money, expenses come back from the artist only", () => {
  const FEAT = "33333333-3333-4444-8555-666666666666";
  const report = (id: string, createdAt: string, amount: number) => ({ id, quarterLabel: id, periodStart: createdAt, createdAt, items: [{ platformName: "VK", upc: "1", releaseTitle: "A", amount }] });
  const marks = {
    ...parseMarks({}),
    splits: {
      "rel-a": [
        { id: "s1", name: "Бит Мастер", email: "beat@x.ru", role: "битмейкер", percent: 20 },
        { id: "s2", name: "Фит", email: "feat@x.ru", role: "фит", percent: 30 }
      ]
    },
    expenses: [
      { id: "e1", artistUserId: ARTIST, title: "Клип", amount: 50, createdAt: "2026-07-20T00:00:00Z", status: "confirmed" as const, decidedAt: "2026-08-01T00:00:00Z", declineReason: null, receiptUrl: null },
      // not confirmed by the artist, or declined: never taken back
      { id: "e2", artistUserId: ARTIST, title: "Промо", amount: 900, createdAt: "2026-07-21T00:00:00Z", status: "pending" as const, decidedAt: null, declineReason: null, receiptUrl: null },
      { id: "e3", artistUserId: ARTIST, title: "Студия", amount: 700, createdAt: "2026-07-22T00:00:00Z", status: "declined" as const, decidedAt: "2026-07-23T00:00:00Z", declineReason: "не было", receiptUrl: null }
    ]
  };
  const quarters = splitReportsByArtist({
    reports: [report("q2", "2026-07-15T00:00:00Z", 100), report("q3", "2026-10-15T00:00:00Z", 100)],
    releases: [{ id: "rel-a", title: "A", upc: "1", artist_user_id: ARTIST, name: "Иван", email: "i@x.ru" }],
    contractShare: 80,
    marks,
    membersByEmail: new Map([["feat@x.ru", { userId: FEAT, name: "Фит Артист" }]])
  });
  // newest first; q2 came before the expense, so nothing is taken from it
  const [q3, q2] = quarters;
  const owner2 = q2.lines.find((line) => line.role === "owner")!;
  assert.equal(owner2.gross, 40);
  assert.equal(owner2.recouped, 0);
  const owner3 = q3.lines.find((line) => line.role === "owner")!;
  assert.equal(owner3.gross, 40);
  assert.equal(owner3.recouped, 40);
  assert.equal(owner3.amount, 0);
  const beat = q3.lines.find((line) => line.partyKey === "e:beat@x.ru")!;
  assert.equal(beat.amount, 16);
  assert.equal(beat.artistUserId, null);
  const feat = q3.lines.find((line) => line.partyKey === FEAT)!;
  assert.equal(feat.amount, 24);
  assert.equal(feat.role, "participant");
  assert.equal(q3.labelKeeps, 60);
  // the statement spells it out: release → 80% → each participant by name, role and percent → yours
  const [row] = owner3.breakdown;
  assert.deepEqual({ title: row.title, income: row.income, share: row.share, shareAmount: row.shareAmount, percent: row.percent, amount: row.amount }, { title: "A", income: 100, share: 80, shareAmount: 80, percent: 50, amount: 40 });
  assert.deepEqual(row.participants, [{ name: "Бит Мастер", role: "битмейкер", percent: 20, amount: 16 }, { name: "Фит Артист", role: "фит", percent: 30, amount: 24 }]);
  assert.deepEqual(owner3.recoupedItems, [{ id: "e1", title: "Клип", createdAt: "2026-07-20T00:00:00Z", amount: 50, before: 0, now: 40, left: 10 }]);
  assert.deepEqual(owner2.recoupedItems, []);
  assert.equal(beat.breakdown[0].ownerName, "Иван");
  assert.equal(beat.breakdown[0].shareAmount, 80);
  const [balance] = expenseBalances(marks.expenses, quarters);
  assert.deepEqual(balance, { artistUserId: ARTIST, total: 50, recouped: 40, left: 10 });
});

test("statement PDF: the label's name, the quarter and the amount, never ours", () => {
  const doc = statementDocument({
    brandName: "Northline",
    accentColor: "#7c5cff",
    logo: null,
    companyDetails: null,
    expenses: [],
    generatedAt: new Date("2026-12-22T12:00:00Z"),
    line: {
      reportId: "r1", quarterLabel: "3 квартал 2026", periodStart: "2026-07-01", partyKey: ARTIST, artistUserId: ARTIST, artistName: "Ivan North", artistEmail: "i@x.ru",
      role: "owner", share: 70, income: 100, gross: 70, recouped: 20, amount: 50, paidAt: null, mailedAt: null,
      releases: [{ releaseId: "a", title: "A", upc: "1", income: 100, streams: 5, amount: 70, percent: 100 }],
      platforms: [{ releaseTitle: "A", platform: "VK", streams: 5, income: 100, amount: 70 }],
      breakdown: [{ releaseId: "a", title: "A", ownerName: "Ivan North", income: 100, share: 70, shareAmount: 70, participants: [{ name: "Бит Мастер", role: "битмейкер", percent: 25, amount: 17.5 }], percent: 75, amount: 52.5 }],
      recoupedItems: [{ id: "e1", title: "Обложка", createdAt: "2026-08-01T00:00:00Z", amount: 30, before: 10, now: 20, left: 0 }]
    }
  });
  const text = JSON.stringify(doc).replace(/[\u00a0\u202f]/gu, " ");
  assert.match(text, /Northline/u);
  assert.match(text, /3 квартал 2026/u);
  assert.match(text, /50,00 ₽/u);
  assert.match(text, /Удержано в счёт расходов лейбла/u);
  assert.match(text, /Бит Мастер \(битмейкер\) — 25% от вашей доли/u);
  assert.match(text, /Обложка/u);
  assert.match(text, /возвращён/u);
  assert.doesNotMatch(text, /ICECREAM/iu);
});

test("participants: an email is required for each, once each; the letter says who, what and where", async () => {
  const none = {} as PrismaClient;
  const base = { partnerId: "p", userId: "u", releaseId: "r" };
  await assert.rejects(setReleaseSplits(none, { ...base, splits: [{ name: "Бит Мастер", role: "битмейкер", percent: 25 }] }), /Укажите почту участника «Бит Мастер»/u);
  await assert.rejects(setReleaseSplits(none, { ...base, splits: [{ name: "Бит Мастер", email: "beat@", percent: 25 }] }), /Проверьте почту/u);
  await assert.rejects(
    setReleaseSplits(none, { ...base, splits: [{ name: "Аня", email: "a@x.ru", percent: 10 }, { name: "Аня 2", email: "A@x.ru", percent: 10 }] }),
    /дважды/u
  );
  await assert.rejects(setReleaseSplits(none, { ...base, splits: [{ name: "Аня", email: "a@x.ru", percent: 60 }, { name: "Боря", email: "b@x.ru", percent: 50 }] }), /больше 100%/u);
  const split = { id: "s1", name: "Бит Мастер", email: "beat@x.ru", role: "битмейкер", percent: 25 };
  const outside = splitInviteText({ brandName: "Northline", ownerName: "Ivan North", releaseTitle: "Северный ветер", split, base: "https://music.label.ru", member: false });
  assert.equal(outside.subject, "Вы участник релиза «Северный ветер» — Northline");
  assert.match(outside.text, /Ivan North указал вас участником релиза «Северный ветер» \(битмейкер\)/u);
  assert.match(outside.text, /25% от дохода артиста/u);
  assert.match(outside.text, /https:\/\/music\.label\.ru\/register с этой почтой \(beat@x\.ru\)/u);
  const member = splitInviteText({ brandName: "Northline", ownerName: "Ivan", releaseTitle: "A", split, base: "https://music.label.ru", member: true });
  assert.match(member.text, /music\.label\.ru\/dashboard\/label/u);
  assert.doesNotMatch(outside.text + member.text, /ICECREAM/iu);
});

test("own domain check: a CNAME to us passes, a record elsewhere does not", async () => {
  const resolver = (cname: string[], a: string[] = []) => ({ cname: async () => cname, a: async (host: string) => (host === PARTNER_DOMAIN_TARGET ? ["1.2.3.4"] : a) });
  assert.equal((await partnerDomainPointsToUs("music.label.ru", resolver([`${PARTNER_DOMAIN_TARGET}.`]))).ok, true);
  assert.equal((await partnerDomainPointsToUs("music.label.ru", resolver([], ["1.2.3.4"]))).ok, true);
  assert.equal((await partnerDomainPointsToUs("music.label.ru", resolver(["tilda.ws"]))).ok, false);
  assert.equal((await partnerDomainPointsToUs("music.label.ru", resolver([], ["9.9.9.9"]))).ok, false);
});

test("letters to a label's artist carry the label's name and address", () => {
  const out = rebrandMailText("Пароль изменён — ICECREAMMUSIC. Войти: https://www.icecreammusic.net/login", "Northline", "https://music.label.ru");
  assert.equal(out, "Пароль изменён — Northline. Войти: https://music.label.ru/login");
});

test("settings never hand out the sealed cashier secret as anything but sealed", () => {
  const settings = parsePartnerPlatformSettings({ cashier: { shopId: "123456", secretSealed: "abc" }, prices: { single: -5, ep: "700", album: 10_000_000 } });
  assert.equal(settings.cashier?.shopId, "123456");
  assert.deepEqual(settings.prices, { single: 0, ep: 700, album: 100_000 });
});

test("own domain: a subdomain of the partner's site, never ours", () => {
  assert.equal(cleanPartnerDomain("https://Music.Label.ru/path"), "music.label.ru");
  assert.throws(() => cleanPartnerDomain("label.ru"), PartnerPlatformError);
  assert.throws(() => cleanPartnerDomain("x.icecreammusic.net"), PartnerPlatformError);
  assert.equal(partnerSlugForCustomDomain("music.label.ru", "music.label.ru=northline,other.ru=x"), "northline");
  assert.equal(partnerSlugForCustomDomain("evil.ru", "music.label.ru=northline"), null);
});

test("backgrounds and webhooks need https", () => {
  assert.equal(cleanHttpsUrl(""), null);
  assert.throws(() => cleanHttpsUrl("http://site.ru/bg.jpg"), PartnerPlatformError);
  assert.equal(cleanWebhookUrl("https://label.ru/hook"), "https://label.ru/hook");
  assert.throws(() => cleanWebhookUrl("ftp://label.ru"), PartnerPlatformError);
});

test("webhook signature is the HMAC of timestamp and body", () => {
  const signature = signPartnerWebhook("whsec_test", 1766400000, '{"event":"test"}');
  assert.match(signature, /^t=1766400000,v1=[0-9a-f]{64}$/u);
  assert.equal(signature, signPartnerWebhook("whsec_test", 1766400000, '{"event":"test"}'));
  assert.notEqual(signature, signPartnerWebhook("whsec_other", 1766400000, '{"event":"test"}'));
});

test("API keys: shown once, stored as a hash, garbage never reaches the database", async () => {
  const live = generatePartnerApiKey("live");
  assert.match(live.key, /^icm_live_[A-Za-z0-9_-]{43}$/u);
  assert.equal(live.hash, hashPartnerApiKey(live.key));
  assert.equal(live.prefix, live.key.slice(0, 16));
  let queried = false;
  const db = { $queryRawUnsafe: async () => { queried = true; return []; } } as never;
  assert.equal(await authenticatePartnerApiKey(db, "Bearer not-a-key"), null);
  assert.equal(await authenticatePartnerApiKey(db, null), null);
  assert.equal(queried, false);
  assert.equal(await authenticatePartnerApiKey(db, `Bearer ${live.key}`), null);
  assert.equal(queried, true);
});

test("API status: the platform step first, then our moderation's answer", () => {
  assert.equal(apiReleaseStatus({ mark: mark({ state: "review" }), lifecycle: "draft" }), "review");
  assert.equal(apiReleaseStatus({ mark: mark({ state: "sent" }), lifecycle: "moderation" }), "moderation");
  assert.equal(apiReleaseStatus({ mark: mark({ state: "sent" }), lifecycle: "distributed" }), "approved");
  assert.equal(apiReleaseStatus({ mark: mark({ state: "sent" }), lifecycle: "changes_required" }), "changes_required");
});

test("a platform artist does not see our tariffs, money, AI or partner tools", () => {
  for (const path of ["/dashboard", "/dashboard/subscription", "/dashboard/finance/payouts", "/dashboard/ai-studio", "/dashboard/referrals", "/dashboard/partner/api", "/dashboard/lucky-wheel"]) {
    assert.equal(isPlatformArtistHiddenPath(path), true, path);
  }
  for (const path of ["/dashboard/label", "/dashboard/releases/new", "/dashboard/statistics", "/dashboard/profile"]) {
    assert.equal(isPlatformArtistHiddenPath(path), false, path);
  }
});

// ---------- the partner's cashier, with a fake database and a fake YooKassa ----------


function fakeDb(roles: Record<string, unknown>) {
  const state = { roles, updates: 0 };
  const settings = { cashier: { shopId: "123456", secretSealed: sealPartnerSecret(PARTNER, "live_partnersecretkey"), connectedAt: "2026-12-22T00:00:00Z" } };
  const release = {
    findUnique: async () => ({ title: "Лёд", roles: state.roles }),
    update: async ({ data }: { data: { roles: Record<string, unknown> } }) => {
      state.roles = data.roles;
      state.updates += 1;
      return {};
    }
  };
  const db = {
    platform_settings: { findUnique: async () => ({ value_json: settings }) },
    release,
    $transaction: async (fn: (tx: unknown) => unknown) => fn({ $executeRaw: async () => 1, release })
  };
  return { db: db as never, state };
}

const RELEASE = "99999999-8888-4777-8666-555555555555";
type FakeState = { paid: boolean; amountRub: number | null; ref: string | null; releaseId: string | null; partnerId: string | null };
const paidState = (amountRub: number, extra: Partial<FakeState> = {}): FakeState => ({ paid: true, amountRub, ref: null, releaseId: RELEASE, partnerId: PARTNER, ...extra });
const fakeProvider = (state: FakeState, seen: string[] = []) => ({
  provider: {
    check: async () => true,
    create: async () => ({ providerPaymentId: "pay-1", confirmationUrl: "https://pay" }),
    state: async ({ keys }: { keys: { login: string; secret: string } }) => {
      seen.push(`${keys.login}:${keys.secret}`);
      return state;
    }
  }
});

test("cashier: a paid release goes to the partner's check once, asked with the partner's own keys", async () => {
  const { db, state } = fakeDb(withPartnerPlatformMark({}, mark({ state: "awaiting_payment", priceRub: 500 })));
  const seen: string[] = [];
  const deps = fakeProvider(paidState(500), seen);
  const first = await confirmArtistReleasePayment(db, { partnerId: PARTNER, providerPaymentId: "pay-1" }, deps);
  assert.equal(first.outcome, "applied");
  assert.equal(readPartnerPlatformMark(state.roles)?.state, "review");
  assert.equal(readPartnerPlatformMark(state.roles)?.paid?.providerPaymentId, "pay-1");
  assert.deepEqual(seen, ["123456:live_partnersecretkey"]);
  const again = await confirmArtistReleasePayment(db, { partnerId: PARTNER, providerPaymentId: "pay-1" }, deps);
  assert.equal(again.outcome, "already_applied");
  assert.equal(state.updates, 1);
});

test("cashier: a wrong amount, another partner's payment or an unpaid one changes nothing", async () => {
  for (const details of [paidState(1), paidState(500, { partnerId: ARTIST }), { ...paidState(500), paid: false }, paidState(500, { releaseId: null })]) {
    const { db, state } = fakeDb(withPartnerPlatformMark({}, mark({ state: "awaiting_payment", priceRub: 500 })));
    const result = await confirmArtistReleasePayment(db, { partnerId: PARTNER, providerPaymentId: "pay-x", releaseId: details.releaseId ? undefined : RELEASE }, fakeProvider(details));
    assert.notEqual(result.outcome, "applied");
    assert.equal(state.updates, 0);
  }
});

test("cashier signatures: Т-Касса token and Robokassa result signature", () => {
  // Т-Касса: sorted keys, Password included, nested objects skipped.
  const token = tbankToken({ TerminalKey: "T1", Amount: 100, OrderId: "o1", DATA: { Email: "a@b.c" } }, "pw");
  assert.equal(token, createHash("sha256").update("100o1pwT1").digest("hex"));
  assert.equal(verifyTbankNotification({ TerminalKey: "T1", Amount: 100, OrderId: "o1", Token: token }, "pw"), true);
  assert.equal(verifyTbankNotification({ TerminalKey: "T1", Amount: 999, OrderId: "o1", Token: token }, "pw"), false);
  const sig = robokassaResultSignature({ outSum: "500.00", invId: "42", password2: "p2", shp: { Shp_ref: "r1" } });
  assert.equal(sig, createHash("md5").update("500.00:42:p2:Shp_ref=r1").digest("hex"));
});
