"use client";

import { useEffect, useState } from "react";
import { History, X, ChevronDown, ChevronRight } from "lucide-react";

export type ChallengeVersionInfo = {
  id: string;
  majorVersion: number;
  minorVersion: number;
  openingPrompt: string;
  changeNote: string;
  createdAt: string | Date;
};

export function VersionHistoryButton({
  versions,
  currentMajor,
  currentMinor,
}: {
  versions: ChallengeVersionInfo[];
  currentMajor: number;
  currentMinor: number;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Version history"
        aria-label="Show version history"
        className="inline-flex items-center justify-center rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
      >
        <History className="h-4 w-4" />
      </button>
      {open && (
        <VersionHistoryModal
          versions={versions}
          currentMajor={currentMajor}
          currentMinor={currentMinor}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function VersionHistoryModal({
  versions,
  currentMajor,
  currentMinor,
  onClose,
}: {
  versions: ChallengeVersionInfo[];
  currentMajor: number;
  currentMinor: number;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const sorted = [...versions].sort((a, b) => {
    if (a.majorVersion !== b.majorVersion) return b.majorVersion - a.majorVersion;
    return b.minorVersion - a.minorVersion;
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 sm:p-8 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-lg border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-semibold">Version history</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-4">
          {sorted.length === 0 ? (
            <p className="text-sm text-zinc-500">No version history yet.</p>
          ) : (
            <ul className="space-y-2">
              {sorted.map((v) => (
                <VersionRow
                  key={v.id}
                  version={v}
                  isCurrent={v.majorVersion === currentMajor && v.minorVersion === currentMinor}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function VersionRow({
  version,
  isCurrent,
}: {
  version: ChallengeVersionInfo;
  isCurrent: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const label = `${version.majorVersion}.${version.minorVersion}`;
  const created = new Date(version.createdAt).toLocaleString();

  return (
    <li
      className={`rounded-md border ${
        isCurrent ? "border-blue-500/50 bg-blue-500/5" : "border-zinc-800 bg-zinc-900/40"
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((x) => !x)}
        className="flex w-full items-center gap-3 px-3 py-2 text-left"
      >
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
        )}
        <span className="font-mono text-sm font-semibold text-zinc-200 w-12 shrink-0">v{label}</span>
        {isCurrent && (
          <span className="rounded bg-blue-500/15 border border-blue-500/40 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-blue-300 shrink-0">
            current
          </span>
        )}
        <span className="text-sm text-zinc-300 truncate flex-1">{version.changeNote}</span>
        <span className="text-xs text-zinc-500 shrink-0">{created}</span>
      </button>
      {expanded && (
        <div className="border-t border-zinc-800 px-3 py-3">
          <div className="text-xs uppercase tracking-wide text-zinc-500 mb-1.5">Opening prompt</div>
          <pre className="whitespace-pre-wrap break-words font-mono text-xs text-zinc-300 max-h-80 overflow-y-auto">
            {version.openingPrompt || <span className="text-zinc-600">(empty)</span>}
          </pre>
        </div>
      )}
    </li>
  );
}
