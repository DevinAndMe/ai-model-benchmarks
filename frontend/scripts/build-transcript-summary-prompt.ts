// Write the prompt file for one `summarize-transcript-*` challenge: the shared
// summarizing instructions wrapped around one cleaned YouTube transcript.
//
//   pnpm build-transcript-summary-prompt -- \
//     --json [local path] \
//     --md   [local path] \
//     --words 800 --slug summarize-transcript-age-of-scorpius
//     [--extra "Write it in a very conversational tone ..."]   # one more bullet
//
// Both inputs come from cleanup_copied_pasted_yt_transcript.py (run it with
// --md) in [local path]
// the <videoId>.json gives title, channel and length, and the -clean.md gives
// the body, with chapter headings and the captions rejoined into paragraphs.
//
// Writes challenge-defs/prompts/<slug>.md. Then add the entry to
// challenge-defs/real-life-challenges.json and run create-challenges. Every
// transcript gets the same instructions, so the only thing that differs
// between two of these challenges is the video and the target length.

import fs from "node:fs";
import path from "node:path";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const jsonPath = arg("json");
const mdPath = arg("md");
const words = Number(arg("words"));
const slug = arg("slug");
// One more instruction bullet for this transcript only (a tone, a focus).
// Omitted, the prompt is the shared one, byte for byte.
const extra = arg("extra");
if (!jsonPath || !mdPath || !words || !slug) {
  console.error("usage: --json <videoId>.json --md <name>-clean.md --words N --slug summarize-transcript-... [--extra \"one more instruction\"]");
  process.exit(1);
}

const cache = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as {
  url: string;
  transcript: { start: number }[];
  metadata?: { videoTitle?: string; channel?: string };
};
const last = cache.transcript.at(-1)?.start ?? 0;
const h = Math.floor(last / 3600);
const m = Math.floor((last % 3600) / 60);
const s = last % 60;
const length = h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;

// Drop the md's own "# Title" and "Source:" lines; the <video> block carries them.
const body = fs
  .readFileSync(mdPath, "utf8")
  .replace(/\r\n/g, "\n") // Python on Windows writes CRLF
  .replace(/^# .*\n+/, "")
  .replace(/^Source: .*\n+/, "")
  .trim();

// YouTube's auto-captions mask profanity and slurs as "[ __ ]". Explained only
// when the transcript has any, so the other prompts stay byte-identical.
const masked = body.includes("[ __ ]")
  ? ` \`[ __ ]\` marks a word YouTube's captions filtered out.`
  : "";

// A video without chapters is one block of paragraphs; don't promise headings.
const chaptered = /^## /m.test(body)
  ? "It is split into the video's own chapters, each with its start time in parentheses. "
  : "";

const prompt = `Summarize the YouTube video transcript below for someone deciding whether to watch the video.

- Length: about ${words} words.
- Plain prose. Use a list only where the video itself is a list.
- Cover the main argument or storyline, and the points, examples and conclusions the video spends the most time on, in the order the video presents them.
- Use only what the transcript says. Do not add facts from outside it.
${extra ? `- ${extra}
` : ""}
The transcript was copied from YouTube's transcript panel. ${chaptered}The captions may contain transcription errors.${masked}

<video>
Title: ${cache.metadata?.videoTitle ?? ""}
Channel: ${cache.metadata?.channel ?? ""}
Length: ${length}
URL: ${cache.url}
</video>

<transcript>
${body}
</transcript>

Summarize the transcript above in about ${words} words, following the instructions at the top.
`;

const out = path.join(__dirname, "..", "challenge-defs", "prompts", `${slug}.md`);
fs.writeFileSync(out, prompt, "utf8");
console.log(`${out}\n  ${prompt.split(/\s+/).length} words, ${prompt.length} chars, video ${length}`);
