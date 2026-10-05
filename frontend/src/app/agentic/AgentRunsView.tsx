"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ClipboardCopy,
  FolderGit2,
  Gavel,
  Loader2,
  Play,
  RefreshCw,
  Terminal,
  Upload,
  Wrench,
  Flag,
} from "lucide-react";
import type { AgentJob, AgentManifest, AgentPlan, Entrant, EntrantState } from "@/lib/agentRuns";

type PlanRow = {
  id: string;
  error: string | null;
  plan: AgentPlan | null;
  entrants: Array<Entrant & { home: string | null }>;
  runDir: string | null;
  launchScripts: Record<string, string>;
  manifest: AgentManifest | null;
  task: string | null;
  job: (AgentJob & { running: boolean; log: string }) | null;
};

type Payload = { plans: PlanRow[]; benchmarkSlugs: Record<string, string> };

const usd = (n: number) => `$${n < 1 ? n.toFixed(4) : n.toFixed(2)}`;
const mins = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)} min`);

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
      className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
      title={text}
    >
      {done ? <Check className="h-3 w-3 text-emerald-400" /> : <ClipboardCopy className="h-3 w-3" />}
      {label}
    </button>
  );
}

const ACTIONS: Array<{
  action: string;
  label: string;
  icon: typeof Play;
  dryRun?: boolean;
  hint: string;
}> = [
  { action: "setup", label: "Set up folders", icon: FolderGit2, hint: "Copy the source into one folder per model. Never overwrites a folder that exists." },
  { action: "collect", label: "Collect", icon: RefreshCw, hint: "Read each folder's OpenCode sessions, diff against the baseline, run the checks." },
  { action: "judge", label: "Judge (dry run)", icon: Gavel, dryRun: true, hint: "Write each judge request to disk and print the worst-case cost. Sends nothing." },
  { action: "judge", label: "Judge", icon: Gavel, hint: "One judge call per collected folder. Spends OpenRouter credits." },
  { action: "ingest", label: "Ingest", icon: Upload, hint: "Write each folder as a Run (re-ingest updates the same Run)." },
  { action: "finish", label: "Collect + judge + ingest", icon: Flag, hint: "All three, in order." },
];

function Pill({ ok, children }: { ok: boolean | null; children: React.ReactNode }) {
  const cls =
    ok === null
      ? "border-zinc-700 text-zinc-500"
      : ok
        ? "border-emerald-700/60 bg-emerald-950/40 text-emerald-300"
        : "border-red-800/60 bg-red-950/40 text-red-300";
  return <span className={`rounded border px-1.5 py-0.5 text-[11px] ${cls}`}>{children}</span>;
}

const HARNESS_LABEL: Record<string, string> = {
  opencode: "OpenCode",
  "claude-code": "Claude Code",
  codex: "Codex",
  "gemini-cli": "Gemini CLI",
};

function EntrantRow({
  model,
  info,
  entrant,
  launchScript,
  runHref,
  onLaunch,
  busy,
}: {
  model: string;
  info: Entrant & { home: string | null };
  entrant: EntrantState | undefined;
  launchScript: string;
  runHref: string | null;
  onLaunch: () => void;
  busy: boolean;
}) {
  const c = entrant?.collected;
  const j = entrant?.judge;
  const checksPassed = c ? c.checks.filter((x) => x.exitCode === 0).length : 0;
  return (
    <tr className="border-t border-zinc-800 align-top">
      <td className="py-3 pr-4">
        <div className="font-mono text-sm text-zinc-100">{model}</div>
        <div className="mt-0.5 text-xs text-zinc-500">
          {HARNESS_LABEL[info.harness]} · {info.model}
          {info.effort ? ` · effort ${info.effort}` : ""} · {info.billing === "subscription" ? "subscription" : "per token"}
          {info.recordAs !== model ? ` · recorded as ${info.recordAs}` : ""}
        </div>
        <div className="mt-1 flex flex-wrap gap-1">
          <Pill ok={entrant?.setupAt ? true : null}>{entrant?.setupAt ? "folder ready" : "no folder"}</Pill>
          {entrant?.launchedAt && <Pill ok={true}>launched</Pill>}
          {c?.modelMismatch && <Pill ok={false}>other model answered</Pill>}
        </div>
        {entrant?.setupAt && (
          <div className="mt-2 flex flex-wrap gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={onLaunch}
              className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-0.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
              title="Open a PowerShell window running OpenCode in this folder, with the task as the first message"
            >
              <Terminal className="h-3 w-3" /> Open terminal
            </button>
            <CopyButton text={`pwsh -File "${launchScript}"`} label="command" />
          </div>
        )}
      </td>
      <td className="py-3 pr-4 text-sm text-zinc-300">
        {c ? (
          <>
            <div>
              {c.userTurns} operator msg · {c.toolCalls} tools
              {c.toolErrors ? <span className="text-amber-400"> ({c.toolErrors} failed)</span> : null}
            </div>
            <div className="text-zinc-400">
              {c.billing === "subscription"
                ? c.apiEquivalentUsd != null
                  ? `subscription (≈${usd(c.apiEquivalentUsd)} at API prices)`
                  : "subscription"
                : usd(c.costUsd)}{" "}
              · {mins(c.activeMs)} generating
            </div>
            <div className="text-xs text-zinc-500">{(c.tokens.output / 1000).toFixed(1)}k out · {((c.tokens.input + c.tokens.cacheRead) / 1000).toFixed(0)}k in</div>
          </>
        ) : (
          <span className="text-zinc-600">not collected</span>
        )}
      </td>
      <td className="py-3 pr-4 text-sm">
        {c ? (
          <>
            <div className="text-zinc-300">
              {c.diff.files} files <span className="text-emerald-400">+{c.diff.insertions}</span>{" "}
              <span className="text-red-400">−{c.diff.deletions}</span>
            </div>
            {c.checks.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {c.checks.map((x) => (
                  <Pill key={x.name} ok={x.exitCode === 0}>
                    {x.name}
                    {x.timedOut ? " (timeout)" : ""}
                  </Pill>
                ))}
              </div>
            )}
            {c.checks.length > 0 && (
              <div className="mt-1 text-xs text-zinc-500">
                {checksPassed}/{c.checks.length} passed
              </div>
            )}
            {c.outputs && c.outputs.length > 0 && (
              <div className="mt-1 text-xs text-zinc-400" title={c.outputs.map((o) => o.path).join("\n")}>
                {c.outputs.length} output file{c.outputs.length === 1 ? "" : "s"}
              </div>
            )}
          </>
        ) : (
          <span className="text-zinc-600">—</span>
        )}
      </td>
      <td className="max-w-md py-3 pr-4 text-sm">
        {j ? (
          <>
            <div className="font-medium text-zinc-100">
              {j.verdict} · {j.score ?? "—"}/100
            </div>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">{j.summary}</p>
            <div className="mt-1 text-[11px] text-zinc-500">
              {j.model} · {usd(j.costUsd)}
              {j.quotesDropped ? ` · ${j.quotesDropped} quote(s) dropped` : ""}
              {j.truncatedReply ? " · reply rebuilt after cut-off" : ""}
            </div>
          </>
        ) : (
          <span className="text-zinc-600">not judged</span>
        )}
        {entrant?.error && <div className="mt-1 text-xs text-red-400">{entrant.error}</div>}
        {c?.warnings.map((w) => (
          <div key={w} className="mt-1 text-xs text-amber-400">
            ⚠ {w}
          </div>
        ))}
      </td>
      <td className="py-3 text-sm">
        {runHref ? (
          <Link href={runHref} className="text-blue-400 hover:underline">
            Run →
          </Link>
        ) : (
          <span className="text-zinc-600">—</span>
        )}
      </td>
    </tr>
  );
}

export function AgentRunsView() {
  const [data, setData] = useState<Payload | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showTask, setShowTask] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/agent-runs", { cache: "no-store" });
    if (!res.ok) {
      setError(`Could not load plans (${res.status})`);
      return;
    }
    const payload = (await res.json()) as Payload;
    setData(payload);
    setSelected((cur) => cur ?? payload.plans[0]?.id ?? null);
  }, []);

  useEffect(() => {
    // Initial fetch; the loader sets state asynchronously, after the response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const current = data?.plans.find((p) => p.id === selected) ?? null;
  const running = current?.job?.running ?? false;

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [running, load]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [current?.job?.log]);

  const start = async (action: string, opts: { model?: string; dryRun?: boolean } = {}) => {
    if (!current) return;
    setError(null);
    const res = await fetch("/api/admin/agent-runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: current.id, action, ...opts }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? `Failed (${res.status})`);
    }
    await load();
  };

  if (!data) {
    return (
      <div className="flex items-center gap-2 text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading plans…
      </div>
    );
  }

  const benchmarkSlug = current?.plan ? data.benchmarkSlugs[current.plan.challenge] : undefined;
  const runIds = current?.manifest
    ? Object.values(current.manifest.entrants)
        .map((e) => e.runId)
        .filter((id): id is string => !!id)
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <Wrench className="h-6 w-6 text-teal-400" /> Agent runs
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-zinc-400">
          Multi-turn coding sessions in an agent tool: OpenCode through OpenRouter (per token), or Claude Code, Codex
          and Gemini CLI on your subscriptions. Each entrant gets an identical copy of a repository in its own folder
          outside this repo; you work with it by hand; this page collects the sessions, diffs each folder against the
          baseline, runs the plan&apos;s checks, collects the files the task asked for, has a judge model write a
          report, and stores each folder as a Run. Plans live in <code className="text-zinc-300">frontend/agent-plans/</code>.
        </p>
      </div>

      {data.plans.length === 0 ? (
        <p className="text-sm text-zinc-400">No plans yet. Add one to frontend/agent-plans/ (see its README).</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {data.plans.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelected(p.id)}
              className={`rounded-md border px-3 py-1.5 text-sm ${
                p.id === selected
                  ? "border-teal-600 bg-teal-950/40 text-white"
                  : "border-zinc-800 text-zinc-400 hover:bg-zinc-800/50"
              }`}
            >
              {p.plan?.name ?? p.id}
              {p.error && <span className="ml-1 text-red-400">(invalid)</span>}
              {p.job?.running && <Loader2 className="ml-1 inline h-3 w-3 animate-spin" />}
            </button>
          ))}
        </div>
      )}

      {error && <div className="rounded border border-red-800 bg-red-950/40 px-3 py-2 text-sm text-red-300">{error}</div>}

      {current?.error && (
        <pre className="whitespace-pre-wrap rounded border border-red-800 bg-red-950/30 p-3 text-xs text-red-300">
          {current.error}
        </pre>
      )}

      {current?.plan && (
        <div className="space-y-5">
          <div className="grid gap-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 text-sm sm:grid-cols-2">
            <div>
              <span className="text-zinc-500">Challenge </span>
              {benchmarkSlug ? (
                <Link
                  href={`/benchmarks/${benchmarkSlug}/challenges/${current.plan.challenge}`}
                  className="text-blue-400 hover:underline"
                >
                  {current.plan.challenge}
                </Link>
              ) : (
                <span className="text-red-400">{current.plan.challenge} (not in the database)</span>
              )}
              {current.manifest && <span className="text-zinc-500"> · pinned v{current.manifest.challenge.version}</span>}
            </div>
            <div>
              <span className="text-zinc-500">Judge </span>
              <span className="font-mono text-zinc-300">{current.plan.judge ?? "challenge / benchmark default"}</span>
            </div>
            <div className="truncate">
              <span className="text-zinc-500">Source </span>
              <span className="font-mono text-zinc-300">{current.plan.source}</span>
            </div>
            <div className="truncate">
              <span className="text-zinc-500">Folders </span>
              <span className="font-mono text-zinc-300">{current.runDir}</span>
              {current.runDir && <CopyButton text={current.runDir} label="path" />}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {ACTIONS.map((a) => (
              <button
                key={a.label}
                type="button"
                disabled={running}
                onClick={() => void start(a.action, { dryRun: a.dryRun })}
                title={a.hint}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
              >
                <a.icon className="h-4 w-4" /> {a.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-800"
            >
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
            {benchmarkSlug && runIds.length > 1 && (
              <Link
                href={`/benchmarks/${benchmarkSlug}/compare?runs=${runIds.join(",")}`}
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-blue-400 hover:bg-zinc-800"
              >
                Compare runs →
              </Link>
            )}
          </div>

          <div className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-900/30 px-4">
            <table className="w-full min-w-[900px]">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-zinc-500">
                  <th className="py-2 pr-4">Model</th>
                  <th className="py-2 pr-4">Session</th>
                  <th className="py-2 pr-4">End state</th>
                  <th className="py-2 pr-4">Judge</th>
                  <th className="py-2">Run</th>
                </tr>
              </thead>
              <tbody>
                {current.entrants.map((ent) => {
                  const model = ent.id;
                  const e = current.manifest?.entrants[model];
                  return (
                    <EntrantRow
                      key={model}
                      model={model}
                      info={ent}
                      entrant={e}
                      launchScript={current.launchScripts[model] ?? ""}
                      runHref={e?.runId && benchmarkSlug ? `/benchmarks/${benchmarkSlug}/runs/${e.runId}` : null}
                      onLaunch={() => void start("launch", { model })}
                      busy={running}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>

          {(current.plan.followUps?.length ?? 0) > 0 && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
              <h2 className="text-sm font-semibold text-zinc-200">Standard follow-ups</h2>
              <p className="mt-1 text-xs text-zinc-500">
                Send these word for word so every model gets the same steering. The judge is told anything else was
                bespoke help.
              </p>
              <ol className="mt-2 space-y-1.5">
                {current.plan.followUps!.map((f, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-zinc-300">
                    <CopyButton text={f} label={`${i + 1}`} />
                    <span>{f}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {current.manifest && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
              <button
                type="button"
                onClick={() => setShowTask((s) => !s)}
                className="text-sm font-semibold text-zinc-200 hover:text-white"
              >
                {showTask ? "▾" : "▸"} Round {current.manifest.arenaSessionId.slice(0, 8)} · baseline{" "}
                {current.manifest.baselineCommit.slice(0, 10)} · set up {current.manifest.createdAt.slice(0, 10)}
              </button>
              {showTask && (
                <>
                  <p className="mt-2 text-xs text-zinc-500">
                    The task: the challenge&apos;s opening prompt at v{current.manifest.challenge.version}. The launch
                    script sends it as the first message and puts it on the clipboard.
                  </p>
                  <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded bg-zinc-950 p-3 text-xs text-zinc-300">
                    {current.task ?? "(TASK.md missing — run setup)"}
                  </pre>
                </>
              )}
            </div>
          )}

          {current.job && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950">
              <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2 text-xs text-zinc-400">
                <span>
                  {current.job.running ? <Loader2 className="mr-1 inline h-3 w-3 animate-spin" /> : null}
                  {current.job.action} {current.job.args.slice(2).join(" ")} · started{" "}
                  {new Date(current.job.startedAt).toLocaleTimeString("en-US")}
                  {current.job.endedAt &&
                    ` · ended ${new Date(current.job.endedAt).toLocaleTimeString("en-US")} (exit ${current.job.exitCode})`}
                  {!current.job.running && !current.job.endedAt && " · no longer running"}
                </span>
              </div>
              <pre ref={logRef} className="max-h-80 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs text-zinc-300">
                {current.job.log || "(no output yet)"}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
