// Reading JSON that a model wrote, including JSON it did not finish writing.
//
// Three surfaces need this and they used to need it in three different ways:
//
//   • The Arena result panel — a challenge that asks for JSON gets JSON back, and
//     a single 9,000-character line of it is unreadable on a stream. It wants a
//     pretty-printed copy.
//   • The Round Review — the judge replies with one JSON object, and when that
//     reply hits the token ceiling mid-array the whole round used to fail with
//     "not valid review JSON" while a perfectly good six sevenths of a deck sat
//     in the response body.
//   • Any run that stopped at `finish_reason: "length"` — the answer is real up
//     to the cut, and the interesting question ("did it get the hard rows right?")
//     is usually answerable from the part that arrived.
//
// So: scan the document, and if it simply *stops*, rebuild the largest valid
// document that keeps every complete value and throws away only the half-written
// tail. Nothing here guesses at content — it closes brackets, it never invents a
// value, and a malformed document (as opposed to an unfinished one) is refused
// rather than patched.
//
// Every repair is reported to the caller, and callers must surface it. Silently
// healing truncated model output turns "this model got cut off" into an invisible
// fact, and on a benchmark that fact is usually the finding.

/** Strip one markdown code fence, if the text is wrapped in one. */
export function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json|jsonc|json5)?\s*\n?([\s\S]*?)\n?\s*```$/.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

type Frame = { close: "}" | "]"; awaitingValue: boolean };

export type ScannedJson = {
  /** A parseable JSON document. */
  json: string;
  /** True when brackets had to be closed because the text stopped early. */
  truncated: boolean;
  /** Characters of unfinished tail thrown away (0 unless truncated). */
  droppedChars: number;
  /** Prose after the document's last brace, if any — a scored failure on some challenges. */
  trailingChars: number;
};

/**
 * Find the JSON document in a reply and return a parseable form of it.
 *
 * Handles, in order: a code fence, throat-clearing before the first brace,
 * commentary after the last one, and a reply that stops mid-document. Returns
 * null when there is no JSON here, or when what is here is malformed rather than
 * merely unfinished — patching a syntax error would break this module's one
 * promise, which is that the output is what the model actually wrote minus the
 * part it never finished.
 */
export function scanJsonDocument(text: string): ScannedJson | null {
  const body = stripCodeFence(text ?? "");
  const firstBrace = body.indexOf("{");
  const firstBracket = body.indexOf("[");
  const starts = [firstBrace, firstBracket].filter((i) => i !== -1);
  if (starts.length === 0) return null;
  const src = body.slice(Math.min(...starts));

  const stack: Frame[] = [];
  // End offset of the last *complete value*, and the closers it would take to
  // shut the document there. Only values advance it: a dangling `"heading":` is
  // cut along with its key, because a key whose value never arrived is not
  // something we may invent one for.
  let goodEnd = -1;
  let goodClosers = "";
  let entered = false; // have we opened the root container yet?

  const closersNow = () =>
    stack
      .map((f) => f.close)
      .reverse()
      .join("");

  const completeValue = (end: number) => {
    const top = stack[stack.length - 1];
    if (top) top.awaitingValue = false;
    goodEnd = end;
    goodClosers = closersNow();
  };

  let i = 0;
  let truncated = false;

  scan: while (i < src.length) {
    const c = src[i];

    if (c === " " || c === "\n" || c === "\r" || c === "\t") {
      i++;
      continue;
    }

    if (c === '"') {
      let j = i + 1;
      let closed = false;
      while (j < src.length) {
        if (src[j] === "\\") {
          j += 2;
          continue;
        }
        if (src[j] === '"') {
          closed = true;
          break;
        }
        j++;
      }
      if (!closed) {
        // Stopped mid-string. Everything up to the previous complete value holds.
        truncated = true;
        break scan;
      }
      const top = stack[stack.length - 1];
      const isValue = !top || top.close === "]" || top.awaitingValue;
      i = j + 1;
      if (isValue) completeValue(i);
      continue;
    }

    if (c === "{" || c === "[") {
      stack.push({ close: c === "{" ? "}" : "]", awaitingValue: c === "[" });
      entered = true;
      i++;
      continue;
    }

    if (c === "}" || c === "]") {
      const frame = stack.pop();
      if (!frame || frame.close !== c) return null; // mismatched — malformed, not cut
      i++;
      completeValue(i);
      // Root closed: the document is complete and anything after it is prose.
      if (stack.length === 0) break scan;
      continue;
    }

    if (c === ":") {
      const top = stack[stack.length - 1];
      if (!top || top.close !== "}") return null;
      top.awaitingValue = true;
      i++;
      continue;
    }

    if (c === ",") {
      const top = stack[stack.length - 1];
      if (!top) return null;
      if (top.close === "}") top.awaitingValue = false; // a key comes next
      i++;
      continue;
    }

    // A bare literal: number, true, false, null. If the text runs out inside one
    // it may be a half-written number, so treat that as a cut.
    const literal = /^-?(?:\d[\d.eE+-]*|true|false|null)/.exec(src.slice(i));
    if (!literal) return null;
    const end = i + literal[0].length;
    if (end >= src.length) {
      truncated = true;
      break scan;
    }
    i = end;
    completeValue(i);
  }

  if (!entered || goodEnd <= 0) return null;

  const complete = !truncated && stack.length === 0;
  let json = src.slice(0, goodEnd);
  let droppedChars = 0;

  if (!complete) {
    // Trim back to the last complete value, drop a dangling comma, close up.
    json = json.replace(/[\s,]+$/, "") + goodClosers;
    droppedChars = src.length - goodEnd;
  }

  try {
    JSON.parse(json);
  } catch {
    return null;
  }

  return {
    json,
    truncated: !complete,
    droppedChars,
    trailingChars: complete ? src.length - goodEnd : 0,
  };
}

export type LooseParse = {
  value: unknown;
  /** True when the document had to be cut back and re-closed to parse. */
  repaired: boolean;
  /** Characters of unfinished tail thrown away by the repair. */
  droppedChars: number;
  /** Characters of prose that followed a complete document. */
  trailingChars: number;
};

/**
 * Parse a model's JSON reply, tolerating a fence, surrounding prose, and — unless
 * `allowRepair` is false — a reply that stops mid-document.
 */
export function parseJsonLoose(text: string, allowRepair = true): LooseParse | null {
  const scanned = scanJsonDocument(text);
  if (!scanned) return null;
  if (scanned.truncated && !allowRepair) return null;
  try {
    return {
      value: JSON.parse(scanned.json),
      repaired: scanned.truncated,
      droppedChars: scanned.droppedChars,
      trailingChars: scanned.trailingChars,
    };
  } catch {
    return null;
  }
}

/** Cheap "is this whole answer JSON?" test — decides whether to format by default. */
export function looksLikeJson(text: string): boolean {
  const body = stripCodeFence(text ?? "");
  if (body.length < 2) return false;
  const head = body[0];
  if (head !== "{" && head !== "[") return false;
  // One structural character is enough to rule out prose that opens with a
  // brace, without paying for a full parse on every render.
  return /[:,]/.test(body.slice(0, 400));
}

export type FormattedJson = {
  formatted: string;
  repaired: boolean;
  droppedChars: number;
  trailingChars: number;
};

/**
 * Pretty-print a JSON answer for reading on screen. Returns null when the text
 * cannot be parsed even with a repair — the caller then shows it verbatim, which
 * is always the honest fallback.
 */
export function formatJsonText(text: string, indent = 2): FormattedJson | null {
  const parsed = parseJsonLoose(text);
  if (!parsed) return null;
  try {
    return {
      formatted: JSON.stringify(parsed.value, null, indent),
      repaired: parsed.repaired,
      droppedChars: parsed.droppedChars,
      trailingChars: parsed.trailingChars,
    };
  } catch {
    return null;
  }
}
