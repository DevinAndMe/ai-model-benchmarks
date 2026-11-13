"use client";

import { ArtifactViewer } from "@/components/ArtifactViewer";
import { SampleFlagControl } from "@/components/SampleFlagControl";
import { Markdown } from "@/components/Markdown";
import { CopyButton } from "@/components/CopyButton";
import { Zoomable } from "@/components/Zoomable";
import { isAdminMode } from "@/lib/adminMode";
import type { ArtifactDetail } from "@/lib/types";

type TurnArtifact = {
  id: string;
  type: string;
  label: string | null;
  url: string | null;
  content: string | null;
  mimeType: string | null;
  metadata: string | null;
};

type TurnUsage = {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
};

type Turn = {
  id: string;
  turnNumber: number;
  userMessage: string;
  response: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number | null;
  rawScore: number | null;
  usage?: TurnUsage;
  artifacts: TurnArtifact[];
};

type ChainMode = "single" | "chat" | "sampler";

export function TurnsSection({
  turns,
  chainMode = "chat",
  compactMedia = false,
}: {
  turns: Turn[];
  chainMode?: ChainMode;
  /** True when the page already shows a full-size gallery above: attachments
      then render as thumbnails so the per-turn metadata stays skimmable. */
  compactMedia?: boolean;
}) {
  if (turns.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-700 p-6 text-center text-zinc-500">
        No turns recorded.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {turns.map((turn) => (
        <TurnCard
          key={turn.id}
          turn={turn}
          chainMode={chainMode}
          compactMedia={compactMedia}
        />
      ))}
    </div>
  );
}

function TurnCard({
  turn,
  chainMode,
  compactMedia,
}: {
  turn: Turn;
  chainMode: ChainMode;
  compactMedia: boolean;
}) {
  const totalTokens = turn.usage?.totalTokens || turn.inputTokens + turn.outputTokens;
  const reasoning = turn.usage?.reasoningTokens ?? 0;
  const cached = turn.usage?.cachedInputTokens ?? 0;
  const isSampler = chainMode === "sampler";
  // For samplers the user prompt is identical across samples and adds noise —
  // hide it on samples 2+ since sample #1 already shows it.
  const showUserBubble = !isSampler || turn.turnNumber === 1;
  return (
    <Zoomable label={`${isSampler ? "Sample" : "Turn"} #${turn.turnNumber}`}>
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 overflow-hidden">
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2 bg-zinc-900">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold">
            {isSampler ? "Sample" : "Turn"} #{turn.turnNumber}
          </span>
          {!isSampler && turn.rawScore !== null && (
            <span className="text-xs text-zinc-400">Raw score: {turn.rawScore}</span>
          )}
          {/* Writes PATCH /api/turns, which the public deploy strips. */}
          {isSampler && isAdminMode() && <SampleFlagControl turnId={turn.id} rawScore={turn.rawScore} />}
        </div>
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          {turn.inputTokens > 0 && <span>{turn.inputTokens.toLocaleString()} in</span>}
          {turn.outputTokens > 0 && <span>{turn.outputTokens.toLocaleString()} out</span>}
          {reasoning > 0 && (
            <span className="text-violet-300">{reasoning.toLocaleString()} reasoning</span>
          )}
          {cached > 0 && (
            <span className="text-sky-300">{cached.toLocaleString()} cached</span>
          )}
          {totalTokens > 0 && <span>{totalTokens.toLocaleString()} total</span>}
          {turn.durationMs !== null && (
            <span>{(turn.durationMs / 1000).toFixed(1)}s</span>
          )}
        </div>
      </div>

      {/* Image-only models return an empty completion — an empty assistant
          bubble is pure noise, so only render what has text. */}
      {(showUserBubble || turn.response.trim().length > 0) && (
        <div className="p-4 space-y-3">
          {showUserBubble && <ChatBubble role="user" content={turn.userMessage} />}
          {turn.response.trim().length > 0 && (
            <ChatBubble role="assistant" content={turn.response} />
          )}
        </div>
      )}

      {turn.artifacts.length > 0 && (
        <div className="border-t border-zinc-800 px-4 py-3">
          <span className="text-xs font-medium text-zinc-500 uppercase mb-2 block">
            Attachments
          </span>
          <div
            className={
              compactMedia
                ? "flex flex-wrap gap-3 [&>*]:w-56"
                : "grid grid-cols-1 md:grid-cols-2 gap-3"
            }
          >
            {turn.artifacts.map((artifact) => (
              <ArtifactViewer
                key={artifact.id}
                artifact={artifact as ArtifactDetail}
                textSize="base"
              />
            ))}
          </div>
        </div>
      )}
    </div>
    </Zoomable>
  );
}

// The prompt and the model's answer are what this page exists to show, so they
// read at body size (16px) rather than the 14px used for surrounding metadata.
// Dense many-model screens (compare, leaderboards) keep their smaller type.
//
// Both sides render as Markdown, matching HeadToHeadView and the arena: model
// answers come back as Markdown, and the user side is the challenge's
// openingPrompt, which the challenge page already renders that way.
function ChatBubble({ role, content }: { role: "user" | "assistant"; content: string }) {
  const isUser = role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[90%] rounded-lg px-4 py-3 text-base ${
          isUser
            ? "bg-blue-500/10 border border-blue-500/20 text-zinc-100"
            : "bg-zinc-800/70 border border-zinc-700 text-zinc-200"
        }`}
      >
        {/* The label row doubles as the copy affordance — this bubble scrolls
            inside a fixed 32rem box, which is the single worst thing to select
            by hand. Admin-only, so the public run page is unchanged. */}
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-[11px] uppercase tracking-wide text-zinc-500">{role}</span>
          <CopyButton
            text={content}
            title={isUser ? "Copy the prompt as sent" : "Copy the full answer"}
          />
        </div>
        <div className="max-h-[32rem] overflow-y-auto">
          <Markdown>{content}</Markdown>
        </div>
      </div>
    </div>
  );
}
