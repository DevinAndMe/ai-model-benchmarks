"use client";

import { Plus, Trash2 } from "lucide-react";
import { MediaPicker, type MediaItem } from "@/components/MediaPicker";

export type ManualTurn = {
  userMessage: string;
  response: string;
  media: MediaItem[];
};

export function emptyTurn(): ManualTurn {
  return { userMessage: "", response: "", media: [] };
}

type Props = {
  turns: ManualTurn[];
  onChange: (turns: ManualTurn[]) => void;
  uploadPrefix?: string;
};

export function TurnEditor({ turns, onChange, uploadPrefix }: Props) {
  function updateTurn(index: number, patch: Partial<ManualTurn>) {
    onChange(turns.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  }

  function removeTurn(index: number) {
    onChange(turns.filter((_, i) => i !== index));
  }

  function addTurn() {
    onChange([...turns, emptyTurn()]);
  }

  return (
    <div className="space-y-3">
      {turns.length === 0 && (
        <div className="rounded-md border border-dashed border-zinc-700 p-4 text-center text-xs text-zinc-500">
          No turns yet. Add the first user message and the model’s response.
        </div>
      )}

      {turns.map((turn, i) => (
        <div
          key={i}
          className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-300">Turn {i + 1}</span>
            <button
              type="button"
              onClick={() => removeTurn(i)}
              className="text-zinc-500 hover:text-red-400"
              aria-label={`Remove turn ${i + 1}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div>
            <label className="text-[10px] uppercase tracking-wide text-zinc-500 block mb-1">
              User
            </label>
            <textarea
              rows={3}
              value={turn.userMessage}
              onChange={(e) => updateTurn(i, { userMessage: e.target.value })}
              placeholder={
                i === 0
                  ? "The opening prompt you sent."
                  : 'Follow-up message, e.g. "generate four more in the same style".'
              }
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-[10px] uppercase tracking-wide text-zinc-500 block mb-1">
              Assistant
            </label>
            <textarea
              rows={4}
              value={turn.response}
              onChange={(e) => updateTurn(i, { response: e.target.value })}
              placeholder="The model’s reply for this turn."
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <MediaPicker
            items={turn.media}
            onChange={(media) => updateTurn(i, { media })}
            uploadPrefix={uploadPrefix}
            title="Turn attachments (optional)"
            hint="Images generated this turn, clip of this part of the session, etc."
          />
        </div>
      ))}

      <button
        type="button"
        onClick={addTurn}
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700"
      >
        <Plus className="h-3.5 w-3.5" />
        Add turn
      </button>
    </div>
  );
}
