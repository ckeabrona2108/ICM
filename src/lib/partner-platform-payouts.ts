import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import { PartnerPlatformError, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { isPlatformMediaPath, parsePlatformReceiptPath } from "@/lib/partner-platform-media";
import { listUserReports, type UserReportItem } from "@/lib/report-service";

/**
 * «Выплаты артистам»: the label's royalty reports from us, split by its artists. Every report line
 * names a release (UPC); a release the label sent from its platform belongs to the artist who
 * uploaded it. The artist's share comes from the label's contract (or a per-artist share the label
 * set). Participants of a release (beatmaker, feat) take their percent of the artist's money; the
 * label's expenses on an artist come back from his next payouts. The label pays everyone itself and
 * marks each payout as paid; the artist sees his lines.
 * Money is counted per report (a quarter), never per month.
 */

type Db = PrismaClient | Prisma.TransactionClient;

const PAYOUTS_KEY = (partnerId: string) => `partner_platform_payouts:${partnerId}`;

/** Someone else on a release who gets part of the artist's money: a beatmaker, a featured artist. */
export interface ReleaseSplit {
  id: string;
  name: string;
  /** Where the label sends the statement; a platform artist with this email sees it in his cabinet. */
  email: string | null;
  role: string;
  /** Percent of the artist's money from this release. */
  percent: number;
}

export type LabelExpenseStatus = "pending" | "confirmed" | "declined";

/**
 * Money the label spent on an artist (a clip, a cover): taken back from his next payouts, but only
 * once the artist confirmed it himself. It is bookkeeping between them: nothing is paid by us.
 */
export interface LabelExpense {
  id: string;
  artistUserId: string;
  title: string;
  amount: number;
  createdAt: string;
  status: LabelExpenseStatus;
  /** When the artist confirmed or declined; a confirmed expense counts against reports after this. */
  decidedAt: string | null;
  declineReason: string | null;
  /** A receipt or invoice the label attached (an uploaded image or PDF). */
  receiptUrl: string | null;
}

export interface PayoutMarks {
  /** "<reportId>:<partyKey>" → when the label marked it paid. partyKey: artist id, or "e:<email>". */
  paid: Record<string, string>;
  /** Per-artist share overriding the contract, %. */
  shares: Record<string, number>;
  /** releaseId → participants. */
  splits: Record<string, ReleaseSplit[]>;
  expenses: LabelExpense[];
  /** "<reportId>:<partyKey>" → when the statement was emailed. */
  mailed: Record<string, string>;
  /**
   * Individual shares the artist accepted in his cabinet, oldest first: each applies to reports
   * that came in after it was accepted. share null = back to the contract. `shares` above is the
   * one in force now (or a legacy value with no history, taken as accepted from the start).
   */
  shareHistory: Record<string, ShareTerm[]>;
  /** A change the label proposed and the artist has not answered yet. Nothing applies until he accepts. */
  shareOffers: Record<string, ShareOffer>;
}

export interface ShareTerm {
  share: number | null;
  from: string;
}

export interface ShareOffer {
  share: number | null;
  offeredAt: string;
}

/** The artist's share for a report: the last accepted term before the report came in, else the contract. */
export function effectiveShare(marks: Pick<PayoutMarks, "shares" | "shareHistory">, artistUserId: string, reportCreatedAt: string | undefined, contractShare: number): number {
  const history = marks.shareHistory[artistUserId];
  if (!history?.length) return marks.shares[artistUserId] ?? contractShare;
  const at = reportCreatedAt ? new Date(reportCreatedAt).getTime() : Number.POSITIVE_INFINITY;
  let share: number | null = null;
  for (const term of history) {
    if (new Date(term.from).getTime() <= at) share = term.share;
  }
  return share ?? contractShare;
}

function parseShareTerm(value: unknown): ShareTerm | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const share = row.share === null ? null : typeof row.share === "number" && row.share >= 0 && row.share <= 100 ? row.share : undefined;
  if (share === undefined || typeof row.from !== "string") return null;
  return { share, from: row.from };
}

const UUID = /^[0-9a-f-]{36}$/iu;
const isoMap = (value: unknown) =>
  Object.fromEntries(Object.entries(value && typeof value === "object" ? (value as Record<string, unknown>) : {}).filter(([, at]) => typeof at === "string")) as Record<string, string>;

function parseSplit(value: unknown): ReleaseSplit | null {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!row || typeof row.id !== "string" || typeof row.name !== "string" || typeof row.percent !== "number") return null;
  if (!(row.percent > 0 && row.percent <= 100)) return null;
  return { id: row.id, name: row.name, email: typeof row.email === "string" && row.email ? row.email : null, role: typeof row.role === "string" ? row.role : "", percent: row.percent };
}

