// Browser-side consumer for POST /api/runs/stream (SSE). Parses the event
// frames and invokes the callbacks; resolves when the stream ends.

export type StreamCallbacks = {
  onStart?: (runId: string) => void;
  onDelta?: (text: string) => void;
  /* eslint-disable @typescript-eslint/no-explicit-any */
  onDone?: (run: any, latestUsage: any) => void;
  onError?: (error: { error: string; details?: string; upstreamStatus?: number | null }) => void;
  /* eslint-enable @typescript-eslint/no-explicit-any */
};

export async function streamRun(
  body: Record<string, unknown>,
  callbacks: StreamCallbacks
): Promise<void> {
  const res = await fetch("/api/runs/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  // Pre-stream failures (validation, 404s) come back as plain JSON.
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => null);
    callbacks.onError?.({
      error: data?.error ?? `HTTP ${res.status}`,
      details: data?.details ?? data?.error,
      upstreamStatus: data?.upstreamStatus ?? null,
    });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handleFrame = (frame: string) => {
    // Each frame is "data: {json}" (possibly multiple lines; we only emit one).
    const line = frame.split("\n").find((l) => l.startsWith("data: "));
    if (!line) return;
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line.slice("data: ".length));
    } catch {
      return;
    }
    switch (event.type) {
      case "start":
        callbacks.onStart?.(String(event.runId ?? ""));
        break;
      case "delta":
        if (typeof event.text === "string") callbacks.onDelta?.(event.text);
        break;
      case "done":
        callbacks.onDone?.(event.run, event.latestUsage);
        break;
      case "error":
        callbacks.onError?.({
          error: String(event.error ?? "Run failed"),
          details: typeof event.details === "string" ? event.details : undefined,
          upstreamStatus:
            typeof event.upstreamStatus === "number" ? event.upstreamStatus : null,
        });
        break;
    }
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      if (frame.trim()) handleFrame(frame);
    }
  }
  if (buffer.trim()) handleFrame(buffer);
}
