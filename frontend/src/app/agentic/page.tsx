import { notFound } from "next/navigation";
import { isAdminMode } from "@/lib/adminMode";
import { AgentRunsView } from "./AgentRunsView";

export const dynamic = "force-dynamic";

// Agent runs: long multi-turn coding sessions in OpenCode, one identical repo
// copy per model. Set up, collected, judged and ingested from here; the
// sessions themselves are run by hand. Admin-only and stripped from the
// deploy. See docs/design/20261005_AGENTIC_CODING_RUNS.md.
export default function AgenticPage() {
  if (!isAdminMode()) notFound();
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <AgentRunsView />
    </div>
  );
}
