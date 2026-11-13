"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Globe, Lock, LockKeyhole, ExternalLink, Loader2, Send, Film } from "lucide-react";
import { ModelBadge } from "@/components/ModelBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { ScoreBadge } from "@/components/ScoreBadge";
import type { RunStatus } from "@/lib/types";

type RunRow = {
  id: string;
  model: string;
  status: string;
  visibility: string;
  createdAt: string;
  finalScore: number | null;
  scoreLabel: string | null;
  isArena: boolean;
  responseSnippet: string;
};

type ChallengeGroup = {
  id: string;
  title: string;
  slug: string;
  visibility: string;
  /** Challenge.keepPrivate: never published, and nothing here can change that but the lock button. */
  keepPrivate: boolean;
  /** Has at least one completed run. Without one the snapshot leaves it out. */
  hasResults: boolean;
  promptSnippet: string;
  runs: RunRow[];
};

type BenchmarkGroup = {
  id: string;
  title: string;
  slug: string;
  challenges: ChallengeGroup[];
};

type Visibility = "public" | "private";

export function PublishView({ benchmarks }: { benchmarks: BenchmarkGroup[] }) {
  // Visibility is edited optimistically in local maps keyed by id; the server
  // props are only the initial state.
  const [runVis, setRunVis] = useState<Map<string, Visibility>>(
    () =>
      new Map(
        benchmarks.flatMap((b) =>
          b.challenges.flatMap((c) => c.runs.map((r) => [r.id, r.visibility as Visibility] as const))
        )
      )
  );
  const [challengeVis, setChallengeVis] = useState<Map<string, Visibility>>(
    () =>
      new Map(
        benchmarks.flatMap((b) => b.challenges.map((c) => [c.id, c.visibility as Visibility] as const))
      )
  );
  const [locked, setLocked] = useState<Set<string>>(
    () => new Set(benchmarks.flatMap((b) => b.challenges.filter((c) => c.keepPrivate).map((c) => c.id)))
  );
  // run id -> challenge id, so a bulk publish can leave out locked challenges' runs
  const runChallenge = useMemo(
    () => new Map(benchmarks.flatMap((b) => b.challenges.flatMap((c) => c.runs.map((r) => [r.id, c.id] as const)))),
    [benchmarks]
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totals = useMemo(() => {
    let pub = 0;
    let priv = 0;
    for (const v of runVis.values()) {
      if (v === "public") pub++;
      else priv++;
    }
    return { pub, priv };
  }, [runVis]);

  async function setVisibility(opts: { runIds?: string[]; challengeIds?: string[] }, visibility: Visibility) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...opts, visibility }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? `HTTP ${res.status}`);
      }
      if (opts.runIds) {
        setRunVis((prev) => {
          const next = new Map(prev);
          for (const id of opts.runIds!) next.set(id, visibility);
          return next;
        });
      }
      if (opts.challengeIds) {
        setChallengeVis((prev) => {
          const next = new Map(prev);
          for (const id of opts.challengeIds!) next.set(id, visibility);
          return next;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  async function setKeepPrivate(challengeId: string, keepPrivate: boolean, title: string) {
    if (
      !keepPrivate &&
      !window.confirm(
        `Turn off "Keep private permanently" for "${title}"?\n\nIts prompt and runs can then be made public. The challenge itself stays private until you publish it.`
      )
    ) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeIds: [challengeId], keepPrivate }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? `HTTP ${res.status}`);
      }
      setLocked((prev) => {
        const next = new Set(prev);
        if (keepPrivate) next.add(challengeId);
        else next.delete(challengeId);
        return next;
      });
      // Locking also sets the challenge private (see /api/publish).
      if (keepPrivate) setChallengeVis((prev) => new Map(prev).set(challengeId, "private"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  // Bulk publish leaves out runs under a locked challenge; the server would
  // refuse the whole request otherwise.
  function publishSelected() {
    const ids = Array.from(selected);
    const allowed = ids.filter((id) => !locked.has(runChallenge.get(id) ?? ""));
    if (allowed.length === 0) {
      setError("Every selected run belongs to a challenge that is kept private permanently.");
      return;
    }
    void setVisibility({ runIds: allowed }, "public").then(() => {
      const skipped = ids.length - allowed.length;
      if (skipped > 0) {
        setError(
          `${skipped} selected run${skipped === 1 ? " was" : "s were"} left private: kept private permanently.`
        );
      }
    });
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <Send className="h-7 w-7 text-blue-400" /> Publish
        </h1>
        <p className="text-zinc-400 mt-1 text-sm max-w-3xl">
          Choose what the public site shows. <span className="text-emerald-300">Public</span> rows
          are copied to Turso on the next <code className="font-mono text-xs">pnpm db:publish-snapshot</code>;{" "}
          <span className="text-zinc-300">private</span> rows never leave your machine. New runs
          start private. Making a whole challenge private also withholds its prompt/version
          history — use it for material you&apos;re saving for a future video.
        </p>
        <p className="text-xs text-zinc-500 mt-2">
          {totals.pub} public · {totals.priv} private run{totals.priv === 1 ? "" : "s"}
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Bulk actions for the checked runs */}
      <div className="sticky top-0 z-10 mb-6 flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/95 p-3 backdrop-blur">
        <span className="text-sm text-zinc-400">
          {selected.size} run{selected.size === 1 ? "" : "s"} selected
        </span>
        <button
          onClick={publishSelected}
          disabled={saving || selected.size === 0}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
        >
          <Globe className="h-3.5 w-3.5" /> Publish
        </button>
        <button
          onClick={() => setVisibility({ runIds: Array.from(selected) }, "private")}
          disabled={saving || selected.size === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
        >
          <Lock className="h-3.5 w-3.5" /> Make private
        </button>
        {selected.size > 0 && (
          <button
            onClick={() => setSelected(new Set())}
            className="text-xs text-zinc-500 hover:text-zinc-300"
          >
            Clear selection
          </button>
        )}
        {saving && <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />}
        <span className="ml-auto text-[11px] text-zinc-600">
          Changes go live on the next snapshot publish
        </span>
      </div>

      <div className="space-y-8">
        {benchmarks.map((b) => (
          <section key={b.id}>
            <h2 className="text-lg font-semibold text-zinc-300 mb-3">{b.title}</h2>
            <div className="space-y-4">
              {b.challenges.map((c) => {
                const cVis = challengeVis.get(c.id) ?? "public";
                const isLocked = locked.has(c.id);
                const runIds = c.runs.map((r) => r.id);
                const allChecked = runIds.length > 0 && runIds.every((id) => selected.has(id));
                const pubCount = runIds.filter((id) => runVis.get(id) === "public").length;
                return (
                  <div
                    key={c.id}
                    className={`rounded-lg border ${
                      isLocked
                        ? "border-rose-500/30"
                        : cVis === "private"
                          ? "border-amber-500/30"
                          : "border-zinc-800"
                    } bg-zinc-900/50`}
                  >
                    {/* Challenge header */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-zinc-800 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={() =>
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (allChecked) for (const id of runIds) next.delete(id);
                            else for (const id of runIds) next.add(id);
                            return next;
                          })
                        }
                        title="Select all runs in this challenge"
                        className="accent-blue-500"
                      />
                      <Link
                        href={`/benchmarks/${b.slug}/challenges/${c.slug}`}
                        className="font-medium text-zinc-100 hover:text-blue-300"
                      >
                        {c.title}
                      </Link>
                      <span className="text-[11px] text-zinc-500">
                        {pubCount}/{runIds.length} public
                      </span>
                      {!c.hasResults && (
                        <span
                          className="text-[11px] text-zinc-600"
                          title="No completed runs. The public site leaves this challenge out until one exists."
                        >
                          no results, not published
                        </span>
                      )}
                      <button
                        onClick={() => setKeepPrivate(c.id, !isLocked, c.title)}
                        disabled={saving}
                        title={
                          isLocked
                            ? "Kept private permanently. Click to allow publishing again"
                            : "Lock: never publish this challenge or any of its runs"
                        }
                        className={`ml-auto inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${
                          isLocked
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                            : "border-zinc-700 bg-zinc-800/60 text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        <LockKeyhole className="h-3 w-3" />
                        {isLocked ? "kept private permanently" : "keep private permanently"}
                      </button>
                      <button
                        onClick={() =>
                          setVisibility({ challengeIds: [c.id] }, cVis === "public" ? "private" : "public")
                        }
                        disabled={saving || isLocked}
                        title={
                          cVis === "public"
                            ? "Challenge is on the public site — click to withhold it entirely (incl. prompt & version history)"
                            : "Challenge is withheld from the public site — click to publish it"
                        }
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] disabled:opacity-40 ${
                          cVis === "public"
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                            : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                        }`}
                      >
                        {cVis === "public" ? (
                          <>
                            <Globe className="h-3 w-3" /> challenge public
                          </>
                        ) : (
                          <>
                            <Lock className="h-3 w-3" /> challenge private
                          </>
                        )}
                      </button>
                      {c.promptSnippet && (
                        <p className="w-full text-xs text-zinc-500 italic">“{c.promptSnippet}”</p>
                      )}
                      {isLocked && (
                        <p className="w-full text-[11px] text-rose-300/90">
                          Kept private permanently: no publish, bulk switch or --all puts this
                          challenge or its runs on the public site.
                        </p>
                      )}
                      {cVis === "private" && !isLocked && (
                        <p className="w-full text-[11px] text-amber-400/90">
                          Withheld entirely: prompt, versions and all runs below stay off the public
                          site regardless of their individual setting.
                        </p>
                      )}
                    </div>

                    {/* Runs */}
                    {c.runs.length === 0 ? (
                      <p className="px-4 py-3 text-xs text-zinc-600">No runs yet.</p>
                    ) : (
                      <ul className="divide-y divide-zinc-800/60">
                        {c.runs.map((r) => {
                          const vis = runVis.get(r.id) ?? "private";
                          return (
                            <li key={r.id} className="flex items-start gap-3 px-4 py-2.5">
                              <input
                                type="checkbox"
                                checked={selected.has(r.id)}
                                onChange={() => toggleSelected(r.id)}
                                className="mt-1 accent-blue-500"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <ModelBadge model={r.model} />
                                  <StatusBadge status={r.status as RunStatus} />
                                  <ScoreBadge score={r.finalScore} label={r.scoreLabel} size="sm" />
                                  {r.isArena && (
                                    <span
                                      className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-300"
                                      title="Created in the Arena"
                                    >
                                      <Film className="h-3 w-3" /> arena
                                    </span>
                                  )}
                                  <span className="text-[11px] text-zinc-500">
                                    {new Date(r.createdAt).toLocaleString(undefined, {
                                      dateStyle: "medium",
                                      timeStyle: "short",
                                    })}
                                  </span>
                                  <Link
                                    href={`/benchmarks/${b.slug}/runs/${r.id}`}
                                    className="inline-flex items-center gap-0.5 text-[11px] text-blue-400 hover:text-blue-300"
                                  >
                                    full view <ExternalLink className="h-3 w-3" />
                                  </Link>
                                </div>
                                {r.responseSnippet && (
                                  <p className="mt-0.5 truncate text-xs text-zinc-500">
                                    {r.responseSnippet}
                                  </p>
                                )}
                              </div>
                              <button
                                onClick={() =>
                                  setVisibility(
                                    { runIds: [r.id] },
                                    vis === "public" ? "private" : "public"
                                  )
                                }
                                disabled={saving || (isLocked && vis === "private")}
                                title={
                                  vis === "public"
                                    ? "On the public site — click to make private"
                                    : "Private — click to publish"
                                }
                                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${
                                  vis === "public"
                                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                                    : "border-zinc-700 bg-zinc-800/60 text-zinc-400 hover:bg-zinc-700"
                                }`}
                              >
                                {vis === "public" ? (
                                  <>
                                    <Globe className="h-3 w-3" /> public
                                  </>
                                ) : (
                                  <>
                                    <Lock className="h-3 w-3" /> private
                                  </>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
