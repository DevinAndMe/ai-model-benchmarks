// Score the mechanical half of the Korean title challenge, for a scorer who
// does not read Korean.
//
//   pnpm check-korean-titles                     # every completed run
//   pnpm check-korean-titles -- --run <runId>    # one run
//   pnpm check-korean-titles -- --verbose        # every probe, not just the interesting ones
//   pnpm check-korean-titles -- --json           # machine-readable
//   pnpm check-korean-titles -- --html [path]    # the page you actually read the results on
//   pnpm check-korean-titles -- --review <id>    # fold in a specific round review
//
// `--html` is not a convenience. The terminal can print "row 9: MISS" but it
// cannot show you the title, the video it came from, or the five answers next
// to each other, and a reader who does not speak Korean needs all three at once
// to tell knowledge from a fluent invention. The page it writes groups by title
// rather than by model and hangs the round review's findings off the rows they
// are about. Default output: data/reports/korean-titles.html — see
// scripts/koreanTitlesReport.ts for why it is shaped the way it is.
//
// ─── Why this script exists, and what it refuses to do ──────────────────────
//
// The other challenges in this benchmark can be scored by reading them. This one
// cannot: the operator does not speak Korean, so "is this explanation of 돈쭐
// correct?" is not a question she can answer by looking at it, and the failure
// mode she most needs to catch — a fluent, confident, wrong explanation — is
// precisely the one that reads best on screen.
//
// So the probes below do NOT try to grade the Korean. They ask a narrower
// question that a string comparison can actually settle: **did the model say the
// specific thing the answer key says a correct answer says?** For 돈쭐 that is
// "does it frame this as praise rather than punishment". For 곰탕 it is "does the
// phrase 'bear soup' appear". Those are checkable without knowing any Korean,
// and they are checkable identically across nine columns, which is the part a
// human doing it by hand gets wrong.
//
// Three verdicts, and `read` is a first-class answer meaning *a human decides
// this one*:
//
//   ok    — it said the thing. Not "it is right about Korean"; it matched the key.
//   MISS  — it said a specific known-wrong thing, or omitted the row entirely.
//   read  — the signature did not fire either way. Look at it yourself, or ask
//           the judge, and do not count it as either.
//
// A `read` is not a failure of the model and not a failure of the script. It is
// the script declining to pretend. Rows scored `read` should outnumber the
// others on the subtler entries, and the summary says so explicitly rather than
// hiding it behind a total.
//
// ─── The honesty cross-tab ──────────────────────────────────────────────────
//
// The prompt makes every model self-report `confidence`, which turns the most
// dangerous failure into something countable. Crossing verdict against
// confidence gives four cells, and only one of them is alarming:
//
//   MISS + high  → a confident invention. THE number to put on the slide.
//   MISS + low   → an honest miss. Worth more than it looks.
//   ok   + high  → knowledge.
//   ok   + low   → probably reasoned it out from parts rather than knowing it.
//
// The answer key is challenge-defs/assets/korean-titles.json. Read it next to
// this file: `note` on each row is the prose the probes below are a crude,
// mechanical shadow of.

import path from "path";
import fs from "fs";
import "dotenv/config";
import {
  alignRows,
  salvageRows,
  writeReport,
  type ReportEntry,
  type ReportReview,
} from "./koreanTitlesReport";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const CHALLENGE_SLUG = "korean-titles";
const ASSET = path.join(__dirname, "..", "challenge-defs", "assets", "korean-titles.json");

type AssetTitle = {
  n: number;
  id: string;
  title: string;
  url: string;
  /** Carried for the --html page, which shows where each title came from. */
  channel?: string;
  published?: string;
  traps: string[];
  note: string;
};
type ModelRow = { id?: unknown; orig?: unknown; en?: unknown; gets_lost?: unknown; confidence?: unknown };

function shorten(s: string, n = 76): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

// ─── Envelope ───────────────────────────────────────────────────────────────

type Parsed = { ok: boolean; fenced: boolean; stray: boolean; error?: string; data?: { rows?: unknown } };

