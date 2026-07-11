"use client";

import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { ARENA_FLAG_INFO, type ArenaFlags } from "./useArenaFlags";

// Gear popover for the arena feature flags. Flags persist in localStorage
// ("arena-flags", global across challenges). "audience" tags mark features
// aimed at live streams with viewers; the defaults suit offline recording.
export function ArenaFlagsPanel({
  flags,
  onChange,
}: {
  flags: ArenaFlags;
  onChange: (patch: Partial<ArenaFlags>) => void;
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on click-away / Esc (it's a popover, not a modal).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const activeCount = ARENA_FLAG_INFO.filter(({ key }) => flags[key]).length;

  return (
    <div className="relative" ref={panelRef}>
      <button
        onClick={() => setOpen((x) => !x)}
        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors ${
          open
            ? "border-blue-500/50 bg-blue-500/10 text-blue-200"
            : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
        }`}
        title="Arena feature flags"
      >
        <SlidersHorizontal className="h-4 w-4" /> Features
        <span className="rounded-full bg-zinc-800 px-1.5 text-[10px] text-zinc-400">
          {activeCount}
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-96 rounded-lg border border-zinc-700 bg-zinc-950 p-4 shadow-2xl">
          <h3 className="text-sm font-semibold mb-1">Feature flags</h3>
          <p className="text-[11px] text-zinc-500 mb-3">
            Persisted on this browser. Defaults suit offline recording; flags tagged{" "}
            <span className="rounded bg-purple-500/15 px-1 py-0.5 text-purple-300">audience</span>{" "}
            shine on live streams with viewers. Docs: ARENA_FEATURE_DOCUMENTATION.md.
          </p>
          <div className="space-y-3">
            {ARENA_FLAG_INFO.map(({ key, label, tag, description }) => (
              <label key={key} className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={flags[key]}
                  onChange={(e) => onChange({ [key]: e.target.checked })}
                  className="mt-0.5 accent-blue-500"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm text-zinc-200">
                    {label}
                    {tag === "audience" && (
                      <span className="rounded bg-purple-500/15 px-1 py-0.5 text-[10px] text-purple-300">
                        audience
                      </span>
                    )}
                    {tag === "experimental" && (
                      <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[10px] text-amber-300">
                        experimental
                      </span>
                    )}
                  </span>
                  <span className="block text-[11px] leading-snug text-zinc-500">
                    {description}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
