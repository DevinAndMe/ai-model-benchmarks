"use client";

import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { SHOW_EMPTY_COOKIE } from "@/lib/showEmpty";

// Admin nav checkbox: list challenges that have no completed run yet. Writes a
// cookie and refreshes, and the server pages read it (lib/emptyChallenges.ts).

const listeners = new Set<() => void>();
function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}
function readCookie() {
  return document.cookie.split("; ").includes(`${SHOW_EMPTY_COOKIE}=1`);
}

export function ShowEmptyToggle() {
  const router = useRouter();
  const checked = useSyncExternalStore(subscribe, readCookie, () => false);

  function toggle(next: boolean) {
    document.cookie = `${SHOW_EMPTY_COOKIE}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
    for (const l of listeners) l();
    router.refresh();
  }

  return (
    <label
      className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-zinc-500 hover:text-zinc-300 cursor-pointer select-none"
      title="List challenges that have no completed run yet. The public site never shows them."
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => toggle(e.target.checked)}
        className="accent-blue-500"
      />
      Show empty
    </label>
  );
}
