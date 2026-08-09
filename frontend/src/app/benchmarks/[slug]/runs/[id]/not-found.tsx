// Shown when a run ID can't be resolved on this deployment.
//
// On the public site that is a routine, expected state rather than a broken
// link: the snapshot only carries runs marked public (see
// scripts/publish-snapshot.mjs), so a URL that was shared, bookmarked, or
// copied out of the admin instance can point at a run this database doesn't
// have. Next's built-in 404 reads as "the site is broken"; this says "held
// back, not lost", which is the true story.
//
// not-found.tsx receives no props, so the benchmark slug can't be read from
// params here — the back-links live in a Client child that reads it off the
// path instead, and this boundary stays a Server Component.

import { EyeOff } from "lucide-react";
import { isAdminMode } from "@/lib/adminMode";
import { RunNotFoundLinks } from "./RunNotFoundLinks";

export default function RunNotFound() {
  const admin = isAdminMode();

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-16">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-8 text-center">
        <EyeOff className="h-8 w-8 mx-auto text-zinc-600" />
        <h1 className="text-xl font-semibold mt-4">
          {admin ? "No such run" : "This result hasn't been published"}
        </h1>
        <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
          {admin
            ? "Nothing in this database has that run ID — it may have been deleted, or the link came from a different database."
            : "Results are published one at a time, and this one is still held back — or the link points at a run that isn't part of the current snapshot. Its score still counts towards the ratings."}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <RunNotFoundLinks />
        </div>
      </div>
    </div>
  );
}
