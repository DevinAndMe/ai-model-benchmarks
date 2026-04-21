"use client";

import type { RunStatus } from "@/lib/types";

const statusStyles: Record<RunStatus, string> = {
  pending: "bg-zinc-500/20 text-zinc-300 border-zinc-500/30",
  running: "bg-blue-500/20 text-blue-300 border-blue-500/30 animate-pulse",
  completed: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  failed: "bg-red-500/20 text-red-300 border-red-500/30",
};

export function StatusBadge({ status }: { status: RunStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${statusStyles[status]}`}
    >
      {status}
    </span>
  );
}