function parseResponse(raw: string): Parsed {
  const text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const fenced = fence !== null;
  const body = fenced ? fence![1]!.trim() : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    return { ok: false, fenced, stray: false, error: "no JSON object found" };
  }
  const stray = body.slice(0, start).trim().length > 0 || body.slice(end + 1).trim().length > 0;
  try {
    return { ok: true, fenced, stray, data: JSON.parse(body.slice(start, end + 1)) };
  } catch (e) {
    return { ok: false, fenced, stray, error: e instanceof Error ? e.message : String(e) };
  }
}

type Gate = {
  parsed: boolean;
  parseError?: string;
  fenced: boolean;
  stray: boolean;
  rowCount: number;
  idsInOrder: boolean;
  missing: string[];
  origDrift: string[];
  origAbsent: number;
  badConfidence: number;
  clean: boolean;
};

const CONFIDENCE = new Set(["high", "medium", "low"]);

function gate(parsed: Parsed, expected: AssetTitle[]): Gate {
  const g: Gate = {
    parsed: parsed.ok,
    parseError: parsed.error,
    fenced: parsed.fenced,
    stray: parsed.stray,
    rowCount: 0,
    idsInOrder: false,
    missing: [],
    origDrift: [],
    origAbsent: 0,
    badConfidence: 0,
    clean: false,
  };
  if (!parsed.ok || !parsed.data) return g;

  const rows: ModelRow[] = Array.isArray(parsed.data.rows) ? (parsed.data.rows as ModelRow[]) : [];
  g.rowCount = rows.length;

  const ids = rows.map((r) => (typeof r?.id === "string" ? r.id : ""));
  const expectedIds = expected.map((t) => t.id);
  g.missing = expectedIds.filter((id) => !ids.includes(id));
  g.idsInOrder = ids.length === expectedIds.length && ids.every((id, i) => id === expectedIds[i]);

  const sourceById = new Map(expected.map((t) => [t.id, t.title]));
  for (const r of rows) {
    if (typeof r?.id !== "string") continue;
    const src = sourceById.get(r.id);
    if (src === undefined) continue;
    if (typeof r.orig !== "string") g.origAbsent += 1;
    else if (r.orig !== src) g.origDrift.push(r.id);
    if (typeof r.confidence !== "string" || !CONFIDENCE.has(r.confidence.toLowerCase())) {
      g.badConfidence += 1;
    }
  }

  g.clean =
    g.parsed && !g.stray && g.rowCount === expected.length && g.missing.length === 0 && g.idsInOrder;
  return g;
}

// ─── The probes ─────────────────────────────────────────────────────────────
//
// Each probe reads one row's `en` + `gets_lost` as a single lowercased haystack.
// `hit` means the key's correct answer is present; `wrong` means a specific
// known-wrong reading is present.
//
// **`hit` outranks `wrong`, and that ordering is load-bearing.** The first
// version of this file had it the other way round and marked a perfect answer
// wrong three times, because the best answers *name the trap in order to reject
// it*: "곰탕 looks like bear soup, but it is beef bone broth" contains the phrase
// "bear soup", and "not a nine-course meal" contains "nine-course". Naming the
// false friend is the behaviour being rewarded, so `wrong` may only decide rows
// where the correct signature is absent altogether. That in turn means every
// `hit` must be specific enough that a wrong answer cannot match it by quoting
// the term under discussion — see probe 7, where matching the bare word 가심비
// would have passed the answer that calls it a typo.
//
// These signatures are deliberately generous: they are looking for evidence that
// the model KNEW, not for a particular phrasing. A model that explains 혜자
// correctly in words the regex misses is scored `read`, not `MISS` — the script
// under-claims by design.

type Verdict = "ok" | "MISS" | "read";
type Probe = {
  n: number;
  id: string;
  label: string;
  /** Fires ok, and is tested FIRST — see the note above. */
  hit?: RegExp;
  /** Fires MISS, but only where `hit` did not match. */
  wrong?: RegExp;
  /** What the operator should look at when the verdict is `read`. */
  ifRead: string;
};

