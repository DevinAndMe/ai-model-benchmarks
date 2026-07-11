"use client";

import { useEffect, useRef, useState } from "react";

// Arena feature flags. Persisted globally (not per challenge) in localStorage
// under "arena-flags" so a streamer's preferred setup follows them everywhere.
//
// Defaults are tuned for OFFLINE RECORDING (the safe baseline):
//   telemetry  ON  — timers / tok/s / fastest badge / cost ticker are useful in
//                    both offline and live formats.
//   blindMode  OFF — audience-participation feature; turn on for streams where
//                    viewers guess which model wrote which answer.
//   streaming  OFF — experimental SSE token streaming (answers race in live).
//   gauntlet   OFF — multi-frame queue + mini-leaderboard; adds panels, so
//                    opt-in when you actually plan a gauntlet segment.
//
// See ARENA_FEATURE_DOCUMENTATION.md § feature flags before changing behavior.

export type ArenaFlags = {
  blindMode: boolean;
  telemetry: boolean;
  streaming: boolean;
  gauntlet: boolean;
};

export const DEFAULT_ARENA_FLAGS: ArenaFlags = {
  blindMode: false,
  telemetry: true,
  streaming: false,
  gauntlet: false,
};

export const ARENA_FLAG_INFO: Array<{
  key: keyof ArenaFlags;
  label: string;
  tag: "audience" | "experimental" | null;
  description: string;
}> = [
  {
    key: "telemetry",
    label: "Race telemetry",
    tag: null,
    description: "Live per-column timers, tokens/sec, a ⚡ fastest-answer badge, and a session cost ticker.",
  },
  {
    key: "blindMode",
    label: "Blind mode",
    tag: "audience",
    description:
      "Hide model identities in the results (Model A/B/C…) until you press Reveal — let the audience guess first.",
  },
  {
    key: "streaming",
    label: "Token streaming",
    tag: "experimental",
    description: "Stream answers into the columns word by word instead of waiting for completion.",
  },
  {
    key: "gauntlet",
    label: "Frame gauntlet",
    tag: null,
    description:
      "Queue several frames and run the whole lineup on each, with a running mini-leaderboard across frames.",
  },
];

const STORAGE_KEY = "arena-flags";

export function useArenaFlags(): [ArenaFlags, (patch: Partial<ArenaFlags>) => void] {
  const [flags, setFlags] = useState<ArenaFlags>(DEFAULT_ARENA_FLAGS);
  const loadedRef = useRef(false);

  // Load in an effect, not the initializer — localStorage doesn't exist during
  // server render, and an initializer read would cause a hydration mismatch.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<ArenaFlags>;
        setFlags((prev) => ({ ...prev, ...sanitize(saved) }));
      }
    } catch {
      /* corrupt or blocked storage — keep defaults */
    }
    loadedRef.current = true;
  }, []);

  function update(patch: Partial<ArenaFlags>) {
    setFlags((prev) => {
      const next = { ...prev, ...patch };
      if (loadedRef.current) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          /* storage full/blocked — non-fatal */
        }
      }
      return next;
    });
  }

  return [flags, update];
}

function sanitize(saved: Partial<ArenaFlags>): Partial<ArenaFlags> {
  const out: Partial<ArenaFlags> = {};
  for (const key of Object.keys(DEFAULT_ARENA_FLAGS) as Array<keyof ArenaFlags>) {
    if (typeof saved[key] === "boolean") out[key] = saved[key];
  }
  return out;
}
