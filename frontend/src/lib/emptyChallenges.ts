import { cookies } from "next/headers";
import type { Prisma } from "@/generated/prisma/client";
import { isAdminMode } from "@/lib/adminMode";
import { SHOW_EMPTY_COOKIE } from "@/lib/showEmpty";

// Empty challenges: no completed run, so nothing to look at but a prompt.
//
// The public site never lists them, and db:publish-snapshot does not even copy
// them (same rule, see filterSnapshot). Locally they are hidden too unless the
// nav's "Show empty" checkbox is on, which is a cookie so the choice holds
// across pages. A direct link to an empty challenge still opens locally.

/** `where` fragment: the challenge has at least one completed run. */
export const HAS_RESULTS = {
  runs: { some: { status: "completed" } },
} satisfies Prisma.ChallengeWhereInput;

export async function showEmptyChallenges(): Promise<boolean> {
  if (!isAdminMode()) return false;
  return (await cookies()).get(SHOW_EMPTY_COOKIE)?.value === "1";
}

/** The `where` fragment a challenge list should use on this request. */
export async function challengeListWhere(): Promise<Prisma.ChallengeWhereInput> {
  return (await showEmptyChallenges()) ? {} : HAS_RESULTS;
}
