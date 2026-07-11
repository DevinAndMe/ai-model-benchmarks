"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

// Small shared presentational pieces for the Arena.

export function FrameStepButton({
  onClick,
  title,
  children,
}: {
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="inline-flex items-center gap-0.5 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
    >
      {children}
    </button>
  );
}

export function TokenPill({
  label,
  value,
  accent = "zinc",
}: {
  label: string;
  value: number;
  accent?: "zinc" | "violet" | "sky";
}) {
  const colors = {
    zinc: "border-zinc-700 bg-zinc-800/60 text-zinc-400",
    violet: "border-violet-500/40 bg-violet-500/10 text-violet-300",
    sky: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  }[accent];
  return (
    <span className={`rounded border px-1.5 py-0.5 font-mono ${colors}`}>
      {value.toLocaleString()} {label}
    </span>
  );
}

// Neutral identity pill used while blind mode hides the real model badge.
export function BlindBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center rounded-md border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-xs font-semibold text-zinc-200">
      {label}
    </span>
  );
}

// Full-screen look at a single image. Fills up to 90% of the viewport in each
// axis while preserving aspect ratio (object-contain shrinks the other edge).
// Backdrop click, the ✕, or Esc dismiss it. Used to hold the grabbed frame (or
// a generated image) up to the audience mid-recording without leaving the arena.
export function ImageLightbox({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        className="absolute right-4 top-4 rounded-md border border-zinc-700 bg-zinc-900/80 p-2 text-zinc-300 hover:bg-zinc-800 hover:text-white"
        aria-label="Close"
      >
        <X className="h-6 w-6" />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Enlarged"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
      />
    </div>
  );
}
