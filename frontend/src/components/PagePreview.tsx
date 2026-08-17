"use client";

import { useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import { isAdminMode } from "@/lib/adminMode";
import { CopyButton } from "@/components/CopyButton";
import { LivePageFrame } from "@/components/LivePageFrame";
import { downloadPage, openPageInTab, pageFilename } from "@/lib/pageLaunch";

/**
 * Open / Save / Copy for one page of model HTML.
 *
 * Split out from PagePreview because the run detail page already has a header
 * strip of its own (ArtifactViewer) and a second one stacked above it would be
 * furniture. Admin-only as a unit — see CopyButton for why the gate lives in the
 * component rather than at each call site.
 */
export function PageActions({
  html,
  title,
  challengeSlug,
  model,
  index = 1,
}: {
  html: string;
  /** Tab title when opened full size. */
  title: string;
  challengeSlug?: string | null;
  model: string;
  index?: number;
}) {
  const [blocked, setBlocked] = useState(false);
  if (!isAdminMode()) return null;

  const filename = pageFilename({ challenge: challengeSlug, model, index });

  return (
    <>
      {blocked && (
        <span className="mr-auto text-[10px] text-amber-400">
          Popup blocked — allow popups for localhost, or use Save
        </span>
      )}
      <button
        type="button"
        onClick={() => setBlocked(!openPageInTab(html, title))}
        title="Open this page full size in a new tab"
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
      >
        <ExternalLink className="h-3.5 w-3.5" /> Open
      </button>
      <button
        type="button"
        onClick={() => downloadPage(html, filename)}
        title={`Save as ${filename}`}
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
      >
        <Download className="h-3.5 w-3.5" /> Save
      </button>
      <CopyButton text={html} title="Copy this page's source" />
    </>
  );
}

// A returned page, with the three things you want to do to it.
//
// The frame itself is `LivePageFrame`: same `sandbox="allow-scripts"` with no
// `allow-same-origin`, so model HTML still runs in a null origin and cannot
// reach the admin API, but it starts on a click and only one runs page-wide.
// See that file for the two failures that bought the change.
//
// The strip above it is Open (a real tab at real size), Save (a named .html on
// disk), Copy (the source). A 16rem frame in a six-column grid is for deciding
// which one you want to look at; it is not for watching a timer count down or
// reading a frame counter, and every code challenge in the set ends in doing
// exactly that.
export function PagePreview({
  html,
  title,
  challengeSlug,
  model,
  index = 1,
  height = "h-64",
}: {
  html: string;
  /** Iframe accessible name, and the tab title when opened full size. */
  title: string;
  challengeSlug?: string | null;
  model: string;
  /** 1-based, for the rare answer that returns more than one page. */
  index?: number;
  /** Tailwind height class for the inline preview. */
  height?: string;
}) {
  const admin = isAdminMode();

  return (
    <div className="overflow-hidden rounded border border-zinc-800">
      {admin && (
        <div className="flex items-center justify-end gap-1 border-b border-zinc-800 bg-zinc-900 px-2 py-1">
          <PageActions
            html={html}
            title={title}
            challengeSlug={challengeSlug}
            model={model}
            index={index}
          />
        </div>
      )}
      <LivePageFrame html={html} title={title} heightClass={height} label={model} />
    </div>
  );
}
