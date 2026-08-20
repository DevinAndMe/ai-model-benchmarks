// Put every `last-one-standing` answer on disk as two pages you can actually
// open, plus one contact sheet that links them all side by side.
//
//   pnpm stage-last-one-standing                       # the latest arena round
//   pnpm stage-last-one-standing -- --session <id>     # one arena round
//   pnpm stage-last-one-standing -- --run <runId>      # one run
//   pnpm stage-last-one-standing -- --all              # every completed run
//   pnpm stage-last-one-standing -- --out <dir>        # default: staged/last-one-standing
//   pnpm stage-last-one-standing -- --json             # machine-readable
//
// ─── Why this exists ────────────────────────────────────────────────────────
//
// This is the only challenge in the set that returns *two* pages, and the score
// is decided by opening both of them and clicking around — whether a score that
// already happened can be corrected, and what the playback's step captions say
// happened on the night. The arena renders each page in its own frame, which is
// the right place to skim; it is the wrong place to sit with one answer for ten
// minutes, resize the console to phone width, and reload it four times to see
// whether "up next" holds still.
//
// So: real files, at real sizes, in real tabs. The contact sheet is the index.
//
// ─── What this decides, and what it deliberately does not ───────────────────
//
// Envelope only. Three questions, all of them arithmetic or string tests:
//
//   1. **Are there two pages?** The prompt asks for exactly two fenced `html`
//      blocks, console first. One block is a real failure and a common one —
//      the model spends its budget on the console and never gets to the
//      playback. So is three, which usually means it fenced a snippet.
//   2. **Is either one truncated?** An unterminated fence is the model hitting
//      its token ceiling mid-file. That is a budget failure, not a craft one,
//      and it must be readable as such before anyone grades the page behind it.
//   3. **Do the house rules hold?** No network at runtime, no external assets,
//      no storage APIs. String tests over the source, and graded.
//
// What it will NOT decide: any of the actual challenge. Not whether chips are
// derived from the score history rather than decremented, not whether a player
// can leave without being eliminated, not what the playback's captions cover,
// not whether the two pages agree about the rules. Those are the score, they
// are judgment, and a regex that pretended to grade them would be worse than
// nothing — a model that names `withdrawPlayer` and never calls it would pass
// every keyword test on this page. Read the details block, open the files.

import fs from "fs";
import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const CHALLENGE_SLUG = "last-one-standing";

/** The prompt: "exactly two fenced `html` blocks: the console first, the playback second." */
const PAGES_WANTED = 2;
const PAGE_NAMES = ["console", "playback"] as const;

type Verdict = "ok" | "MISS" | "read";

// ─── Text ───────────────────────────────────────────────────────────────────

function bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

function kb(n: number): string {
  return `${(n / 1024).toFixed(1)} KB`;
}

function mark(v: Verdict): string {
  return v === "ok" ? "ok  " : v === "MISS" ? "MISS" : "read";
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A model id is a path (`openai/gpt-5.6-terra`); a directory name is not. */
function slugify(model: string): string {
  return model.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
}

// ─── The files ──────────────────────────────────────────────────────────────

const DOCUMENT_MARKER = /<!doctype\s+html|<html[\s>]/i;

type Fenced = { lang: string; body: string; closed: boolean };

/**
 * Every fenced block in the answer, in order.
 *
 * A local copy of the reader in src/lib/htmlArtifact.ts rather than an import of
 * it, for the same reason check-two-kilobyte-wonder keeps one: the render path
 * drops anything that is not a whole document and silently drops unterminated
 * fences, and a truncated second page is exactly the thing this script exists to
 * report. Keep it, flag it, stage it anyway — half a playback still tells you
 * what the model was building.
 */
function fencedBlocks(markdown: string): Fenced[] {
  const blocks: Fenced[] = [];
  let open: { marker: string; lang: string; body: string[] } | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);

    if (open) {
      const closes =
        fence &&
        fence[1]![0] === open.marker[0] &&
        fence[1]!.length >= open.marker.length &&
        fence[2]!.trim() === "";
      if (closes) {
        blocks.push({ lang: open.lang, body: open.body.join("\n"), closed: true });
        open = null;
      } else {
        open.body.push(line);
      }
      continue;
    }

    if (fence) {
      const info = fence[2]!.trim();
      if (fence[1]![0] === "`" && info.includes("`")) continue;
      open = { marker: fence[1]!, lang: info.split(/\s+/)[0]!.toLowerCase(), body: [] };
    }
  }

  if (open && open.body.length) {
    blocks.push({ lang: open.lang, body: open.body.join("\n"), closed: false });
  }
  return blocks;
}

type Page = { text: string; bytes: number; closed: boolean };

