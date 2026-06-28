"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ThumbsUp, ThumbsDown, X } from "lucide-react";
import { ArtifactViewer } from "@/components/ArtifactViewer";
import { Zoomable } from "@/components/Zoomable";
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
  messages: string | null;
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
}: {
  turns: Turn[];
  chainMode?: ChainMode;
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
        <TurnCard key={turn.id} turn={turn} chainMode={chainMode} />
      ))}
    </div>
  );
}

function TurnCard({ turn, chainMode }: { turn: Turn; chainMode: ChainMode }) {
  const totalTokens = turn.usage?.totalTokens || turn.inputTokens + turn.outputTokens;
  const reasoning = turn.usage?.reasoningTokens ?? 0;
  const cached = turn.usage?.cachedInputTokens ?? 0;
  const isSampler = chainMode === "sampler";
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
          {isSampler && <SampleFlagControl turn={turn} />}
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

      <div className="p-4 space-y-3">
        {/* For samplers the user prompt is identical across samples and adds
            noise — hide it on samples 2+ since sample #1 already shows it. */}
        {(!isSampler || turn.turnNumber === 1) && (
          <ChatBubble role="user" content={turn.userMessage} />
        )}
        <ChatBubble role="assistant" content={turn.response} />
      </div>

      {turn.artifacts.length > 0 && (
        <div className="border-t border-zinc-800 px-4 py-3">
          <span className="text-xs font-medium text-zinc-500 uppercase mb-2 block">
            Attachments
          </span>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {turn.artifacts.map((artifact) => (
              <ArtifactViewer key={artifact.id} artifact={artifact as ArtifactDetail} />
            ))}
          </div>
        </div>
      )}
    </div>
    </Zoomable>
  );
}

function ChatBubble({ role, content }: { role: "user" | "assistant"; content: string }) {
  const isUser = role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
          isUser
            ? "bg-blue-500/10 border border-blue-500/20 text-zinc-100"
            : "bg-zinc-800/70 border border-zinc-700 text-zinc-200"
        }`}
      >
        <div className="text-[10px] uppercase tracking-wide text-zinc-500 mb-1">
          {role}
        </div>
        <div className="max-h-96 overflow-y-auto">{content}</div>
      </div>
    </div>
  );
}

// Optional 3-state flag on a sample: unmarked / good / bad.
// Maps to Turn.rawScore: null | 100 | 0. Skipping is the default.
function SampleFlagControl({ turn }: { turn: Turn }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [score, setScore] = useState<number | null>(turn.rawScore);

  async function setFlag(next: number | null) {
    if (busy) return;
    setBusy(true);
    const prev = score;
    setScore(next);
    try {
      const res = await fetch(`/api/turns/${turn.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawScore: next }),
      });
      if (!res.ok) throw new Error("save failed");
      router.refresh();
    } catch {
      setScore(prev);
    } finally {
      setBusy(false);
    }
  }

  const isGood = score !== null && score >= 50;
  const isBad = score !== null && score < 50;

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        title="Mark good"
        onClick={() => setFlag(isGood ? null : 100)}
        disabled={busy}
        className={`rounded p-1 transition-colors ${
          isGood
            ? "bg-emerald-500/20 text-emerald-400"
            : "text-zinc-500 hover:text-emerald-400 hover:bg-emerald-500/10"
        }`}
      >
        <ThumbsUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Mark off"
        onClick={() => setFlag(isBad ? null : 0)}
        disabled={busy}
        className={`rounded p-1 transition-colors ${
          isBad
            ? "bg-red-500/20 text-red-400"
            : "text-zinc-500 hover:text-red-400 hover:bg-red-500/10"
        }`}
      >
        <ThumbsDown className="h-3.5 w-3.5" />
      </button>
      {score !== null && (
        <button
          type="button"
          title="Clear"
          onClick={() => setFlag(null)}
          disabled={busy}
          className="rounded p-1 text-zinc-500 hover:text-zinc-300"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