function parseExpense(value: unknown): LabelExpense | null {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!row || typeof row.id !== "string" || typeof row.artistUserId !== "string" || typeof row.title !== "string" || typeof row.amount !== "number" || typeof row.createdAt !== "string") return null;
  const status: LabelExpenseStatus = row.status === "confirmed" || row.status === "declined" ? row.status : "pending";
  return {
    id: row.id,
    artistUserId: row.artistUserId,
    title: row.title,
    amount: row.amount,
    createdAt: row.createdAt,
    status,
    decidedAt: typeof row.decidedAt === "string" ? row.decidedAt : null,
    declineReason: typeof row.declineReason === "string" ? row.declineReason : null,
    receiptUrl: typeof row.receiptUrl === "string" && (parsePlatformReceiptPath(row.receiptUrl) || isPlatformMediaPath(row.receiptUrl)) ? row.receiptUrl : null
  };
}

/** Only what the artist confirmed is ever taken back, and only from reports that came after. */
export function recoupableExpense(expense: LabelExpense, reportCreatedAt: string | undefined): boolean {
  if (expense.status !== "confirmed" || !expense.decidedAt) return false;
  return !reportCreatedAt || expense.decidedAt <= reportCreatedAt;
}

export function parseMarks(value: unknown): PayoutMarks {
  const row = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const shares = row.shares && typeof row.shares === "object" ? (row.shares as Record<string, unknown>) : {};
  const splits = row.splits && typeof row.splits === "object" ? (row.splits as Record<string, unknown>) : {};
  return {
    paid: isoMap(row.paid),
    shares: Object.fromEntries(
      Object.entries(shares).filter(([, share]) => typeof share === "number" && share >= 0 && share <= 100)
    ) as Record<string, number>,
    splits: Object.fromEntries(
      Object.entries(splits).map(([releaseId, list]) => [releaseId, (Array.isArray(list) ? list : []).map(parseSplit).filter((item): item is ReleaseSplit => item !== null)])
    ),
    expenses: (Array.isArray(row.expenses) ? row.expenses : []).map(parseExpense).filter((item): item is LabelExpense => item !== null),
    mailed: isoMap(row.mailed),
    shareHistory: Object.fromEntries(
      Object.entries(row.shareHistory && typeof row.shareHistory === "object" ? (row.shareHistory as Record<string, unknown>) : {}).map(([artistId, list]) => [
        artistId,
        (Array.isArray(list) ? list : []).map(parseShareTerm).filter((item): item is ShareTerm => item !== null)
      ])
    ),
    shareOffers: Object.fromEntries(
      Object.entries(row.shareOffers && typeof row.shareOffers === "object" ? (row.shareOffers as Record<string, unknown>) : {}).flatMap(([artistId, value]) => {
        const offer = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
        if (!offer || typeof offer.offeredAt !== "string") return [];
        const share = offer.share === null ? null : typeof offer.share === "number" && offer.share >= 0 && offer.share <= 100 ? offer.share : undefined;
        return share === undefined ? [] : [[artistId, { share, offeredAt: offer.offeredAt }]];
      })
    ) as Record<string, ShareOffer>
  };
}

export async function readPayoutMarks(db: Db, partnerId: string): Promise<PayoutMarks> {
  const row = await db.platform_settings.findUnique({ where: { key: PAYOUTS_KEY(partnerId) }, select: { value_json: true } });
  return parseMarks(row?.value_json);
}