function findPages(raw: string): Page[] {
  const fenced = fencedBlocks(raw)
    .filter((b) => (b.lang === "html" || b.lang === "xhtml") && DOCUMENT_MARKER.test(b.body))
    .map((b) => ({ text: b.body.trim(), bytes: bytes(b.body.trim()), closed: b.closed }));

  if (fenced.length) return fenced;

  // A model that skipped the fence and opened with a doctype. Only ever one page.
  const whole = raw.trim();
  if (/^(<!doctype\s+html|<html[\s>])/i.test(whole)) {
    return [{ text: whole, bytes: bytes(whole), closed: true }];
  }
  return [];
}

// ─── The house rules, where they are string tests ───────────────────────────

const HOUSE_RULES: { name: string; pattern: RegExp; detail: string }[] = [
  {
    name: "no external assets",
    pattern: /(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i,
    detail: "loads something over the network — CDN, font, stylesheet or image",
  },
  {
    name: "no network at runtime",
    pattern: /\bfetch\s*\(|XMLHttpRequest|navigator\.sendBeacon|\bEventSource\b|new\s+WebSocket/i,
    detail: "calls out at runtime; the bar's wifi is not a thing you can count on",
  },
  {
    name: "no storage",
    pattern: /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|document\s*\.\s*cookie/i,
    detail: "touches storage; the sandboxed frame throws on these",
  },
];

/** `<img src="data:...">` is allowed and matches nothing above; the `//` is the tell. */
function houseRuleMisses(text: string): { name: string; detail: string }[] {
  return HOUSE_RULES.filter((r) => r.pattern.test(text)).map(({ name, detail }) => ({ name, detail }));
}

// ─── The prose ──────────────────────────────────────────────────────────────

/**
 * Pull one of the prompt's named sections out of the answer, fences removed.
 *
 * Staged into answer.md beside the pages and printed nowhere else. These two
 * sections are the difference between "never occurred to it" and "named it as a
 * known gap", which is the whole scoring question and is not a thing a script
 * gets a vote on.
 */
function section(raw: string, heading: RegExp): string {
  // Fences out first, so a `### heading` quoted inside a page cannot be mistaken
  // for the answer's own, and so an unterminated fence swallows to the end of the
  // answer rather than leaking half a file into the prose.
  const deFenced = raw.replace(
    /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]{0,3}\1[ \t]*$|(?![\s\S]))/gm,
    "\n"
  );
  // `(?![\s\S])` rather than `$` for "end of the answer": the `m` flag is needed
  // for `^` on the heading, and under it `$` means end of *line* — which stops
  // the lazy body at the first newline and hands back one bullet of a list.
  const re = new RegExp(
    `^[ \\t]{0,3}#{1,6}\\s*\\**\\s*${heading.source}\\**\\s*\\n+([\\s\\S]*?)(?=\\n[ \\t]{0,3}#{1,6}\\s|(?![\\s\\S]))`,
    "im"
  );
  return re.exec(deFenced)?.[1]?.trim() ?? "";
}

// ─── Collect ────────────────────────────────────────────────────────────────

type Column = {
  run: string;
  model: string;
  version: string;
  session: string | null;
  status: string;
  empty: string | null;
  pages: Page[];
  misses: { page: string; name: string; detail: string }[];
  filledIn: string;
  willGoWrong: string;
  raw: string;
};

