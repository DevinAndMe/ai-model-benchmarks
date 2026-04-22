import { ArtifactViewer } from "@/components/ArtifactViewer";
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
  artifacts: TurnArtifact[];
};

export function TurnsSection({ turns }: { turns: Turn[] }) {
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
        <TurnCard key={turn.id} turn={turn} />
      ))}
    </div>
  );
}

function TurnCard({ turn }: { turn: Turn }) {
  const totalTokens = turn.inputTokens + turn.outputTokens;
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 overflow-hidden">
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2 bg-zinc-900">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold">Turn #{turn.turnNumber}</span>
          {turn.rawScore !== null && (
            <span className="text-xs text-zinc-400">Raw score: {turn.rawScore}</span>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          {totalTokens > 0 && <span>{totalTokens} tokens</span>}
          {turn.durationMs !== null && (
            <span>{(turn.durationMs / 1000).toFixed(1)}s</span>
          )}
        </div>
      </div>

      <div className="p-4 space-y-3">
        <ChatBubble role="user" content={turn.userMessage} />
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