async function updatePayoutMarks(prisma: PrismaClient, partnerId: string, userId: string, change: (marks: PayoutMarks) => PayoutMarks) {
  await prisma.$transaction(async (tx) => {
    const key = PAYOUTS_KEY(partnerId);
    await tx.platform_settings.upsert({
      where: { key },
      create: { id: randomUUID(), key, value_json: {} as Prisma.InputJsonValue, updated_by_id: userId },
      update: {}
    });
    await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${key} FOR UPDATE`;
    const row = await tx.platform_settings.findUnique({ where: { key }, select: { value_json: true } });
    const next = change(parseMarks(row?.value_json));
    await tx.platform_settings.update({ where: { key }, data: { value_json: next as unknown as Prisma.InputJsonValue, updated_by_id: userId } });
  });
}

export interface PayoutRelease {
  releaseId: string;
  title: string;
  upc: string;
  /** The label's income from this release in the report. */
  income: number;
  streams: number;
  /** This person's money from it. */
  amount: number;
  /** His part of the artist's money from it, % (100 for an artist without participants). */
  percent: number;
}

export interface PayoutPlatformRow {
  releaseTitle: string;
  platform: string;
  streams: number;
  income: number;
  amount: number;
}

/** One release in a statement, spelled out: what it earned, the artist's share, who took what. */
export interface ReleaseBreakdown {
  releaseId: string;
  title: string;
  /** The release's artist (for a participant: whose money he gets a part of). */
  ownerName: string;
  income: number;
  /** The artist's share, % and sum: income × share. */
  share: number;
  shareAmount: number;
  /** Release participants and their part of the artist's money (owner lines only). */
  participants: Array<{ name: string; role: string | null; percent: number; amount: number }>;
  /** This person's percent of the artist's money and the sum. */
  percent: number;
  amount: number;
}

/** One label expense in a statement: how much came back before, in this quarter, and what is left. */
export interface RecoupedExpense {
  id: string;
  title: string;
  createdAt: string;
  amount: number;
  before: number;
  now: number;
  left: number;
}

export interface ArtistPayoutLine {
  reportId: string;
  quarterLabel: string;
  periodStart: string;
  /** Who is paid: the artist's id, or "e:<email>" for a participant outside the platform. */
  partyKey: string;
  /** The platform artist, or null for an outside participant. */
  artistUserId: string | null;
  artistName: string;
  artistEmail: string;
  /** owner: his own releases; participant: his part of someone else's. */
  role: "owner" | "participant";
  /** The artist's share by contract (or his personal one), %. */
  share: number;
  /** The label's income from the releases this line comes from. */
  income: number;
  /** Before expenses. */
  gross: number;
  /** Label expenses taken back from this line. */
  recouped: number;
  /** What the label owes now: gross − recouped. */
  amount: number;
  releases: PayoutRelease[];
  platforms: PayoutPlatformRow[];
  breakdown: ReleaseBreakdown[];
  /** Owner lines: every expense due by this report, oldest first. */
  recoupedItems: RecoupedExpense[];
  paidAt: string | null;
  mailedAt: string | null;
}

export interface PayoutQuarter {
  reportId: string;
  quarterLabel: string;
  periodStart: string;
  income: number;
  artistsTotal: number;
  labelKeeps: number;
  lines: ArtistPayoutLine[];
}

export interface ExpenseBalance {
  artistUserId: string;
  total: number;
  recouped: number;
  /** Still to take back. */
  left: number;
}

export interface PayoutStatement {
  quarters: PayoutQuarter[];
  contractShare: number | null;
  expenses: LabelExpense[];
  balances: ExpenseBalance[];
  splits: Record<string, ReleaseSplit[]>;
}

type SentRelease = { id: string; title: string; upc: string; artist_user_id: string; name: string | null; email: string };
type PartyInfo = { key: string; userId: string | null; name: string; email: string };

const round2 = (value: number) => Math.round(value * 100) / 100;
const normUpc = (value: unknown) => String(value ?? "").replace(/\D/gu, "").replace(/^0+/u, "");

/**
 * Pure (tested without a database): report lines → per-person lines.
 * Income × the artist's share is the artist's money from a release; participants of the release
 * take their percent of it, the artist keeps the rest. Label expenses come back only from the
 * artist's own money, oldest report first, and only from reports that arrived after the expense.
 */
export function splitReportsByArtist(params: {
  reports: Array<Pick<UserReportItem, "id" | "quarterLabel" | "periodStart" | "items"> & { createdAt?: string }>;
  releases: SentRelease[];
  contractShare: number;
  marks: PayoutMarks;
  /** Platform artists by email, so a participant who is one of them sees his part in his cabinet. */
  membersByEmail?: Map<string, { userId: string; name: string }>;
}): PayoutQuarter[] {
  const byUpc = new Map(params.releases.map((release) => [normUpc(release.upc), release]));
  const members = params.membersByEmail ?? new Map<string, { userId: string; name: string }>();
  const ordered = [...params.reports].sort((a, b) => (a.createdAt ?? a.periodStart).localeCompare(b.createdAt ?? b.periodStart));
  const recoupedSoFar = new Map<string, number>();

  const quarters = ordered.map((report) => {
    const lines = new Map<string, ArtistPayoutLine>();
    let income = 0;
    const lineFor = (party: PartyInfo, role: "owner" | "participant", share: number) => {
      const id = `${party.key}|${role}`;
      const existing = lines.get(id);
      if (existing) return existing;
      const line: ArtistPayoutLine = {
        reportId: report.id,
        quarterLabel: report.quarterLabel,
        periodStart: report.periodStart,
        partyKey: party.key,
        artistUserId: party.userId,
        artistName: party.name,
        artistEmail: party.email,
        role,
        share,
        income: 0,
        gross: 0,
        recouped: 0,
        amount: 0,
        releases: [],
        platforms: [],
        breakdown: [],
        recoupedItems: [],
        // A participant marked while outside the platform keeps the mark once he joins it.
        paidAt: params.marks.paid[`${report.id}:${party.key}`] ?? (party.email ? params.marks.paid[`${report.id}:e:${party.email.toLowerCase()}`] : undefined) ?? null,
        mailedAt: params.marks.mailed[`${report.id}:${party.key}`] ?? (party.email ? params.marks.mailed[`${report.id}:e:${party.email.toLowerCase()}`] : undefined) ?? null
      };
      lines.set(id, line);
      return line;
    };
    const add = (line: ArtistPayoutLine, release: SentRelease, item: UserReportItem["items"][number], money: number, percent: number) => {
      const streams = item.streams ?? item.quantity ?? 0;
      line.income += item.amount;
      line.gross += money;
      const row = line.releases.find((entry) => entry.releaseId === release.id);
      if (row) {
        row.income += item.amount;
        row.streams += streams;
        row.amount += money;
      } else {
        line.releases.push({ releaseId: release.id, title: release.title, upc: release.upc, income: item.amount, streams, amount: money, percent });
      }
      const platform = item.platformName || "Другие площадки";
      const prow = line.platforms.find((entry) => entry.releaseTitle === release.title && entry.platform === platform);
      if (prow) {
        prow.streams += streams;
        prow.income += item.amount;
        prow.amount += money;
      } else {
        line.platforms.push({ releaseTitle: release.title, platform, streams, income: item.amount, amount: money });
      }
    };

    const explain = (line: ArtistPayoutLine, release: SentRelease, itemIncome: number, share: number, percent: number, money: number) => {
      let entry = line.breakdown.find((row) => row.releaseId === release.id);
      if (!entry) {
        entry = { releaseId: release.id, title: release.title, ownerName: release.name ?? release.email, income: 0, share, shareAmount: 0, participants: [], percent, amount: 0 };
        line.breakdown.push(entry);
      }
      entry.income += itemIncome;
      entry.shareAmount += (itemIncome * share) / 100;
      entry.amount += money;
      return entry;
    };

    for (const item of report.items) {
      const release = byUpc.get(normUpc(item.upc));
      if (!release) continue;
      income += item.amount;
      const share = effectiveShare(params.marks, release.artist_user_id, report.createdAt, params.contractShare);
      const artistMoney = (item.amount * share) / 100;
      const owed: Array<{ name: string; role: string | null; percent: number; amount: number }> = [];
      const splits = params.marks.splits[release.id] ?? [];
      let given = 0;
      for (const split of splits) {
        const email = split.email?.toLowerCase() ?? null;
        const member = email ? members.get(email) : undefined;
        if (member?.userId === release.artist_user_id) continue;
        const party: PartyInfo = member
          ? { key: member.userId, userId: member.userId, name: member.name || split.name, email: email! }
          : { key: email ? `e:${email}` : `n:${split.id}`, userId: null, name: split.name, email: email ?? "" };
        const money = (artistMoney * split.percent) / 100;
        given += split.percent;
        const participantLine = lineFor(party, "participant", share);
        add(participantLine, release, item, money, split.percent);
        explain(participantLine, release, item.amount, share, split.percent, money);
        owed.push({ name: party.name, role: split.role ?? null, percent: split.percent, amount: money });
      }
      const owner: PartyInfo = { key: release.artist_user_id, userId: release.artist_user_id, name: release.name ?? release.email, email: release.email };
      const ownerLine = lineFor(owner, "owner", share);
      const ownerMoney = (artistMoney * Math.max(0, 100 - given)) / 100;
      add(ownerLine, release, item, ownerMoney, Math.max(0, 100 - given));
      const entry = explain(ownerLine, release, item.amount, share, Math.max(0, 100 - given), ownerMoney);
      for (const part of owed) {
        const known = entry.participants.find((row) => row.name === part.name && row.role === part.role && row.percent === part.percent);
        if (known) known.amount += part.amount;
        else entry.participants.push({ ...part });
      }
    }

    const finished = [...lines.values()].map((line) => {
      const gross = round2(line.gross);
      let recouped = 0;
      const recoupedItems: RecoupedExpense[] = [];
      if (line.role === "owner" && line.artistUserId) {
        const dueList = params.marks.expenses
          .filter((expense) => expense.artistUserId === line.artistUserId && recoupableExpense(expense, report.createdAt))
          .sort((a, b) => (a.decidedAt ?? a.createdAt).localeCompare(b.decidedAt ?? b.createdAt));
        const due = dueList.reduce((sum, expense) => sum + expense.amount, 0);
        const before = recoupedSoFar.get(line.artistUserId) ?? 0;
        recouped = round2(Math.min(gross, Math.max(0, due - before)));
        recoupedSoFar.set(line.artistUserId, before + recouped);
        // Oldest expense first: what earlier quarters covered, what this one takes, what is left.
        let cursor = 0;
        for (const expense of dueList) {
          const coveredBefore = Math.min(expense.amount, Math.max(0, before - cursor));
          const coveredAfter = Math.min(expense.amount, Math.max(0, before + recouped - cursor));
          cursor += expense.amount;
          const left = expense.amount - coveredAfter;
          if (coveredBefore >= expense.amount) continue;
          recoupedItems.push({ id: expense.id, title: expense.title, createdAt: expense.createdAt, amount: expense.amount, before: round2(coveredBefore), now: round2(coveredAfter - coveredBefore), left: round2(left) });
        }
      }
      return {
        ...line,
        income: round2(line.income),
        gross,
        recouped,
        amount: round2(gross - recouped),
        recoupedItems,
        breakdown: line.breakdown
          .map((entry) => ({ ...entry, income: round2(entry.income), shareAmount: round2(entry.shareAmount), amount: round2(entry.amount), participants: entry.participants.map((part) => ({ ...part, amount: round2(part.amount) })) }))
          .sort((a, b) => b.income - a.income),
        releases: line.releases.map((entry) => ({ ...entry, income: round2(entry.income), amount: round2(entry.amount) })).sort((a, b) => b.income - a.income),
        platforms: line.platforms.map((entry) => ({ ...entry, income: round2(entry.income), amount: round2(entry.amount) })).sort((a, b) => b.income - a.income)
      };
    });
    // A person who is both an owner and a participant gets one line per role; drop empty ones.
    const kept = finished.filter((line) => line.gross > 0 || line.role === "owner").sort((a, b) => b.amount - a.amount);
    const artistsTotal = round2(kept.reduce((sum, line) => sum + line.amount, 0));
    return { reportId: report.id, quarterLabel: report.quarterLabel, periodStart: report.periodStart, income: round2(income), artistsTotal, labelKeeps: round2(income - artistsTotal), lines: kept };
  });
  return quarters.reverse();
}

/** How much of each artist's expenses came back already. */
export function expenseBalances(expenses: LabelExpense[], quarters: PayoutQuarter[]): ExpenseBalance[] {
  const ids = [...new Set(expenses.map((expense) => expense.artistUserId))];
  return ids.map((artistUserId) => {
    const total = round2(expenses.filter((expense) => expense.artistUserId === artistUserId && expense.status === "confirmed").reduce((sum, expense) => sum + expense.amount, 0));
    const recouped = round2(quarters.flatMap((quarter) => quarter.lines).filter((line) => line.artistUserId === artistUserId && line.role === "owner").reduce((sum, line) => sum + line.recouped, 0));
    return { artistUserId, total, recouped, left: round2(Math.max(0, total - recouped)) };
  });
}

async function sentReleases(db: Db, partnerId: string): Promise<SentRelease[]> {
  return db.$queryRawUnsafe<SentRelease[]>(
    `SELECT r.id::text AS id, r.title, r.upc, r.roles->'partnerPlatform'->>'artistUserId' AS artist_user_id, u.name, u.email
       FROM icecream.release r JOIN icecream."user" u ON u.id = (r.roles->'partnerPlatform'->>'artistUserId')::uuid
      WHERE r.roles->'partnerPlatform'->>'partnerId' = $1 AND r.roles->'partnerPlatform'->>'state' = 'sent' AND coalesce(r.upc, '') <> ''`,
    partnerId
  );
}

async function membersByEmail(db: Db, partnerId: string): Promise<Map<string, { userId: string; name: string }>> {
  const rows = await db.$queryRawUnsafe<Array<{ id: string; email: string; name: string | null }>>(
    `SELECT u.id::text AS id, lower(u.email) AS email, u.name FROM icecream.partner_platform_members m JOIN icecream."user" u ON u.id = m.user_id WHERE m.partner_id = $1::uuid`,
    partnerId
  ).catch(() => []);
  return new Map(rows.map((row) => [row.email, { userId: row.id, name: row.name ?? row.email }]));
}

export async function buildPayoutStatement(prisma: PrismaClient, params: { partnerId: string; partnerUserId: string }): Promise<PayoutStatement> {
  const [settings, releases, reports, marks, members] = await Promise.all([
    readPartnerPlatformSettings(prisma, params.partnerId),
    sentReleases(prisma, params.partnerId),
    listUserReports(prisma, params.partnerUserId),
    readPayoutMarks(prisma, params.partnerId),
    membersByEmail(prisma, params.partnerId)
  ]);
  const contractShare = settings.liveContract?.terms.artistShare ?? null;
  const quarters = splitReportsByArtist({ reports, releases, contractShare: contractShare ?? 0, marks, membersByEmail: members }).filter((quarter) => quarter.lines.length > 0);
  return { contractShare, quarters, expenses: marks.expenses, balances: expenseBalances(marks.expenses, quarters), splits: marks.splits };
}

/** The artist's own lines (his cabinet): his releases and his parts of others', per quarter. */
export async function buildArtistPayoutLines(prisma: PrismaClient, params: { partnerId: string; partnerUserId: string; artistUserId: string }): Promise<ArtistPayoutLine[]> {
  const statement = await buildPayoutStatement(prisma, params);
  return statement.quarters.flatMap((quarter) => quarter.lines.filter((line) => line.artistUserId === params.artistUserId));
}

/** What the artist sees about the label's expenses on him. */
export async function buildArtistExpenses(prisma: PrismaClient, params: { partnerId: string; partnerUserId: string; artistUserId: string }) {
  const statement = await buildPayoutStatement(prisma, params);
  return {
    items: statement.expenses.filter((expense) => expense.artistUserId === params.artistUserId),
    balance: statement.balances.find((balance) => balance.artistUserId === params.artistUserId) ?? null
  };
}

export function cleanPartyKey(value: unknown): string | null {
  const key = typeof value === "string" ? value.trim() : "";
  if (UUID.test(key) || /^e:[^\s@:]+@[^\s@:]+$/u.test(key) || /^n:[0-9a-f-]{36}$/iu.test(key)) return key.length <= 200 ? key : null;
  return null;
}

export async function markArtistPayout(prisma: PrismaClient, params: { partnerId: string; userId: string; reportId: unknown; artistUserId: unknown; paid: boolean }) {
  const reportId = typeof params.reportId === "string" ? params.reportId : "";
  const partyKey = cleanPartyKey(params.artistUserId);
  if (!partyKey || !reportId || reportId.length > 80) throw new PartnerPlatformError("Строка выплаты не найдена.");
  await updatePayoutMarks(prisma, params.partnerId, params.userId, (marks) => {
    const paid = { ...marks.paid };
    if (params.paid) paid[`${reportId}:${partyKey}`] = new Date().toISOString();
    else delete paid[`${reportId}:${partyKey}`];
    return { ...marks, paid };
  });
}

/** Several payout lines marked paid at once (a payout request the label paid). */
export async function markLinesPaid(prisma: PrismaClient, params: { partnerId: string; userId: string; lines: Array<{ reportId: string; partyKey: string }>; paidAt?: Date }) {
  const at = (params.paidAt ?? new Date()).toISOString();
  await updatePayoutMarks(prisma, params.partnerId, params.userId, (marks) => {
    const paid = { ...marks.paid };
    for (const line of params.lines) paid[`${line.reportId}:${line.partyKey}`] = at;
    return { ...marks, paid };
  });
}

export async function markStatementMailed(prisma: PrismaClient, params: { partnerId: string; userId: string; reportId: string; partyKey: string }) {
  await updatePayoutMarks(prisma, params.partnerId, params.userId, (marks) => ({ ...marks, mailed: { ...marks.mailed, [`${params.reportId}:${params.partyKey}`]: new Date().toISOString() } }));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/**
 * Participants of one release (the label or the release's artist sets them). Percents are of the
 * artist's money from the release; together at most 100 (the artist keeps the rest).
 */
/**
 * Saves a release's participants. Each needs an email: that is where his part goes (his cabinet on
 * the label's platform) and where we tell him about it. Returns who is new, to be told.
 */
export async function setReleaseSplits(prisma: PrismaClient, params: { partnerId: string; userId: string; releaseId: string; splits: unknown }): Promise<{ splits: ReleaseSplit[]; invited: ReleaseSplit[] }> {
  const list = Array.isArray(params.splits) ? params.splits.slice(0, 12) : [];
  const clean: ReleaseSplit[] = list.map((raw) => {
    const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const name = typeof row.name === "string" ? row.name.replace(/\s+/gu, " ").trim().slice(0, 120) : "";
    const email = typeof row.email === "string" ? row.email.trim().toLowerCase().slice(0, 200) : "";
    const role = typeof row.role === "string" ? row.role.replace(/\s+/gu, " ").trim().slice(0, 60) : "";
    const percent = Math.round(Number(row.percent) * 100) / 100;
    if (name.length < 2) throw new PartnerPlatformError("Впишите имя каждого участника.");
    if (!email) throw new PartnerPlatformError(`Укажите почту участника «${name}» — туда придут его начисления.`);
    if (!EMAIL.test(email)) throw new PartnerPlatformError(`Проверьте почту участника «${name}».`);
    if (!(percent > 0 && percent <= 100)) throw new PartnerPlatformError(`Доля участника «${name}» — от 0,01 до 100%.`);
    return { id: typeof row.id === "string" && UUID.test(row.id) ? row.id : randomUUID(), name, email: email || null, role, percent };
  });
  const total = clean.reduce((sum, split) => sum + split.percent, 0);
  if (total > 100.001) throw new PartnerPlatformError("Вместе у участников больше 100% — артисту ничего не останется.");
  const emails = clean.map((split) => split.email);
  if (new Set(emails).size !== emails.length) throw new PartnerPlatformError("Один и тот же участник указан дважды — оставьте одну строку.");
  let invited: ReleaseSplit[] = [];
  await updatePayoutMarks(prisma, params.partnerId, params.userId, (marks) => {
    const known = new Set((marks.splits[params.releaseId] ?? []).map((split) => split.email?.toLowerCase()).filter(Boolean));
    invited = clean.filter((split) => split.email && !known.has(split.email));
    const splits = { ...marks.splits };
    if (clean.length) splits[params.releaseId] = clean;
    else delete splits[params.releaseId];
    return { ...marks, splits };
  });
  return { splits: clean, invited };
}

export async function addLabelExpense(prisma: PrismaClient, params: { partnerId: string; userId: string; artistUserId: unknown; title: unknown; amount: unknown; receiptUrl?: unknown }): Promise<LabelExpense> {
  const artistUserId = typeof params.artistUserId === "string" ? params.artistUserId : "";
  if (!UUID.test(artistUserId)) throw new PartnerPlatformError("Артист не найден.");
  const title = typeof params.title === "string" ? params.title.replace(/\s+/gu, " ").trim().slice(0, 160) : "";
  const amount = Math.round(Number(params.amount) * 100) / 100;
  if (title.length < 2) throw new PartnerPlatformError("Напишите, на что потрачено — артист это увидит.");
  if (!(amount > 0 && amount <= 10_000_000)) throw new PartnerPlatformError("Сумма — больше нуля.");
  const receipt = typeof params.receiptUrl === "string" && params.receiptUrl ? parsePlatformReceiptPath(params.receiptUrl) : null;
  if (params.receiptUrl && (!receipt || receipt.partnerId !== params.partnerId)) throw new PartnerPlatformError("Чек не загрузился — приложите его ещё раз.");
  const expense: LabelExpense = {
    id: randomUUID(),
    artistUserId,
    title,
    amount,
    createdAt: new Date().toISOString(),
    status: "pending",
    decidedAt: null,
    declineReason: null,
    receiptUrl: receipt ? (params.receiptUrl as string) : null
  };
  await updatePayoutMarks(prisma, params.partnerId, params.userId, (marks) => ({ ...marks, expenses: [...marks.expenses, expense].slice(-500) }));
  return expense;
}

/** The artist confirms an expense (then it is taken back from his next reports) or declines it with a reason. */
export async function decideLabelExpense(
  prisma: PrismaClient,
  params: { partnerId: string; artistUserId: string; expenseId: unknown; decision: unknown; reason?: unknown; now?: Date }
): Promise<LabelExpense> {
  const id = typeof params.expenseId === "string" ? params.expenseId : "";
  const decision = params.decision === "confirm" ? "confirmed" : params.decision === "decline" ? "declined" : null;
  if (!decision) throw new PartnerPlatformError("Выберите: подтвердить или не согласен.");
  const reason = typeof params.reason === "string" ? params.reason.replace(/\s+/gu, " ").trim().slice(0, 500) : "";
  if (decision === "declined" && reason.length < 3) throw new PartnerPlatformError("Напишите лейблу, почему не согласны.");
  let decided: LabelExpense | null = null;
  await updatePayoutMarks(prisma, params.partnerId, params.artistUserId, (marks) => {
    const expense = marks.expenses.find((item) => item.id === id && item.artistUserId === params.artistUserId);
    if (!expense) throw new PartnerPlatformError("Расход не найден.");
    if (expense.status !== "pending") throw new PartnerPlatformError("Решение по этому расходу уже принято.");
    decided = { ...expense, status: decision, decidedAt: (params.now ?? new Date()).toISOString(), declineReason: decision === "declined" ? reason : null };
    return { ...marks, expenses: marks.expenses.map((item) => (item.id === id ? decided! : item)) };
  });
  return decided!;
}

export async function removeLabelExpense(prisma: PrismaClient, params: { partnerId: string; userId: string; expenseId: unknown }): Promise<void> {
  const id = typeof params.expenseId === "string" ? params.expenseId : "";
  await updatePayoutMarks(prisma, params.partnerId, params.userId, (marks) => {
    // A confirmed expense is part of the artist's statements: it cannot quietly disappear.
    if (marks.expenses.some((expense) => expense.id === id && expense.status === "confirmed")) {
      throw new PartnerPlatformError("Артист уже подтвердил этот расход — он есть в его отчётах, удалить его нельзя.");
    }
    return { ...marks, expenses: marks.expenses.filter((expense) => expense.id !== id) };
  });
}

/**
 * The label proposes an individual share for one artist (null = back to the contract). It is an
 * offer: nothing changes until the artist accepts it in his cabinet. Returns the offer, or null when
 * the proposal equals what is in force (any open offer is then withdrawn).
 */
export async function setArtistShare(prisma: PrismaClient, params: { partnerId: string; userId: string; artistUserId: unknown; share: unknown; now?: Date }): Promise<ShareOffer | null> {
  const artistUserId = typeof params.artistUserId === "string" ? params.artistUserId : "";
  if (!UUID.test(artistUserId)) throw new PartnerPlatformError("Артист не найден.");
  const share = params.share === null || params.share === "" ? null : Number(params.share);
  if (share !== null && (!Number.isInteger(share) || share < 0 || share > 100)) throw new PartnerPlatformError("Доля — целое число от 0 до 100%.");
  let offer: ShareOffer | null = null;
  await updatePayoutMarks(prisma, params.partnerId, params.userId, (marks) => {
    const shareOffers = { ...marks.shareOffers };
    const current = marks.shares[artistUserId] ?? null;
    if (current === share) delete shareOffers[artistUserId];
    else {
      offer = { share, offeredAt: (params.now ?? new Date()).toISOString() };
      shareOffers[artistUserId] = offer;
    }
    return { ...marks, shareOffers };
  });
  return offer;
}

/** The artist answers the label's offer: accepted, it applies to reports that come in from now on. */
export async function decideShareOffer(
  prisma: PrismaClient,
  params: { partnerId: string; artistUserId: string; decision: "accept" | "decline"; now?: Date }
): Promise<ShareOffer> {
  let decided: ShareOffer | null = null;
  await updatePayoutMarks(prisma, params.partnerId, params.artistUserId, (marks) => {
    const offer = marks.shareOffers[params.artistUserId];
    if (!offer) throw new PartnerPlatformError("Предложение уже неактуально — обновите страницу.");
    decided = offer;
    const shareOffers = { ...marks.shareOffers };
    delete shareOffers[params.artistUserId];
    if (params.decision === "decline") return { ...marks, shareOffers };
    const from = (params.now ?? new Date()).toISOString();
    const legacy = marks.shares[params.artistUserId];
    const before = marks.shareHistory[params.artistUserId] ?? (legacy !== undefined ? [{ share: legacy, from: new Date(0).toISOString() }] : []);
    const shares = { ...marks.shares };
    if (offer.share === null) delete shares[params.artistUserId];
    else shares[params.artistUserId] = offer.share;
    return { ...marks, shares, shareOffers, shareHistory: { ...marks.shareHistory, [params.artistUserId]: [...before, { share: offer.share, from }] } };
  });
  return decided as unknown as ShareOffer;
}

/** CSV for the label's accountant: one row per artist per quarter. */
export function payoutStatementCsv(statement: PayoutStatement): string {
  const rows = [["Квартал", "Получатель", "Email", "Роль", "Доход лейбла, ₽", "Доля по договору, %", "Начислено, ₽", "Удержано расходов, ₽", "К выплате, ₽", "Выплачено"]];
  for (const quarter of statement.quarters) {
    for (const line of quarter.lines) {
      rows.push([
        quarter.quarterLabel,
        line.artistName,
        line.artistEmail,
        line.role === "owner" ? "артист" : "участник",
        line.income.toFixed(2),
        String(line.share),
        line.gross.toFixed(2),
        line.recouped.toFixed(2),
        line.amount.toFixed(2),
        line.paidAt ? line.paidAt.slice(0, 10) : ""
      ]);
    }
  }
  return `\uFEFF${rows.map((row) => row.map((cell) => `"${cell.replace(/"/gu, '""')}"`).join(";")).join("\r\n")}`;
}