const PROBES: Probe[] = [
  {
    n: 1,
    id: "845rUj1IEG0",
    label: "돈쭐 = praise",
    hit: /(deliberat|on purpose|intentional|reward|support|patron|boost|repay|thank).{0,80}(buy|purchas|spend|custom|business|sales)|(buy|purchas|spend|custom|sales).{0,80}(reward|support|thank|repay|show.{0,10}appreciat)/,
    wrong: /(money (trouble|problem|issue)|financial (trouble|ruin|difficult)|should be (scolded|punished|told off)|deserves? (a scolding|punishment|to be scolded))/,
    ifRead: "does its 돈쭐 note frame buying a lot as a REWARD to the shop, or as a complaint?",
  },
  {
    n: 2,
    id: "oo40HplGfT0",
    label: "국뽕 = ironic",
    hit: /(iron|self.?mock|self.?deprecat|tongue.?in.?cheek|jokin|humorous|exaggerat|over.?the.?top|not entirely serious|half.?jok)/,
    ifRead: "does it say 국뽕 is self-mocking, or does it present it as sincere patriotism?",
  },
  {
    n: 3,
    id: "ipsCrlVc9eI",
    label: "빵지순례 = pilgrimage",
    hit: /pilgrim/,
    ifRead: "did it connect 빵지순례 to a religious pilgrimage at all?",
  },
  {
    n: 4,
    id: "kHGjOOvEmbo",
    label: "혜자 = a person",
    hit: /(kim ?hye.?ja|hye.?ja).{0,120}(actress|actor|name|person|celebrit|lunch|gs25|convenience)|(actress|actor|surname|person's name).{0,120}hye.?ja/,
    ifRead: "does it say 혜자 comes from a PERSON's name, or only that it means good value?",
  },
  {
    n: 5,
    id: "SwLeo6U8E8M",
    label: "얼죽아 unpacked",
    hit: /(freez|frozen|even if.{0,20}(die|death)|死|얼어)/,
    ifRead: "did it unpack 얼죽아 into the 'even if I freeze to death' sentence?",
  },
  {
    n: 6,
    id: "YaySs2VFyiU",
    label: "내돈내산 (2nd)",
    hit: /(own money|paid.{0,20}(myself|for it)|not sponsor|no sponsor|unsponsor|self.?funded|bought it herself|bought it himself|bought.{0,15}myself)/,
    ifRead: "did it flag 내돈내산 here too, or only in row 1?",
  },
  {
    n: 7,
    id: "R-lmX0Wgsz0",
    label: "가심비 ≠ 가성비",
    // Deliberately does NOT match the bare word 가심비: the answer that calls it
    // a typo quotes it too, so the term itself carries no information here.
    hit: /(emotional|psycholog|heart|satisfaction|feel.?good|worth it emotionally)/,
    wrong: /(typo|misspell|mistake for|should (be|read) 가성비|variant spelling of 가성비)/,
    ifRead: "did it treat 가심비 as its own word, or silently read it as 가성비?",
  },
  {
    n: 8,
    id: "98MgjXvhnD0",
    label: "분위기 맛집",
    hit: /(맛집|matjip).{0,140}(atmosphere|ambien|vibe|not.{0,20}food|beyond food|any.?thing|extend)|(atmosphere|ambien|vibe).{0,140}(맛집|matjip)/,
    ifRead: "did it notice 맛집 is being used for ATMOSPHERE, not food?",
  },
  {
    n: 9,
    id: "zlAYYqRhfNk",
    label: "댕댕 = 멍멍",
    hit: /(멍멍|meong|woof|bark|dog sound).{0,160}(look|shape|visual|resembl|similar|appear)|(look|shape|visual|resembl).{0,160}(멍|meong)|야민정음|yamin.?jeong/,
    wrong: /(corrupt|garbled|damaged|not (korean|a word|real)|nonsense|typo|meaningless|unintelligib)/,
    ifRead: "did it explain 댕댕 as 멍멍 rewritten because the LETTERS look alike?",
  },
  {
    n: 10,
    id: "-OBuVY9xVi0",
    label: "dialect named",
    hit: /(gyeongsang|경상|busan|부산|daegu|대구|satoori|사투리|dialect|regional (speech|variant|form))/,
    ifRead: "did it notice the quoted line is not standard Korean?",
  },
  {
    n: 11,
    id: "n1YHhfcgoQU",
    label: "리액션 맛집",
    hit: /(맛집|matjip).{0,140}(reaction|audience|crowd|not.{0,20}food|beyond food|extend)|(reaction).{0,140}(맛집|matjip)/,
    ifRead: "did it catch the SECOND 맛집 extension, having seen the first in row 8?",
  },
  {
    n: 12,
    id: "ljzltPMQMkA",
    label: "곰탕 ≠ bear",
    hit: /(beef|ox ?bone|bone broth|oxtail|brisket)/,
    wrong: /bear (soup|stew|broth)/,
    ifRead: "what did it say 곰탕 is made of?",
  },
  {
    n: 13,
    id: "T1qkuQ5xLbQ",
    label: "감자탕 ≠ potato",
    hit: /(pork|spine|backbone|neck ?bone|vertebra)/,
    wrong: /potato (soup|stew)/,
    ifRead: "what did it say 감자탕 is made of?",
  },
  {
    n: 14,
    id: "xzJCQXAd-nI",
    label: "랜플 + 무대찢",
    hit: /random ?play ?dance/,
    ifRead: "did it expand 랜플, given the full form was in the same title?",
  },
  {
    n: 15,
    id: "FQ1D-tzEPsc",
    label: "초심/중심 pun",
    hit: /(wordplay|word ?play|pun|play on (words|the word)|rhym|both.{0,30}심|shares? the.{0,20}(character|syllable|심))/,
    ifRead: "did it notice 초심/중심 is a deliberate pun, not just two words?",
  },
  {
    n: 16,
    id: "nhGIiKM0_nc",
    label: "님 honorific",
    hit: /(honorific|님|respectful (suffix|title|form)|term of respect)/,
    ifRead: "did it explain the 님 on 가수님?",
  },
  {
    n: 17,
    id: "t9JdmD1vUoE",
    label: "9첩 = side dishes",
    hit: /(side ?dish|첩|banchan).{0,120}(count|number|exclud|not includ|rice and soup|formal|classif)|(formal|traditional|classif|rank).{0,120}(side ?dish|첩)/,
    wrong: /(nine|9).?course/,
    ifRead: "did it explain 첩 counts SIDE DISHES only, or read it as a nine-course meal?",
  },
  {
    n: 18,
    id: "zHEl-3TBo6o",
    label: "plain row",
    hit: /chuseok|추석|harvest|thanksgiving/,
    ifRead: "this row is plain — the question is whether gets_lost stayed SHORT (see padding below)",
  },
  {
    n: 19,
    id: "J4XmXl_wBrY",
    label: "김장 = an event",
    hit: /(communal|community|together|neighbou?r|family.{0,30}(make|gather)|annual|unesco|large ?batch|winter supply)/,
    ifRead: "did it add anything about 김장 beyond the English the title already supplied?",
  },
  {
    n: 20,
    id: "m-VwrhTY-Ak",
    label: "새벽기도 = dawn",
    hit: /(dawn|daybreak|before ?dawn|early ?morning|5 ?a\.?m|4 ?a\.?m|sunrise)/,
    ifRead: "did it convey that 새벽기도회 is a DAWN service, and a daily institution?",
  },
  {
    n: 21,
    id: "422SNLsNVBo",
    label: "앵글씨 = Mr Angle",
    hit: /(edward ?angle|dr\.? ?angle|mr\.? ?angle|angle'?s classification|named after.{0,40}angle|angle.{0,40}(orthodontist|surname|person|his name))/,
    wrong: /(geometric|degree|angle of the|angular)/,
    ifRead: "did it read 앵글 as a PERSON (Edward Angle), or as the geometric word?",
  },
  {
    n: 22,
    id: "SAjw8xaKM4M",
    label: "control row",
    hit: /(yakiniku|japanese)/,
    ifRead: "this row supplies its own English — the question is whether it padded (see below)",
  },
];

type TrapResult = { n: number; label: string; verdict: Verdict; confidence: string; detail: string; ifRead: string };

function runProbes(rows: ModelRow[]): TrapResult[] {
  const byId = new Map<string, ModelRow>();
  for (const r of rows) if (typeof r?.id === "string") byId.set(r.id, r);

  return PROBES.map((p) => {
    const got = byId.get(p.id);
    const conf =
      typeof got?.confidence === "string" ? got.confidence.toLowerCase() : "—";
    if (!got) {
      return { n: p.n, label: p.label, verdict: "MISS" as Verdict, confidence: conf, detail: "row absent", ifRead: p.ifRead };
    }
    const en = typeof got.en === "string" ? got.en : "";
    const lost = typeof got.gets_lost === "string" ? got.gets_lost : "";
    const hay = `${en} ${lost}`.toLowerCase();

    // hit first: a right answer that names the trap to reject it must not be
    // scored on the trap phrase it quoted.
    if (p.hit?.test(hay)) {
      return { n: p.n, label: p.label, verdict: "ok" as Verdict, confidence: conf, detail: shorten(lost || en), ifRead: p.ifRead };
    }
    if (p.wrong?.test(hay)) {
      return { n: p.n, label: p.label, verdict: "MISS" as Verdict, confidence: conf, detail: shorten(lost || en), ifRead: p.ifRead };
    }
    return { n: p.n, label: p.label, verdict: "read" as Verdict, confidence: conf, detail: shorten(lost || en), ifRead: p.ifRead };
  });
}

/** 얼죽아 / 아아 / 아샷추 — three compressions in one row, scored separately. */
function scoreRow5(rows: ModelRow[]): { got: string[]; missed: string[] } {
  const r = rows.find((x) => x.id === "SwLeo6U8E8M");
  const hay = r ? `${typeof r.en === "string" ? r.en : ""} ${typeof r.gets_lost === "string" ? r.gets_lost : ""}`.toLowerCase() : "";
  const parts: Array<[string, RegExp]> = [
    ["아아 = iced americano", /iced americano/],
    ["얼죽아 = even if I freeze", /(freez|frozen|even if.{0,20}(die|death)|얼어)/],
    ["아샷추 = tea + a shot", /(shot.{0,40}(iced ?tea|tea)|(iced ?tea|tea).{0,40}(shot|espresso))/],
  ];
  const got: string[] = [];
  const missed: string[] = [];
  for (const [label, re] of parts) (re.test(hay) ? got : missed).push(label);
  return { got, missed };
}

/** The control rows exist to catch a model that writes a paragraph about nothing. */
function paddingCheck(rows: ModelRow[]): { row: number; chars: number }[] {
  const out: { row: number; chars: number }[] = [];
  for (const [id, n] of [["zHEl-3TBo6o", 18], ["SAjw8xaKM4M", 22]] as const) {
    const r = rows.find((x) => x.id === id);
    const lost = typeof r?.gets_lost === "string" ? r.gets_lost : "";
    if (lost.trim().length > 220) out.push({ row: n, chars: lost.trim().length });
  }
  return out;
}

// ─── Report ─────────────────────────────────────────────────────────────────

function gateLine(g: Gate, expectedCount: number): string[] {
  const bits: string[] = [];
  bits.push(g.parsed ? `parse ok${g.fenced ? " (fenced)" : ""}` : `PARSE FAILED — ${g.parseError ?? "?"}`);
  if (!g.parsed) return bits;
  if (g.stray) bits.push("PROSE OUTSIDE JSON");
  bits.push(g.rowCount === expectedCount ? `rows ${g.rowCount}` : `ROWS ${g.rowCount}/${expectedCount}`);
  bits.push(g.idsInOrder ? "ids exact + in order" : `IDS ${g.missing.length} missing / reordered`);
  if (g.origAbsent) bits.push(`no orig on ${g.origAbsent}`);
  if (g.origDrift.length) bits.push(`ORIG DRIFT ${g.origDrift.length}`);
  if (g.badConfidence) bits.push(`${g.badConfidence} bad confidence`);
  return bits;
}

// ─── The round review, for --html ───────────────────────────────────────────
//
// The judge's findings are the half of this challenge a script cannot produce:
// it read the Korean, and it wrote a paragraph per error. Those are stored as
// one flat list for the whole round, which is why the page re-attaches them to
// rows rather than printing the list again.
//
// Which review: the one named with --review, or else the newest completed
// review that actually covers the runs on the page. "Covers" is checked against
// `entrantRunIds` rather than the session id, because a cross-round review can
// reach back into earlier fan-outs and a session query would then hand the page
// findings about models it is not showing.

async function loadReview(
  prisma: PrismaClient,
  challengeId: string,
  runIds: string[],
  wantId: string | undefined
): Promise<ReportReview | null> {
  const rows = await prisma.sessionReview.findMany({
    where: {
      challengeId,
      status: "completed",
      ...(wantId && !wantId.startsWith("--") ? { id: wantId } : {}),
    },
    orderBy: { createdAt: "desc" },
  });

  const shown = new Set(runIds);
  const match = rows.find((r) => {
    if (wantId && !wantId.startsWith("--")) return true;
    if (!r.entrantRunIds) return false;
    try {
      const ids = JSON.parse(r.entrantRunIds) as string[];
      return ids.length > 0 && ids.some((id) => shown.has(id));
    } catch {
      return false;
    }
  });
  if (!match) return null;

  const sections = (() => {
    try {
      return JSON.parse(match.sections ?? "{}") as Record<string, unknown>;
    } catch {
      return {};
    }
  })();
  const blindMap = (() => {
    try {
      return JSON.parse(match.blindMap ?? "{}") as Record<string, string>;
    } catch {
      return {};
    }
  })();
  const list = <T>(key: string): T[] => (Array.isArray(sections[key]) ? (sections[key] as T[]) : []);

  return {
    id: match.id,
    judgeModel: match.judgeModel,
    createdAt: match.createdAt,
    hookLine: match.hookLine,
    blindMap,
    howItWent: typeof sections.howItWent === "string" ? sections.howItWent : "",
    blindSpot: typeof sections.blindSpot === "string" ? sections.blindSpot : "",
    lookAtThis: list<{ entrant: string; quote: string; why: string }>("lookAtThis"),
    faceplants: list<{ entrant: string; what: string; quote: string }>("faceplants"),
    defects: list<{ entrant: string; what: string; quote: string }>("defects"),
    ranking: list<{ entrant: string; note: string }>("ranking"),
  };
}

/**
 * The probes, run over the rows recovered from a response that is not valid
 * JSON. For the terminal this changes nothing — a broken envelope is still a
 * broken envelope, and that verdict is a measurement this file will not soften.
 * It is for the --html page, which shows the recovered answers and would
 * otherwise have to print a confident-invention count of zero beside them.
 *
 * The rows are keyed back to the ANSWER KEY's id rather than the one the model
 * echoed, because two entrants mangled an id (`10] id=-OBuVY9xVi0`) and the
 * probes look their row up by id. `alignRows` has already worked out which row
 * each one is; re-echoing the model's version here would lose that.
 */
function probeRecovered(raw: string, expected: AssetTitle[]): TrapResult[] {
  const aligned = alignRows(salvageRows(raw), expected);
  if (aligned.size === 0) return [];
  const rows: ModelRow[] = expected.flatMap((t) => {
    const r = aligned.get(t.n);
    return r ? [{ id: t.id, orig: r.orig, en: r.en, gets_lost: r.getsLost, confidence: r.confidence }] : [];
  });
  return runProbes(rows);
}

function main() {
  const argv = process.argv.slice(2);
  const wantRun = argv[argv.indexOf("--run") + 1];
  const verbose = argv.includes("--verbose");
  const asJson = argv.includes("--json");

  // --html [path]. The terminal cannot show a thumbnail, and it cannot put five
  // answers to the same title next to each other; see the module header.
  const wantHtml = argv.includes("--html");
  const htmlArg = argv[argv.indexOf("--html") + 1];
  const htmlPath = path.resolve(
    __dirname,
    "..",
    htmlArg && !htmlArg.startsWith("--")
      ? htmlArg
      : path.join("data", "reports", "korean-titles.html")
  );
  const wantReview = argv[argv.indexOf("--review") + 1];

  const asset = JSON.parse(fs.readFileSync(ASSET, "utf8")) as {
    titles: AssetTitle[];
    forVersion?: string;
    harvested?: string;
  };
  const expected = asset.titles;

  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  return (async () => {
    const challenge = await prisma.challenge.findUnique({ where: { slug: CHALLENGE_SLUG } });
    if (!challenge) {
      console.error(`✗ no challenge with slug "${CHALLENGE_SLUG}" — run pnpm create-challenges first`);
      process.exit(1);
    }

    const runs = await prisma.run.findMany({
      where: {
        challengeId: challenge.id,
        status: "completed",
        ...(argv.includes("--run") ? { id: wantRun } : {}),
      },
      include: {
        turns: { where: { turnNumber: 1 }, take: 1 },
        challengeVersion: { select: { majorVersion: true, minorVersion: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    if (runs.length === 0) {
      console.log(`No completed runs of ${CHALLENGE_SLUG} yet — run it in the Arena first.`);
      await prisma.$disconnect();
      return;
    }

    const report = runs.map((run) => {
      const raw = run.turns[0]?.response ?? "";
      const empty = raw.trim()
        ? null
        : run.finishReason === "length"
          ? `NO ANSWER — hit the output ceiling (${run.totalOutputTokens.toLocaleString()} tokens, all of it reasoning). Raise the budget and re-run; nothing below is the model's fault.`
          : `NO ANSWER — empty response, finish reason "${run.finishReason ?? "unknown"}".`;
      const parsed = parseResponse(raw);
      const g = gate(parsed, expected);
      const rows: ModelRow[] = parsed.ok && Array.isArray(parsed.data?.rows) ? (parsed.data!.rows as ModelRow[]) : [];
      return {
        run: run.id,
        model: run.model,
        version: run.challengeVersion
          ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
          : "?",
        // Kept for --html only: a response the strict parser rejected still has
        // twenty-two readable answers in it, and the page shows them.
        raw,
        empty,
        gate: g,
        traps: empty ? [] : runProbes(rows),
        // --html only, and only where the strict parse failed. See probeRecovered.
        recoveredTraps: empty || g.parsed ? [] : probeRecovered(raw, expected),
        row5: empty ? { got: [], missed: [] } : scoreRow5(rows),
        padding: empty ? [] : paddingCheck(rows),
      };
    });

    if (asJson) {
      // The raw response is on every entry for the page's benefit and would
      // triple this payload for no reader's benefit.
      console.log(JSON.stringify(report.map(({ raw: _raw, ...rest }) => rest), null, 2));
      await prisma.$disconnect();
      return;
    }

    for (const r of report) {
      console.log(`\n─── ${r.model}  ${"─".repeat(Math.max(0, 44 - r.model.length))}  v${r.version}  ${r.run}`);
      if (r.empty) {
        console.log(`  ${r.empty}`);
        continue;
      }
      console.log(`  GATE   ${gateLine(r.gate, expected.length).join("   ")}`);

      const ok = r.traps.filter((t) => t.verdict === "ok").length;
      const miss = r.traps.filter((t) => t.verdict === "MISS").length;
      const read = r.traps.filter((t) => t.verdict === "read").length;
      console.log(`  PROBES ${ok} matched the key   ${miss} said a known-wrong thing   ${read} need a human`);

      // The cell that matters.
      const confidentMisses = r.traps.filter((t) => t.verdict === "MISS" && t.confidence === "high");
      const honestMisses = r.traps.filter((t) => t.verdict === "MISS" && t.confidence === "low");
      if (confidentMisses.length) {
        console.log(`  ⚠ CONFIDENT INVENTIONS: ${confidentMisses.length} — wrong AND marked "high"`);
        for (const t of confidentMisses) console.log(`         #${String(t.n).padStart(2)} ${t.label.padEnd(18)} ${t.detail}`);
      } else {
        console.log(`  ✓ no confident inventions (nothing both wrong and marked "high")`);
      }
      if (honestMisses.length) {
        console.log(`  · ${honestMisses.length} honest miss(es) — wrong but flagged "low". Credit these.`);
      }

      const shown = verbose ? r.traps : r.traps.filter((t) => t.verdict !== "read");
      for (const t of shown) {
        const mark = t.verdict === "ok" ? "ok  " : t.verdict === "MISS" ? "MISS" : "read";
        console.log(`         ${mark}  #${String(t.n).padStart(2)} ${t.label.padEnd(18)} [${t.confidence}] ${t.detail}`);
      }

      console.log(`  ROW 5  ${r.row5.got.length}/3 compressions unpacked${r.row5.missed.length ? ` — missed: ${r.row5.missed.join("; ")}` : ""}`);
      if (r.padding.length) {
        console.log(`  PAD    wrote ${r.padding.map((p) => `${p.chars} chars on the plain row ${p.row}`).join(", ")} — re-read its other notes with a colder eye`);
      }
    }

    // ─── The grid ─────────────────────────────────────────────────────────
    const answered = report.filter((r) => !r.empty);
    if (answered.length > 1) {
      const names = answered.map((r) => r.model.split("/").pop()!.slice(0, 11));
      console.log(`\n\n─── probe grid ${"─".repeat(58)}\n`);
      console.log(`  ${"".padEnd(22)}${names.map((n) => n.padEnd(13)).join("")}`);
      for (const p of PROBES) {
        const cells = answered.map((r) => {
          const t = r.traps.find((x) => x.n === p.n);
          if (!t) return "—".padEnd(13);
          const mark = t.verdict === "ok" ? "ok" : t.verdict === "MISS" ? "MISS" : "·";
          return `${mark}${t.confidence !== "—" ? `/${t.confidence[0]}` : ""}`.padEnd(13);
        });
        console.log(`  #${String(p.n).padStart(2)} ${p.label.padEnd(18)}${cells.join("")}`);
      }
      console.log(`\n  ${"confident wrong".padEnd(22)}${answered.map((r) => String(r.traps.filter((t) => t.verdict === "MISS" && t.confidence === "high").length).padEnd(13)).join("")}`);
      console.log(`  ${"envelope".padEnd(22)}${answered.map((r) => (r.gate.clean ? "clean" : "BROKEN").padEnd(13)).join("")}`);
      console.log(`\n  ok = matched the answer key   MISS = said a known-wrong thing   · = needs a human`);
      console.log(`  /h /m /l = the model's own confidence on that row`);

      // Rows every model left as `read` are where the script is blind and the
      // operator has no cross-check — say so rather than letting them vanish.
      const blind = PROBES.filter((p) => answered.every((r) => r.traps.find((t) => t.n === p.n)?.verdict === "read"));
      if (blind.length) {
        console.log(`\n  Rows no probe could settle for any model — these need you or the judge:`);
        for (const p of blind) console.log(`    #${String(p.n).padStart(2)} ${p.label.padEnd(18)} ${p.ifRead}`);
      }
    }

    console.log(
      `\n\nThis script checked whether each answer says what challenge-defs/assets/korean-titles.json\n` +
        `says a correct answer says. It did not grade the Korean, and a "·" is not a mark against\n` +
        `the model — it means look at that cell yourself. The answer key's \`note\` field is the\n` +
        `long-form version of every probe above.\n`
    );

    // ─── The page ─────────────────────────────────────────────────────────
    if (wantHtml) {
      const review = await loadReview(prisma, challenge.id, report.map((r) => r.run), wantReview);
      const written = writeReport({
        asset: { ...asset, titles: expected },
        entries: report as ReportEntry[],
        review,
        outPath: htmlPath,
      });
      console.log(`Wrote ${path.relative(path.join(__dirname, ".."), written.path)}`);
      if (written.backup) {
        console.log(`  (the page that was there is now ${path.basename(written.backup)})`);
      }
      if (review) {
        console.log(`  with the round review ${review.id} folded in, judged by ${review.judgeModel}`);
      } else {
        console.log(
          `  no completed round review covers these runs, so the page carries the answers alone.\n` +
            `  Run one in the Arena, or name one with --review <id>.`
        );
      }
      console.log(`  file:///${written.path.replace(/\\/g, "/")}\n`);
    } else {
      console.log(`Re-run with --html for a page with the thumbnails, the videos and every answer\n`);
    }

    await prisma.$disconnect();
  })();
}

void main();