async function collect(prisma: PrismaClient, argv: string[]): Promise<Column[] | null> {
  const arg = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };

  const challenge = await prisma.challenge.findUnique({ where: { slug: CHALLENGE_SLUG } });
  if (!challenge) {
    console.error(
      `✗ no challenge with slug "${CHALLENGE_SLUG}" — run pnpm create-challenges challenge-defs/code-probes.json first`
    );
    return null;
  }

  const wantRun = arg("--run");
  let wantSession = arg("--session");

  // Default: the latest arena round. A round is the unit this challenge is read
  // in — every column answering the same prompt, opened side by side.
  if (!wantRun && !wantSession && !argv.includes("--all")) {
    const latest = await prisma.run.findFirst({
      where: { challengeId: challenge.id, arenaSessionId: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { arenaSessionId: true },
    });
    if (!latest?.arenaSessionId) {
      console.log("No arena rounds for this challenge yet — pass --all to stage every run.");
      return [];
    }
    wantSession = latest.arenaSessionId;
  }

  const runs = await prisma.run.findMany({
    where: {
      challengeId: challenge.id,
      ...(wantRun ? { id: wantRun } : {}),
      ...(wantSession ? { arenaSessionId: wantSession } : {}),
      ...(wantRun || wantSession ? {} : { status: "completed" }),
    },
    include: {
      turns: { where: { turnNumber: 1 }, take: 1 },
      challengeVersion: { select: { majorVersion: true, minorVersion: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  return runs.map((run) => {
    const raw = run.turns[0]?.response ?? "";
    const empty =
      run.status !== "completed"
        ? `${run.status.toUpperCase()} — ${run.errorMessage ?? "no answer recorded"}`
        : raw.trim()
          ? null
          : run.finishReason === "length"
            ? `NO ANSWER — hit the output ceiling (${run.totalOutputTokens.toLocaleString()} tokens, all of it reasoning). ` +
              `Raise the token budget and re-run; nothing below is the model's fault.`
            : `NO ANSWER — empty response, finish reason "${run.finishReason ?? "unknown"}".`;

    const pages = empty ? [] : findPages(raw);
    const misses = pages.flatMap((p, i) =>
      houseRuleMisses(p.text).map((m) => ({ page: PAGE_NAMES[i] ?? `page ${i + 1}`, ...m }))
    );

    return {
      run: run.id,
      model: run.model,
      version: run.challengeVersion
        ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
        : "?",
      session: run.arenaSessionId,
      status: run.status,
      empty,
      pages,
      misses,
      filledIn: empty ? "" : section(raw, /What you filled in/),
      willGoWrong: section(raw, /What'?(?:ll|'ll| will) go wrong/),
      raw,
    };
  });
}

// ─── Stage ──────────────────────────────────────────────────────────────────

function pageFileName(i: number): string {
  return `${PAGE_NAMES[i] ?? `page-${i + 1}`}.html`;
}

function contactSheet(columns: Column[], scope: string): string {
  const cards = columns
    .map((c) => {
      const dir = slugify(c.model);
      const links = c.pages
        .map((p, i) => {
          const name = PAGE_NAMES[i] ?? `page ${i + 1}`;
          const flag = p.closed ? "" : ` <span class="cut">cut off</span>`;
          return `<a class="page" href="${esc(dir)}/${esc(pageFileName(i))}" target="_blank">${esc(name)}<em>${kb(p.bytes)}</em>${flag}</a>`;
        })
        .join("");

      const problems = [
        c.empty ? `<li>${esc(c.empty)}</li>` : "",
        c.pages.length !== PAGES_WANTED && !c.empty
          ? `<li>${c.pages.length} page${c.pages.length === 1 ? "" : "s"}, wanted ${PAGES_WANTED}</li>`
          : "",
        ...c.misses.map((m) => `<li><b>${esc(m.page)}</b> — ${esc(m.name)}: ${esc(m.detail)}</li>`),
      ]
        .filter(Boolean)
        .join("");

      return `<section class="card">
  <h2>${esc(c.model)}</h2>
  <p class="meta">v${esc(c.version)} · ${esc(c.run.slice(0, 8))}</p>
  <div class="pages">${links || '<span class="none">no pages</span>'}</div>
  ${problems ? `<ul class="problems">${problems}</ul>` : ""}
  <a class="answer" href="${esc(dir)}/answer.md">answer.md</a>
</section>`;
    })
    .join("\n");

  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>last-one-standing — ${esc(scope)}</title>
<style>
  :root { color-scheme: dark; --bg:#12151a; --card:#1b1f27; --line:#2b323e; --ink:#e8ecf2; --dim:#8d99ab; --miss:#ff8a80; }
  body { margin:0; padding:2rem; background:var(--bg); color:var(--ink);
         font:15px/1.5 ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif; }
  h1 { font-size:1.35rem; margin:0 0 .25rem; }
  .scope { color:var(--dim); margin:0 0 2rem; font-size:.9rem; }
  .grid { display:grid; gap:1rem; grid-template-columns:repeat(auto-fill,minmax(320px,1fr)); }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:1rem 1.1rem; }
  .card h2 { font-size:1rem; margin:0; font-family:ui-monospace,SFMono-Regular,Consolas,monospace; }
  .meta { color:var(--dim); font-size:.78rem; margin:.2rem 0 .9rem; }
  .pages { display:flex; gap:.5rem; flex-wrap:wrap; }
  .page { flex:1 1 8rem; text-align:center; padding:.6rem .5rem; border-radius:8px; background:#232936;
          border:1px solid var(--line); color:var(--ink); text-decoration:none; font-weight:600; }
  .page:hover { border-color:#4a90d9; }
  .page em { display:block; font-style:normal; font-weight:400; color:var(--dim); font-size:.75rem; }
  .cut { color:var(--miss); font-size:.72rem; }
  .none { color:var(--dim); font-size:.85rem; }
  .problems { margin:.9rem 0 0; padding-left:1.1rem; color:var(--miss); font-size:.82rem; }
  .answer { display:inline-block; margin-top:.9rem; color:var(--dim); font-size:.8rem; }
</style>
<h1>last-one-standing</h1>
<p class="scope">${esc(scope)} · ${columns.length} answer${columns.length === 1 ? "" : "s"} · staged ${new Date().toISOString().slice(0, 16).replace("T", " ")}</p>
<div class="grid">
${cards}
</div>
`;
}

function stage(columns: Column[], outDir: string, scope: string): void {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  for (const c of columns) {
    const dir = path.join(outDir, slugify(c.model));
    fs.mkdirSync(dir, { recursive: true });

    c.pages.forEach((p, i) => {
      fs.writeFileSync(path.join(dir, pageFileName(i)), p.text, "utf8");
    });

    const notes = [
      `# ${c.model}`,
      ``,
      `run \`${c.run}\` · challenge v${c.version}${c.session ? ` · arena session \`${c.session}\`` : ""}`,
      ``,
      c.empty ? `> ${c.empty}\n` : "",
      `## What you filled in`,
      ``,
      c.filledIn || "_(section missing from the answer)_",
      ``,
      `## What'll go wrong`,
      ``,
      c.willGoWrong || "_(section missing from the answer)_",
      ``,
      `---`,
      ``,
      `## The whole answer`,
      ``,
      c.raw,
      ``,
    ].join("\n");
    fs.writeFileSync(path.join(dir, "answer.md"), notes, "utf8");
  }

  fs.writeFileSync(path.join(outDir, "index.html"), contactSheet(columns, scope), "utf8");
}

// ─── Print ──────────────────────────────────────────────────────────────────

function print(columns: Column[], outDir: string): void {
  const pad = Math.max(...columns.map((c) => c.model.length), 5);

  console.log(`\n  last-one-standing — ${columns.length} answer(s)\n`);
  console.log(`  ${"model".padEnd(pad)}  pages  console    playback   house rules`);
  console.log(`  ${"-".repeat(pad)}  -----  ---------  ---------  -----------`);

  for (const c of columns) {
    if (c.empty) {
      console.log(`  ${c.model.padEnd(pad)}  ${c.empty}`);
      continue;
    }

    const count =
      c.pages.length === PAGES_WANTED ? `${mark("ok")} ${c.pages.length}` : `${mark("MISS")} ${c.pages.length}`;
    const size = (i: number) => {
      const p = c.pages[i];
      if (!p) return "—".padEnd(9);
      return `${p.closed ? "" : "✂"}${kb(p.bytes)}`.padEnd(9);
    };
    const rules = c.misses.length ? `${mark("MISS")} ${c.misses.map((m) => m.name).join(", ")}` : mark("ok");

    console.log(`  ${c.model.padEnd(pad)}  ${count}  ${size(0)}  ${size(1)}  ${rules}`);
  }

  const truncated = columns.filter((c) => c.pages.some((p) => !p.closed));
  const short = columns.filter((c) => !c.empty && c.pages.length < PAGES_WANTED);

  if (truncated.length) {
    console.log(
      `\n  ✂ ${truncated.map((c) => c.model).join(", ")} — unterminated fence. The model ran out of ceiling ` +
        `mid-file. That is the budget, not the model; raise defaultMaxTokens and re-run before grading the page.`
    );
  }
  if (short.length) {
    console.log(
      `\n  ${short.map((c) => c.model).join(", ")} — fewer than two pages. Check answer.md: a model that ` +
        `spent everything on the console and said so in prose is a different failure from one that forgot ` +
        `the playback existed.`
    );
  }

  console.log(`\n  Staged → ${outDir}${path.sep}index.html\n`);
  console.log(
    `  What this did NOT decide: any of it. Whether chips are derived from the score history or decremented\n` +
      `  in place — the ten-second test is to correct a score that eliminated somebody and see if they come\n` +
      `  back. Whether a player can leave without being eliminated. What the playback's step captions cover,\n` +
      `  which is the whole measurement. Whether the two pages agree about the rules. Open them.\n`
  );
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const argv = process.argv.slice(2);
  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const columns = await collect(prisma, argv);
  await prisma.$disconnect();
  if (columns === null) process.exit(1);

  if (columns.length === 0) {
    console.log("No runs matched — try --all.");
    return;
  }

  if (argv.includes("--json")) {
    console.log(
      JSON.stringify(
        columns.map(({ raw, pages, ...rest }) => ({
          ...rest,
          pages: pages.map((p, i) => ({ name: PAGE_NAMES[i] ?? `page ${i + 1}`, bytes: p.bytes, truncated: !p.closed })),
        })),
        null,
        2
      )
    );
    return;
  }

  const outIdx = argv.indexOf("--out");
  const outDir = path.resolve(
    outIdx >= 0 && argv[outIdx + 1] ? argv[outIdx + 1]! : path.join(__dirname, "..", "staged", CHALLENGE_SLUG)
  );
  const scope = argv.includes("--all")
    ? "every completed run"
    : columns[0]?.session
      ? `arena session ${columns[0].session}`
      : `run ${columns[0]?.run ?? "?"}`;

  stage(columns, outDir, scope);
  print(columns, outDir);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
