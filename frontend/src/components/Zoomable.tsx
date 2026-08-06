"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { Maximize2, X } from "lucide-react";

// Breathing room (px) left around an enlarged panel so it never touches the
// screen edges — keeps it comfortably framed on a 1080p recording.
const VIEWPORT_PADDING = 112;

/**
 * Wrap any panel to make it click-to-enlarge for screen recording.
 *
 * A small "maximize" button appears in the corner on hover. Clicking it pops the
 * *same* panel up over everything, scaled to fill the screen so it's legible from
 * across the room / on a TV. Press Esc, click the ✕, or click the backdrop to
 * return to the normal information-dense view.
 *
 * It enlarges with CSS `zoom` rather than a transform: layout (and any inner
 * scrollbars) stay correct, and it works for arbitrary content — tables, badges,
 * markdown, grids — without the wrapper needing to know what's inside.
 */
export function Zoomable({
  children,
  label,
  className = "",
  maxZoom = 2.2,
  minZoom = 1,
}: {
  children: React.ReactNode;
  /** Shown in the enlarged view's header and the button tooltip. */
  label?: string;
  /** Extra classes for the inline wrapper (e.g. to forward grid/flex sizing). */
  className?: string;
  /** Cap how far a small panel is blown up (default 2.2×). */
  maxZoom?: number;
  /**
   * Guarantee at least this much enlargement, even for a panel that is already
   * as wide as the viewport (where fitting to width alone changes nothing).
   * The enlarged copy is then laid out *narrower* than the inline one so the
   * content reflows and the text really does get bigger — only set it on
   * panels whose content wraps happily (prose, markdown), not on tables or
   * fixed grids that need their width.
   */
  minZoom?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  // The panel's on-screen width at the moment it was enlarged. Non-null === open;
  // it also seeds the enlarged copy so its layout matches the inline one.
  const [baseWidth, setBaseWidth] = useState<number | null>(null);

  const enlarge = useCallback((e?: React.MouseEvent) => {
    // In case a panel is ever nested in a link/button, don't trigger it.
    e?.preventDefault();
    e?.stopPropagation();
    setBaseWidth(wrapRef.current?.offsetWidth ?? 0);
  }, []);

  const close = useCallback(() => setBaseWidth(null), []);

  return (
    <div ref={wrapRef} className={`group/zoom relative ${className}`}>
      <button
        type="button"
        onClick={enlarge}
        aria-label={label ? `Enlarge ${label}` : "Enlarge panel"}
        title={label ? `Enlarge: ${label}  (Esc to close)` : "Enlarge  (Esc to close)"}
        className="absolute right-1.5 top-1.5 z-20 rounded-md border border-zinc-700/80 bg-zinc-900/70 p-1.5 text-zinc-300 opacity-0 shadow-lg backdrop-blur transition hover:bg-zinc-800 hover:text-white focus-visible:opacity-100 group-hover/zoom:opacity-100"
      >
        <Maximize2 className="h-4 w-4" />
      </button>

      {children}

      {baseWidth !== null && (
        <ZoomOverlay
          baseWidth={baseWidth}
          maxZoom={maxZoom}
          minZoom={minZoom}
          label={label}
          onClose={close}
        >
          {children}
        </ZoomOverlay>
      )}
    </div>
  );
}

function ZoomOverlay({
  children,
  baseWidth,
  maxZoom,
  minZoom,
  label,
  onClose,
}: {
  children: React.ReactNode;
  baseWidth: number;
  maxZoom: number;
  minZoom: number;
  label?: string;
  onClose: () => void;
}) {
  // Zoom factor plus the width the enlarged copy is laid out at — normally the
  // panel's inline width, but narrower when minZoom has to force reflow.
  const [{ zoom, width }, setSize] = useState({ zoom: 1, width: baseWidth });

  useEffect(() => {
    // Fit the panel to the available width, never below 0.6× (avoid horizontal
    // scroll on narrow windows) nor above maxZoom (don't balloon tiny panels).
    const compute = () => {
      const avail = window.innerWidth - VIEWPORT_PADDING;
      const fit = baseWidth > 0 ? avail / baseWidth : 1;
      const fitted = Math.min(Math.max(fit, 0.6), maxZoom);
      // A panel that already spans the page can't grow by fitting to width —
      // fitted lands near 1×. Take the requested minimum instead and shrink the
      // layout width to match, so the content reflows into fewer, bigger lines
      // and still ends up filling the screen.
      const target = Math.min(minZoom, maxZoom);
      if (fitted >= target) {
        setSize({ zoom: fitted, width: baseWidth });
      } else {
        setSize({ zoom: target, width: Math.min(baseWidth, avail / target) });
      }
    };
    compute();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", compute);
    // Don't let the page behind scroll while the overlay is up.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", compute);
      document.body.style.overflow = prevOverflow;
    };
  }, [baseWidth, maxZoom, minZoom, onClose]);

  // Backdrop click closes; stopPropagation so a Zoomable nested in a clickable
  // parent doesn't re-fire through React's portal event bubbling.
  const onBackdropClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] overflow-auto overscroll-contain bg-black/85 backdrop-blur-sm"
      onClick={onBackdropClick}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-gradient-to-b from-black/70 to-transparent px-4 py-2 text-xs text-zinc-400">
        <span className="min-w-0 truncate">
          {label && <span className="font-medium text-zinc-100">{label}</span>}
          {label ? " · " : ""}Click outside or press{" "}
          <kbd className="rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 text-[10px] text-zinc-300">
            Esc
          </kbd>{" "}
          to close
        </span>
        <button
          type="button"
          onClick={onBackdropClick}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900/80 px-2 py-1 text-zinc-300 hover:bg-zinc-800 hover:text-white"
        >
          <X className="h-4 w-4" /> Close
        </button>
      </div>

      <div className="flex min-h-[calc(100%-2.5rem)] items-start justify-center px-6 pb-12">
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ width, zoom } as React.CSSProperties & { zoom: number }}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
