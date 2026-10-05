// Which runs a checker reads: the latest arena round of a challenge by default,
// or --session <id>, --run <id>, or --all (every completed run). The same
// selection the older checkers each spell out (see check-two-kilobyte-wonder),
// in one place for the ones written since.

import { prisma } from "@/lib/db";

export type RoundTurn = { turnNumber: number; userMessage: string; response: string; finishReason: string | null };
export type RoundRun = {
  id: string;
  model: string;
  status: string;
  errorMessage: string | null;
  finishReason: string | null;
  totalOutputTokens: number;
  arenaSessionId: string | null;
  turns: RoundTurn[];
  openingPrompt: string;
};

export async function loadRound(
  slug: string,
  argv: string[]
): Promise<{ runs: RoundRun[]; label: string } | null> {
  const arg = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const challenge = await prisma.challenge.findUnique({ where: { slug } });
  if (!challenge) {
    console.error(`✗ no challenge "${slug}" — run pnpm create-challenges on its defs file first`);
    return null;
  }
  const wantRun = arg("--run");
  let wantSession = arg("--session");
  if (!wantRun && !wantSession && !argv.includes("--all")) {
    const latest = await prisma.run.findFirst({
      where: { challengeId: challenge.id, arenaSessionId: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { arenaSessionId: true },
    });
    if (!latest?.arenaSessionId) {
      console.log(`No rounds of ${slug} yet — pass --all to check every run.`);
      return { runs: [], label: "" };
    }
    wantSession = latest.arenaSessionId;
  }
  const rows = await prisma.run.findMany({
    where: {
      challengeId: challenge.id,
      ...(wantRun ? { id: wantRun } : {}),
      ...(wantSession ? { arenaSessionId: wantSession } : {}),
      ...(wantRun || wantSession ? {} : { status: "completed" }),
    },
    include: {
      turns: {
        orderBy: { turnNumber: "asc" },
        select: { turnNumber: true, userMessage: true, response: true, finishReason: true },
      },
      challengeVersion: { select: { openingPrompt: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  return {
    label: wantRun ? `run ${wantRun}` : wantSession ? `round ${wantSession}` : "all completed runs",
    runs: rows.map((r) => ({
      id: r.id,
      model: r.model,
      status: r.status,
      errorMessage: r.errorMessage,
      finishReason: r.finishReason,
      totalOutputTokens: r.totalOutputTokens,
      arenaSessionId: r.arenaSessionId,
      turns: r.turns,
      openingPrompt: r.challengeVersion?.openingPrompt ?? challenge.openingPrompt ?? "",
    })),
  };
}

/** Why a column has nothing to check, or null when it has an answer. */
export function noAnswerReason(run: RoundRun): string | null {
  if (run.status !== "completed") return `${run.status.toUpperCase()} — ${run.errorMessage ?? "no answer recorded"}`;
  const first = run.turns[0];
  if (first?.response.trim()) return null;
  return run.finishReason === "length"
    ? `NO ANSWER — hit the output ceiling (${run.totalOutputTokens.toLocaleString("en-US")} tokens). Raise the budget and re-run.`
    : `NO ANSWER — empty response, finish reason "${run.finishReason ?? "unknown"}".`;
}

/** Words by the rule the writing prompts state: whitespace-separated pieces containing a letter or digit. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function shorten(s: string, n = 100): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

/** Sentences of `text` matching `re`, trimmed for printing. */
export function sentencesMatching(text: string, re: RegExp): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s && re.test(s));
}
