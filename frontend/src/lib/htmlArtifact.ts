import { prisma } from "@/lib/db";
import { devLog } from "@/lib/devLog";

// Turning a model's fenced ```html block into a renderable `html` Artifact.
//
// Why this exists: the coding challenges ask for a complete single-file page,
// and until this existed the answer arrived as prose — you could read the source
// in the run detail or the arena column, but seeing the thing run meant
// copy-pasting into a file. ArtifactViewer has rendered `html` artifacts in a
// sandboxed iframe since the manual-result flow was built; nothing ever created
// one from an automatic run. This closes that gap, which turns an arena fan-out
// on a code challenge into a wall of live pages.
//
// Applied to every completed turn regardless of challenge type. Gating on
// `type === "code"` would be tighter but couples persistence to the challenge
// taxonomy for no gain: the document test below is what actually decides, and a
// creative-writing answer does not contain a doctype. If one does, rendering it
// is the right outcome anyway.

/**
 * Cap on a single stored document. Model output is bounded by `max_tokens` long
 * before this bites (8000 tokens is ~32 KB), so this is a safety valve against a
 * pathological response, not a real limit anyone should hit.
 */
const MAX_DOCUMENT_BYTES = 1_000_000;

/**
 * What makes a fenced block a *page* rather than a snippet.
 *
 * This is the whole false-positive defence. `three-bugs-and-a-lie` asks for
 * quoted lines of the broken file, and models fence those as html — without this
 * test every patch line would become its own empty iframe. A block has to look
 * like a document to become one.
 */
const DOCUMENT_MARKER = /<!doctype\s+html|<html[\s>]/i;

/** Same test, anchored — for deciding whether an *unfenced* answer is the file. */
const STARTS_AS_DOCUMENT = /^(<!doctype\s+html|<html[\s>])/i;

type FencedBlock = { lang: string; body: string };

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Split markdown into its fenced code blocks.
 *
 * Hand-rolled rather than pulled off the remark AST because this runs on the
 * server in the run path, where the markdown pipeline isn't loaded, and because
 * the one behaviour that matters here is a deviation from the spec: see the
 * unterminated-fence note at the bottom.
 */
function fencedBlocks(markdown: string): FencedBlock[] {
  const lines = markdown.split(/\r?\n/);
  const blocks: FencedBlock[] = [];
  let open: { marker: string; lang: string; body: string[] } | null = null;

  for (const line of lines) {
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);

    if (open) {
      // A closing fence uses the same character, is at least as long as the
      // opening one, and carries no info string. Anything else is content —
      // including a shorter run of backticks, which is how a page containing
      // its own code samples stays in one piece.
      const closes =
        fence &&
        fence[1][0] === open.marker[0] &&
        fence[1].length >= open.marker.length &&
        fence[2].trim() === "";
      if (closes) {
        blocks.push({ lang: open.lang, body: open.body.join("\n") });
        open = null;
      } else {
        open.body.push(line);
      }
      continue;
    }

    if (fence) {
      const info = fence[2].trim();
      // A backtick fence's info string may not contain a backtick (CommonMark).
      if (fence[1][0] === "`" && info.includes("`")) continue;
      open = { marker: fence[1], lang: info.split(/\s+/)[0].toLowerCase(), body: [] };
    }
  }

  // Unterminated fence: the model hit its token ceiling mid-file. Keep it. A
  // truncated page still renders, and what it renders — half a layout, a <style>
  // that never closed — is exactly the diagnosis you want on screen. Discarding
  // it would leave the column looking like the model returned nothing.
  if (open && open.body.length) blocks.push({ lang: open.lang, body: open.body.join("\n") });

  return blocks;
}

/**
 * Every complete HTML document in a model's answer, in the order it wrote them.
 *
 * Prefers fenced blocks; falls back to treating the whole response as the file
 * when a model skips the fence and just starts with a doctype, which is common
 * enough to be worth catching.
 */
export function extractHtmlDocuments(response: string): string[] {
  if (!response) return [];

  const fenced = fencedBlocks(response)
    .filter((b) => b.lang === "html" || b.lang === "xhtml")
    .map((b) => b.body.trim())
    .filter((b) => DOCUMENT_MARKER.test(b) && byteLength(b) <= MAX_DOCUMENT_BYTES);

  if (fenced.length) return fenced;

  const whole = response.trim();
  if (STARTS_AS_DOCUMENT.test(whole) && byteLength(whole) <= MAX_DOCUMENT_BYTES) {
    return [whole];
  }

  return [];
}

/**
 * Store each document in a turn's answer as an `html` artifact on the run and
 * the turn — the same shape the image path uses, so ArtifactViewer, the run
 * detail page and the arena all pick them up with no special-casing.
 *
 * Never throws: a page that fails to store must not fail a run that the model
 * already answered and we already charged for. Mirrors the image loop in
 * persistFirstTurn.
 *
 * Note the content is stored a second time here — it is already in
 * `Turn.response` (and again in `messages` and `rawResponse`). That duplication
 * is deliberate: the artifact is what *renders*, the response is what was
 * *said*, and re-parsing markdown at read time to find the page would put this
 * fragile bit of string handling on every page load instead of once per run.
 */
export async function persistHtmlArtifacts(opts: {
  runId: string;
  turnId: string;
  turnNumber: number;
  model: string;
  response: string;
  logTag: string;
}): Promise<number> {
  const { runId, turnId, turnNumber, model, response, logTag } = opts;

  let documents: string[];
  try {
    documents = extractHtmlDocuments(response);
  } catch (err) {
    devLog.error(logTag, "html extraction failed", err, { run: runId });
    return 0;
  }
  if (!documents.length) return 0;

  let stored = 0;
  for (let i = 0; i < documents.length; i++) {
    const content = documents[i];
    const suffix = documents.length > 1 ? ` ${i + 1}` : "";
    const turnSuffix = turnNumber > 1 ? ` (turn ${turnNumber})` : "";
    try {
      await prisma.artifact.create({
        data: {
          runId,
          turnId,
          type: "html",
          content,
          mimeType: "text/html",
          sizeBytes: byteLength(content),
          label: `${model} — page${suffix}${turnSuffix}`,
          metadata: JSON.stringify({ role: "output", extractedFrom: "response" }),
        },
      });
      stored++;
    } catch (err) {
      devLog.error(logTag, `html artifact ${i + 1} failed to store`, err, { run: runId });
    }
  }

  if (stored) {
    devLog.info(logTag, `extracted ${stored} html page(s) from turn ${turnNumber}`, {
      run: runId,
    });
  }
  return stored;
}
