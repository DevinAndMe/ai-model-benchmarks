"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// ─── The bar that proves the click landed ──────────────────────────────────
//
// A `loading.tsx` only appears once the router has COMMITTED to the new route.
// Before that there is a gap — the router is still fetching the RSC payload for
// the destination — and during that gap the old page just sits there. That gap
// is the whole complaint: you click a challenge, nothing moves, and there is no
// way to tell the click from a hang. In dev the gap is the entire navigation,
// because automatic prefetching only runs in production.
//
// Next's own answer to this is `useLinkStatus`, but it only works inside a
// descendant of a <Link>, which would mean touching every link in the app. A
// capture-phase click listener covers all of them at once, including links in
// components nobody has thought about yet.
//
// It also prints each navigation to the console with its duration, so the next
// time something feels slow the number is already there. See lib/perf.ts for
// the server half.

const DEV = process.env.NODE_ENV !== "production";

/** Don't flash the bar for a navigation that was basically instant. */
const SHOW_AFTER_MS = 120;

/** A navigation that never lands (an error, a blocked route) must not leave the
    bar running forever. Well beyond any measured page here. */
const GIVE_UP_MS = 20000;

/**
 * One spelling of a URL. Both sides of the pending comparison go through this,
 * because `useSearchParams().toString()` re-encodes and can reorder what the
 * href literally said — and a comparison that never matches would leave the bar
 * spinning until GIVE_UP_MS.
 */
function normalize(pathname: string, search: string) {
  const qs = new URLSearchParams(search).toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export function NavProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // The URL we are navigating TO, or null. `pending` is derived from it rather
  // than cleared in an effect: once the router commits, `here` becomes that URL
  // and the bar switches itself off with no setState-in-effect (the rule this
  // repo already trips in Nav.tsx — not worth adding a third).
  const [target, setTarget] = useState<string | null>(null);

  const here = normalize(pathname, searchParams.toString());
  const pending = target !== null && target !== here;

  // The navigation currently in flight. A ref, not state: the click handler
  // must not re-run on every render, and nothing renders from this directly.
  const started = useRef<{ at: number; to: string; from: string } | null>(null);
  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const giveUpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Start: any same-tab navigation, whether a link or the back button ──
  useEffect(() => {
    const clearTimers = () => {
      if (showTimer.current) clearTimeout(showTimer.current);
      if (giveUpTimer.current) clearTimeout(giveUpTimer.current);
      showTimer.current = null;
      giveUpTimer.current = null;
    };

    const begin = (to: string) => {
      const from = normalize(window.location.pathname, window.location.search);
      if (to === from) return; // same page: the router will not navigate
      clearTimers();
      started.current = { at: performance.now(), to, from };
      // Both timers fire outside React's render/effect cycle, so setting state
      // from them is ordinary event-driven state, not a cascading render.
      showTimer.current = setTimeout(() => setTarget(to), SHOW_AFTER_MS);
      giveUpTimer.current = setTimeout(() => {
        if (DEV && started.current) {
          console.warn(
            `[nav] ${started.current.to} never completed after ${GIVE_UP_MS}ms — giving up on the indicator`
          );
        }
        started.current = null;
        setTarget(null);
      }, GIVE_UP_MS);
    };

    const onClick = (e: MouseEvent) => {
      // Anything the browser handles itself is none of our business.
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const anchor = (e.target as Element | null)?.closest?.("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // A pure hash change on the current page is not a navigation.
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search &&
        url.hash
      ) {
        return;
      }

      begin(normalize(url.pathname, url.search));
    };

    // Back/forward. popstate fires when the history entry has already changed,
    // so the destination is read off location rather than the event.
    const onPopState = () =>
      begin(normalize(window.location.pathname, window.location.search));

    // Capture phase: React's own handlers (and anything calling
    // stopPropagation) run after this, so the click is never missed.
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
      clearTimers();
    };
  }, []);

  // ── Finish: the URL the router actually rendered has changed ──
  useEffect(() => {
    if (showTimer.current) clearTimeout(showTimer.current);
    if (giveUpTimer.current) clearTimeout(giveUpTimer.current);
    showTimer.current = null;
    giveUpTimer.current = null;

    const nav = started.current;
    if (nav) {
      if (DEV) {
        const ms = performance.now() - nav.at;
        const slow = ms >= 600 ? "  <-- slow" : "";
        console.log(
          `[nav] ${nav.from} -> ${nav.to}  ${
            ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`
          }${slow}`
        );
      }
      started.current = null;
    }
    // No setState here on purpose — `pending` is derived from `target` vs the
    // committed URL above, so arriving switches the bar off by itself.
    //
    // searchParams matters on its own: the arena distinguishes rounds by
    // ?session=, so switching rounds changes nothing but the query string.
  }, [pathname, searchParams]);

  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 transition-opacity duration-150 ${
        pending ? "opacity-100" : "opacity-0"
      }`}
    >
      {/* An indeterminate sweep, not a percentage: the router does not report
          progress, and a fake percentage that stalls at 90% is worse than an
          honest "something is happening". */}
      <div
        className={`h-full w-1/3 rounded-r-full bg-gradient-to-r from-transparent via-sky-400 to-sky-300 ${
          pending ? "animate-[nav-sweep_1.1s_ease-in-out_infinite]" : ""
        }`}
      />
    </div>
  );
}
