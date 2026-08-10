"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Columns3, EyeOff } from "lucide-react";

// Admin toggle for Challenge.hideFromRatings — whether this challenge gets a
// column in the benchmark page's ratings matrix.
//
// Presentation only: it does not touch visibility, scores or runs, and it does
// not bump the challenge version (see the field comment in schema.prisma). The
// optimistic flip is safe for the same reason — the worst case of a failed save
// is a column that comes back on the next refresh.
export function HideFromRatingsToggle({
  slug,
  hidden: initialHidden,
}: {
  slug: string;
  hidden: boolean;
}) {
  const router = useRouter();
  const [hidden, setHidden] = useState(initialHidden);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    const next = !hidden;
    setHidden(next);
    try {
      const res = await fetch(`/api/challenges/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hideFromRatings: next }),
      });
      if (!res.ok) throw new Error("save failed");
      router.refresh();
    } catch {
      setHidden(!next);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      title={
        hidden
          ? "Hidden from the ratings grid on the benchmark page. Click to show it again."
          : "Shown in the ratings grid on the benchmark page. Click to suppress its column."
      }
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
        hidden
          ? "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
          : "border-zinc-700 bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200"
      }`}
    >
      {hidden ? (
        <EyeOff className="h-3.5 w-3.5" />
      ) : (
        <Columns3 className="h-3.5 w-3.5" />
      )}
      {hidden ? "Hidden from grid" : "In ratings grid"}
    </button>
  );
}
