"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useSyncExternalStore } from "react";
import { Play, Square } from "lucide-react";

// One model page runs at a time, page-wide.
//
// Two things forced this, both found on the two-kilobyte-wonder round
// (2026-08-16, session 3cffe64d):
//
//   1. A returned page can hang the tab. Grok 4.6's answer contained
//      `for(i=w/200+2;i--;)`, which only terminates when the counter reaches
//      *exactly* zero — at any window width that makes it fractional it counts
//      down through negatives forever. Sandboxed frames from the same parent
//      share a renderer process, so that one column froze every other column on
//      the page: the operator saw "page unresponsive" and blank neighbours, and
//      the neighbours were fine.
//   2. Eight columns of canvas animation is eight requestAnimationFrame loops
//      at 60fps, and a code benchmark is only going to ask for heavier pages
//      over time.
//
// So the grid renders posters, not pages, and starting one stops the last.
// There is deliberately no "run all": a button whose only function is to
// reintroduce the failure mode is not a feature. The cost is that six pages can
// no longer be compared in one glance — Open (a real tab, `pageLaunch.ts`) is
// the answer for actually watching one, and always was.
//
// The slot is module state rather than context because the previews are spread
// across ResultColumn, LargeResultModal and ArtifactViewer, which share no
// provider and shouldn't have to.

let activeId: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function claim(id: string | null) {
  if (activeId === id) return;
  activeId = id;
  emit();
}

const getSnapshot = () => activeId;
// Nothing is live during SSR, and the store is browser-only state — without a
// distinct server snapshot React warns on every render.
const getServerSnapshot = (): string | null => null;

/**
 * A model's page: a dark poster until you start it, a live sandboxed frame
 * afterwards, and never more than one live on the page at a time.
 *
 * Pass `html` for a page we hold the source of, or `src` for an artifact that
 * is a remote URL. `html` wins if somehow both arrive.
 */
export function LivePageFrame({
  html,
  src,
  title,
  heightClass = "h-64",
  label,
}: {
  /** Full page source. Served to the frame as a blob: URL — see below. */
  html?: string | null;
  /** Remote URL, for `iframe` artifacts that were never ours to hold. */
  src?: string | null;
  /** Iframe accessible name. */
  title: string;
  /** Tailwind height class for both the poster and the live frame. */
  heightClass?: string;
  /** Optional line under the poster's button — the model, usually. */
  label?: string | null;
}) {
  const id = useId();
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const live = current === id;

  // THE FRAME IS MOUNTED EMPTY AND NAVIGATED AFTERWARDS. Do not move `html`
  // back onto a `srcDoc` prop, however much tidier that looks.
  //
  // `sandbox` without `allow-same-origin` gives the frame a null origin, which
  // Chrome runs out-of-process. A frame navigated in the same breath as it is
  // inserted starts parsing before its size has reached that process, so
  // `innerWidth` and `innerHeight` read 0 through parse *and* through `load`;
  // the real numbers only arrive later, as a resize event nobody listens for.
  // Any answer opening with `c.width=innerWidth` therefore drew into a 0x0
  // canvas and showed as an empty box — three of six columns on the
  // two-kilobyte-wonder round, all three of them correct files.
  //
  // Measured against those three answers:
  //
  //   srcdoc set in markup (what this was)     parse: iw=0     broken
  //   appended, then srcdoc in the same task   parse: iw=0     still broken
  //   appended, layout forced, then srcdoc     parse: iw=220   fixed
  //
  // The forced reflow is the load-bearing part, not the deferral. A blob: URL
  // sizes correctly too and is NOT an option here: a null-origin frame cannot
  // read a blob owned by our origin, so the frame never loads at all — it was
  // tried, and it fails silently with no child frame and no console error.
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !html) return;
    void frame.offsetWidth; // flush layout, so the frame has a size to hand on
    frame.srcdoc = html;
  }, [html, live]);

  const start = useCallback(() => claim(id), [id]);
  const stop = useCallback(() => claim(null), []);

  // Hand the slot back when a live preview is scrolled away, filtered out or
  // closed with the modal, so a page can never be held by something unmounted.
  useEffect(
    () => () => {
      if (activeId === id) claim(null);
    },
    [id]
  );

  // The real UTF-8 size, which on a byte-budget challenge is half the answer.
  const bytes = useMemo(() => (html ? new Blob([html]).size : null), [html]);

  if (!live) {
    return (
      <button
        type="button"
        onClick={start}
        title="Run this page"
        // Dark, not the white the live frame sits on: an idle panel is our
        // furniture, and a grid of white rectangles is a lot of light to put in
        // front of someone watching a video at night.
        className={`flex w-full flex-col items-center justify-center gap-2 bg-zinc-950 ${heightClass} text-zinc-500 transition-colors hover:bg-zinc-900 hover:text-zinc-300`}
      >
        <span className="flex items-center gap-2 text-xs font-medium">
          <Play className="h-4 w-4" /> Run this page
        </span>
        <span className="px-3 text-center text-[10px] leading-snug text-zinc-600">
          {label ? `${label} · ` : ""}
          {bytes !== null ? `${bytes.toLocaleString()} bytes · ` : ""}
          one page runs at a time
        </span>
      </button>
    );
  }

  return (
    // `bg-white` only once something is actually running: a page with no
    // background of its own is white in a real browser, and showing it on our
    // dark chrome would misreport what the model wrote.
    <div className="group relative bg-white">
      <iframe
        ref={frameRef}
        // `src` only — a remote artifact URL, which has none of the srcdoc
        // problem. Page source arrives through the effect above.
        src={html ? undefined : src ?? undefined}
        sandbox="allow-scripts"
        className={`w-full border-0 ${heightClass}`}
        title={title}
      />
      {/* Hover-only so a recorded panel has nothing of ours on top of it. */}
      <button
        type="button"
        onClick={stop}
        title="Stop this page"
        className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] text-zinc-300 opacity-0 transition-opacity hover:bg-zinc-900 group-hover:opacity-100"
      >
        <Square className="h-3 w-3" /> Stop
      </button>
    </div>
  );
}
