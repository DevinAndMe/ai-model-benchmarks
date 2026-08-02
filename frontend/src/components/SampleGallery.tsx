"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { SampleFlagControl } from "./SampleFlagControl";

export type GalleryImage = {
  artifactId: string;
  url: string;
  turnId: string;
  turnNumber: number;
  /** 1-based position among the images of that same turn (>1 only if a single
      generation returned several images). */
  indexInTurn: number;
  totalInTurn: number;
  rawScore: number | null;
};

const GAP = 8; // px between tiles — must match the `gap-2` class below
const MIN_TILE = 88;
const MAX_TILE = 340;
/** Share of the viewport the grid may claim before it starts scrolling. */
const VIEWPORT_SHARE = 0.72;

/**
 * Contact sheet of every image a run generated.
 *
 * Tiles are sized to fit the whole set on screen at once: with 3 samples you get
 * big thumbnails, with 24 you get a dense grid — the point is to judge the
 * distribution of a sampler run in one glance instead of scrolling through
 * full-width images. Click any tile for the full-size lightbox (←/→ to walk the
 * set, Esc to close).
 */
export function SampleGallery({
  images,
  showFlags,
}: {
  images: GalleryImage[];
  /** Sampler runs only: per-sample good/bad triage on the tiles. */
  showFlags: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [viewportH, setViewportH] = useState(0);
  const [lightbox, setLightbox] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      setWidth(el.clientWidth);
      setViewportH(window.innerHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const { cols, tile } = fitLayout(
    images.length,
    width,
    Math.max(280, viewportH * VIEWPORT_SHARE)
  );

  if (images.length === 0) return null;

  return (
    <div ref={wrapRef}>
      <div
        className="grid justify-center gap-2"
        style={{ gridTemplateColumns: `repeat(${cols}, ${tile}px)` }}
      >
        {images.map((img, i) => (
          <Tile
            key={img.artifactId}
            img={img}
            size={tile}
            showFlags={showFlags}
            onOpen={() => setLightbox(i)}
          />
        ))}
      </div>

      {lightbox !== null && (
        <Lightbox
          images={images}
          index={lightbox}
          showFlags={showFlags}
          onIndex={setLightbox}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}

/**
 * Pick the column count that makes the tiles as large as possible while still
 * fitting `count` of them into `width` × `height`. Square tiles, so the binding
 * constraint is whichever of the two runs out first.
 */
function fitLayout(count: number, width: number, height: number) {
  if (count === 0) return { cols: 1, tile: MIN_TILE };
  // Server render / first paint, before the container has been measured: a
  // roughly square grid keeps the markup close to what the measured pass will
  // produce, so the tiles don't visibly jump on hydration.
  if (width <= 0) return { cols: Math.ceil(Math.sqrt(count)), tile: 220 };

  let bestCols = 1;
  let bestTile = 0;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const byWidth = (width - GAP * (cols - 1)) / cols;
    const byHeight = (height - GAP * (rows - 1)) / rows;
    const tile = Math.min(byWidth, byHeight);
    if (tile > bestTile) {
      bestTile = tile;
      bestCols = cols;
    }
  }

  // Clamping can push the grid past `height` again (many images on a short
  // window) — the section scrolls in that case rather than showing stamps.
  return { cols: bestCols, tile: Math.round(Math.max(MIN_TILE, Math.min(MAX_TILE, bestTile))) };
}

function tileLabel(img: GalleryImage) {
  return img.totalInTurn > 1 ? `#${img.turnNumber}.${img.indexInTurn}` : `#${img.turnNumber}`;
}

function Tile({
  img,
  size,
  showFlags,
  onOpen,
}: {
  img: GalleryImage;
  size: number;
  showFlags: boolean;
  onOpen: () => void;
}) {
  const isGood = img.rawScore !== null && img.rawScore >= 50;
  const isBad = img.rawScore !== null && img.rawScore < 50;
  const ring = isGood
    ? "border-emerald-500/70"
    : isBad
      ? "border-red-500/70"
      : "border-zinc-700";
  // Below this the flag buttons would cover the picture; the lightbox still
  // offers them at any size.
  const roomForFlags = showFlags && size >= 130;

  return (
    <div
      className={`group relative overflow-hidden rounded-md border bg-zinc-900 ${ring}`}
      style={{ width: size, height: size }}
    >
      <button
        type="button"
        onClick={onOpen}
        className="block h-full w-full cursor-zoom-in"
        aria-label={`Enlarge sample ${tileLabel(img)}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={img.url}
          alt={`Sample ${tileLabel(img)}`}
          className="h-full w-full object-contain"
          loading="lazy"
        />
      </button>

      <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/70 px-1 py-0.5 text-[10px] font-medium text-zinc-200">
        {tileLabel(img)}
      </span>

      {roomForFlags && (
        <div className="absolute bottom-1 right-1 rounded bg-black/70 px-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <SampleFlagControl turnId={img.turnId} rawScore={img.rawScore} size="sm" />
        </div>
      )}
    </div>
  );
}

function Lightbox({
  images,
  index,
  showFlags,
  onIndex,
  onClose,
}: {
  images: GalleryImage[];
  index: number;
  showFlags: boolean;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const step = useCallback(
    (delta: number) => onIndex((index + delta + images.length) % images.length),
    [index, images.length, onIndex]
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [step, onClose]);

  const img = images[index];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between gap-4 text-sm text-zinc-300"
        onClick={(e) => e.stopPropagation()}
      >
        <span>
          Sample {tileLabel(img)}{" "}
          <span className="text-zinc-500">
            ({index + 1} of {images.length})
          </span>
        </span>
        <div className="flex items-center gap-3">
          {showFlags && <SampleFlagControl turnId={img.turnId} rawScore={img.rawScore} />}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900/80 px-2 py-1 text-xs hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" /> Close
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center gap-3">
        {images.length > 1 && (
          <NavButton label="Previous image" onClick={() => step(-1)}>
            <ChevronLeft className="h-6 w-6" />
          </NavButton>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={img.url}
          alt={`Sample ${tileLabel(img)}`}
          className="max-h-full min-h-0 max-w-full object-contain"
          onClick={(e) => e.stopPropagation()}
        />
        {images.length > 1 && (
          <NavButton label="Next image" onClick={() => step(1)}>
            <ChevronRight className="h-6 w-6" />
          </NavButton>
        )}
      </div>
    </div>
  );
}

function NavButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="shrink-0 rounded-full border border-zinc-700 bg-zinc-900/80 p-2 text-zinc-300 hover:bg-zinc-800 hover:text-white"
    >
      {children}
    </button>
  );
}
