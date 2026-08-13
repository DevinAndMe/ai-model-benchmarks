"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { isAdminMode } from "@/lib/adminMode";

// Grab the whole answer without selecting it by hand.
//
// Selecting a model's answer with a mouse is a drag across a clamped, masked,
// scrolling box — it picks up the token pills at one end and the "More" button
// at the other, and it takes both hands. One click puts the verbatim text on the
// clipboard instead, which is where it needs to be to land in a file, a diff, or
// an editor that can actually run it.
//
// Renders nothing when admin mode is off. The public site is a place to read
// results, not to lift them out wholesale — see lib/adminMode. Every surface
// that uses this is either already admin-gated (the arena) or public with admin
// islands (the run detail page), so the check lives here rather than at each
// call site: a copy button that quietly appears in production because someone
// forgot a wrapper is exactly the failure worth designing out.
export function CopyButton({
  text,
  title = "Copy the full answer",
  size = "sm",
}: {
  text: string;
  /** Tooltip. Worth setting when the thing copied isn't the answer. */
  title?: string;
  size?: "sm" | "md";
}) {
  const [copied, setCopied] = useState(false);

  if (!isAdminMode() || !text) return null;

  const icon = size === "md" ? "h-5 w-5" : "h-4 w-4";
  const pad = size === "md" ? "p-2" : "p-1";

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked — the text is on screen and selectable anyway */
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      title={copied ? "Copied" : title}
      aria-label={title}
      className={`rounded ${pad} ${
        copied
          ? "text-emerald-400"
          : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
      }`}
    >
      {copied ? <Check className={icon} /> : <Copy className={icon} />}
    </button>
  );
}
