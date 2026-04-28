"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { ModelPickerModal } from "@/components/ModelPickerModal";

export type RunnableVersion = {
  id: string;
  majorVersion: number;
  minorVersion: number;
  changeNote: string;
};

export function RunChallengeButton({
  challengeId,
  challengeType,
  benchmarkSlug,
  versions,
  currentMajor,
  currentMinor,
}: {
  challengeId: string;
  challengeType: string;
  benchmarkSlug: string;
  versions: RunnableVersion[];
  currentMajor: number;
  currentMinor: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [model, setModel] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  // Default to the current version. The dropdown lets the user pin to an
  // older snapshot to re-run a previous prompt against a model.
  const currentVersion =
    versions.find((v) => v.majorVersion === currentMajor && v.minorVersion === currentMinor) ??
    versions[0];
  const [versionId, setVersionId] = useState<string>(currentVersion?.id ?? "");

  async function handleRun() {
    setRunning(true);
    setError(null);

    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId, model, challengeVersionId: versionId }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? "Run failed");
      }

      const run = await res.json();
      router.push(`/benchmarks/${benchmarkSlug}/runs/${run.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setRunning(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="inline-flex w-80 items-center justify-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
      >
        <Play className="h-4 w-4" />
        Run Challenge
      </button>
    );
  }

  // Sorted newest → oldest in the dropdown so the current version is on top.
  const sortedVersions = [...versions].sort((a, b) => {
    if (a.majorVersion !== b.majorVersion) return b.majorVersion - a.majorVersion;
    return b.minorVersion - a.minorVersion;
  });

  return (
    <>
      <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4 w-80">
        <h3 className="text-sm font-semibold mb-3">Run Challenge</h3>

        {error && (
          <div className="rounded-md bg-red-500/10 border border-red-500/30 p-2 text-xs text-red-400 mb-3">
            {error}
          </div>
        )}

        <label className="block text-xs text-zinc-400 mb-1">Model</label>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-left text-sm text-zinc-100 hover:bg-zinc-750 focus:border-blue-500 focus:outline-none mb-3"
        >
          {model ? (
            <span className="font-mono text-xs">{model}</span>
          ) : (
            <span className="text-zinc-500">Choose a model…</span>
          )}
        </button>

        {sortedVersions.length > 1 && (
          <>
            <label className="block text-xs text-zinc-400 mb-1">Version</label>
            <select
              value={versionId}
              onChange={(e) => setVersionId(e.target.value)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none mb-3"
            >
              {sortedVersions.map((v) => {
                const isCurrent =
                  v.majorVersion === currentMajor && v.minorVersion === currentMinor;
                return (
                  <option key={v.id} value={v.id}>
                    v{v.majorVersion}.{v.minorVersion}
                    {isCurrent ? " (current)" : ""} — {v.changeNote}
                  </option>
                );
              })}
            </select>
          </>
        )}

        <div className="flex gap-2">
          <button
            onClick={handleRun}
            disabled={running || !model || !versionId}
            className="flex-1 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
          >
            {running ? "Running..." : "Execute"}
          </button>
          <button
            onClick={() => setOpen(false)}
            className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-800 transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>

      <ModelPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={setModel}
        challengeType={challengeType}
      />
    </>
  );
}
