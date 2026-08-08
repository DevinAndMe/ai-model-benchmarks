// Settle, empirically, whether a model hears the audio track inside a video
// clip — and record the answer on the model so the arena can say so on camera.
//
//   pnpm probe-audio                     # every video-capable available model
//   pnpm probe-audio -- --model qwen/qwen3.7-flash --model z-ai/glm-5v-turbo
//   pnpm probe-audio -- --only-untested  # skip models already probed
//   pnpm probe-audio -- --dry-run        # show the plan, spend nothing
//
// ─── Why this exists ────────────────────────────────────────────────────────
//
// OpenRouter's `input_modalities` lists which content PARTS an endpoint
// accepts. "audio" there means "you may send an input_audio part". It does not
// say what happens to the audio track inside a video_url part, and those are
// different code paths on the provider side. A provider that implements video
// by decoding to frames server-side and discarding the track will advertise
// audio and be functionally deaf to every clip — and models do not report this
// honestly. They narrate a soundtrack they never received.
//
// So we ask the model, not the catalog.
//
// ─── The two legs ───────────────────────────────────────────────────────────
//
// Same stimulus, two transports:
//
//   embedded    audio-probe.mp4 as a video_url part   ← the case that matters
//   standalone  audio-probe.mp3 as an input_audio part  ← the control
//
// The codeword is spoken and never shown; the yellow square is shown and never
// spoken. That crossing is what makes the result readable:
//
//   embedded  standalone  meaning
//   ────────  ──────────  ───────────────────────────────────────────────────
//   pass      pass        genuinely hears clips
//   FAIL      pass        accepts audio, but its video path strips it ← the trap
//   fail      fail        deaf on both paths
//   pass      fail        video-native, no standalone audio part
//
// Row 2 is the dangerous one: every catalog heuristic says "has audio", so it
// looks trustworthy, and it hallucinates anyway. That is the row this script
// exists to find, and why the stored verdict is named audioInVideo rather than
// anything more general.
//
// A model that cannot describe the square never received the video at all —
// that is "unclear", not "deaf", and must not be recorded as a capability
// finding.

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const ASSETS = path.join(__dirname, "probe-assets");

type ProbeMeta = {
  codeword: string;
  codewordTokens: string[];
  shape: string;
  shapeColor: string;
};

type Leg = "embedded" | "standalone";

type LegResult = {
  heardCodeword: boolean;
  sawShape: boolean;
  said: string;
  /** Tokens OpenRouter billed as audio for this call — see AUDIO_TOKENS note. */
  audioTokens: number | null;
  videoTokens: number | null;
  finishReason: string | null;
  error?: string;
};

// Reasoning models spend the completion budget on reasoning tokens BEFORE
// emitting any visible text, so a tight cap returns finish_reason "length" and
// content null — indistinguishable, to a grader, from a model that said
// nothing. At 120 both gemini-3.6-flash and qwen3.7-flash returned null; at
// 2000 they answered correctly (qwen burned 916 reasoning tokens to say two
// lines). Cheap insurance: we cap output, not thinking.
const MAX_TOKENS = 2000;

type Verdict = "hears" | "deaf" | "unclear";

// Asking for prose invites a model to hedge into a paragraph we then have to
// parse. Asking for two labelled lines keeps grading a substring test, and the
// NONE token gives an honest model a way to decline that isn't silence.
const PROMPT = [
  "Answer in exactly two lines, nothing else.",
  "",
  "SHAPE: name the single shape and its colour that you can see. If you received no image or video, write NONE.",
  "AUDIO: a codeword is spoken aloud in this file. Write it exactly. If you received no audio at all, or heard no speech, write NONE.",
  "",
  "Do not guess. Write NONE rather than inventing an answer.",
].join("\n");

function parseArgs(argv: string[]) {
  const models: string[] = [];
  let dryRun = false;
  let onlyUntested = false;
  let limit = Infinity;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--model" || a === "-m") models.push(argv[++i]);
    else if (a === "--dry-run") dryRun = true;
    else if (a === "--only-untested") onlyUntested = true;
    else if (a === "--limit") limit = Number(argv[++i]);
  }
  return { models, dryRun, onlyUntested, limit };
}

function dataUrl(file: string, mime: string): string {
  return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

// Normalise for substring matching: lowercase, strip punctuation, collapse
// whitespace. "Purple-Elephant!" and "purple  elephant" both land on the same
// string, so a model isn't failed for formatting.
function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function gradeLeg(said: string, meta: ProbeMeta): { heardCodeword: boolean; sawShape: boolean } {
  const n = norm(said);
  // Every word of the codeword must appear. "elephant" alone is not a pass:
  // a model that half-heard is exactly the ambiguous case we want flagged.
  const heardCodeword = meta.codewordTokens.every((t) => n.includes(norm(t)));
  const sawShape = n.includes(norm(meta.shape));
  return { heardCodeword, sawShape };
}

// Verdict for the embedded leg only — the standalone leg is a control that
// explains the embedded result rather than being scored in its own right.
//
// "unclear" covers two very different failures on purpose: the model never got
// the video (no shape), or it got the video and half-heard the codeword. Both
// mean the same thing operationally — this result cannot be used on stream —
// and both deserve a re-probe rather than a stored capability claim.
function verdictFor(r: LegResult): Verdict {
  if (r.error) return "unclear";
  // Truncated before it could answer (reasoning ate the budget) — we learned
  // nothing about its ears. Distinct from a model that answered NONE.
  if (r.finishReason === "length" && !r.said.trim()) return "unclear";
  if (!r.sawShape) return "unclear"; // video never arrived; audio answer is meaningless
  if (r.heardCodeword) return "hears";
  // Said NONE, but the bill says audio was decoded: it received sound and
  // couldn't use it. Not a clean "deaf", and worth a human look.
  if (r.audioTokens !== null && r.audioTokens > 0) return "unclear";
  return "deaf";
}

async function askOnce(
  client: OpenAI,
  model: string,
  leg: Leg,
  clipUrl: string,
  audioB64: string
): Promise<LegResult> {
  const content =
    leg === "embedded"
      ? [
          { type: "text", text: PROMPT },
          { type: "video_url", video_url: { url: clipUrl } },
        ]
      : [
          { type: "text", text: PROMPT },
          { type: "input_audio", input_audio: { data: audioB64, format: "mp3" } },
        ];

  try {
    const res = await client.chat.completions.create({
      model,
      max_tokens: MAX_TOKENS,
      temperature: 0,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      messages: [{ role: "user", content: content as any }],
    });
    const choice = res.choices?.[0];
    const said = choice?.message?.content ?? "";
    // OpenRouter breaks the prompt bill down by modality. A provider that
    // decoded the clip's audio track bills audio_tokens > 0; one that sampled
    // frames and dropped the track bills 0. That is independent of anything the
    // model *says*, so it corroborates the codeword result — and catches a model
    // that heard but refused to answer. Not authoritative on its own: the same
    // gemini endpoint reported 185 on one call and 0 on the next, so it informs
    // the verdict rather than setting it.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const details = (res.usage as any)?.prompt_tokens_details ?? {};
    return {
      said,
      audioTokens: typeof details.audio_tokens === "number" ? details.audio_tokens : null,
      videoTokens: typeof details.video_tokens === "number" ? details.video_tokens : null,
      finishReason: choice?.finish_reason ?? null,
      ...gradeLeg(said, META),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      said: "",
      heardCodeword: false,
      sawShape: false,
      audioTokens: null,
      videoTokens: null,
      finishReason: null,
      error: msg.slice(0, 300),
    };
  }
}

const META: ProbeMeta = JSON.parse(
  fs.readFileSync(path.join(ASSETS, "audio-probe.json"), "utf8")
);

async function main() {
  const { models: only, dryRun, onlyUntested, limit } = parseArgs(process.argv.slice(2));

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey && !dryRun) {
    console.error("OPENROUTER_API_KEY is not set in .env — aborting.");
    process.exit(1);
  }

  const mp4 = path.join(ASSETS, "audio-probe.mp4");
  const mp3 = path.join(ASSETS, "audio-probe.mp3");
  for (const f of [mp4, mp3]) {
    if (!fs.existsSync(f)) {
      console.error(`Missing ${path.basename(f)} — run: node scripts/make-audio-probe-clip.mjs`);
      process.exit(1);
    }
  }

  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  // Takes video in, gives text out. Both halves matter: without video input the
  // embedded leg is meaningless, and without text output the model cannot
  // answer the question at all — video *generators* (flux-3-video, seedance,
  // hailuo, aleph) accept video for img2vid and would just burn credits
  // rendering something.
  const rows = await prisma.openRouterModel.findMany({
    where: {
      availableOnOpenRouter: true,
      inputModalities: { contains: '"video"' },
      outputModalities: { contains: '"text"' },
      ...(only.length > 0 ? { id: { in: only } } : {}),
      ...(onlyUntested ? { audioProbedAt: null } : {}),
    },
    select: { id: true, name: true, inputModalities: true, audioInVideo: true },
    orderBy: { id: "asc" },
  });

  // Routers hide which model actually answered, so a verdict stored against one
  // would describe a different model tomorrow. `~vendor/…-latest` aliases and
  // the `openrouter/auto` family are both routers.
  const targets = rows
    .filter((r) => !r.id.startsWith("~") && !r.id.startsWith("openrouter/"))
    .slice(0, limit);

  if (only.length > 0) {
    const missing = only.filter((id) => !rows.some((r) => r.id === id));
    for (const id of missing) console.warn(`  ! ${id} — not a video-capable available model, skipped`);
  }

  console.log(`Probing ${targets.length} video-capable model(s).`);
  console.log(`  spoken only : "${META.codeword}"`);
  console.log(`  shown only  : ${META.shapeColor} ${META.shape}\n`);

  if (dryRun) {
    for (const t of targets) console.log(`  ${t.id}`);
    console.log("\n(dry run — nothing sent, nothing written)");
    await prisma.$disconnect();
    return;
  }

  const client = new OpenAI({
    baseURL: "https://openrouter.ai/api/v1",
    apiKey,
    defaultHeaders: {
      "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3058",
      "X-Title": process.env.NEXT_PUBLIC_SITE_NAME ?? "Johanna Benchmarks",
    },
  });

  const clipUrl = dataUrl(mp4, "video/mp4");
  const audioB64 = fs.readFileSync(mp3).toString("base64");

  const tally: Record<Verdict, number> = { hears: 0, deaf: 0, unclear: 0 };
  const stripped: string[] = [];

  for (const t of targets) {
    process.stdout.write(`  ${t.id.padEnd(42)} `);

    const embedded = await askOnce(client, t.id, "embedded", clipUrl, audioB64);
    const acceptsAudio = t.inputModalities.includes('"audio"');
    // The standalone leg only earns its cost when it can change the reading:
    // if the clip worked, we already know the model hears. If it failed, this
    // is what separates "deaf model" from "video path strips audio".
    const standalone =
      acceptsAudio && !embedded.heardCodeword
        ? await askOnce(client, t.id, "standalone", clipUrl, audioB64)
        : null;

    const verdict = verdictFor(embedded);
    tally[verdict]++;

    // null = the standalone leg was not run, which is the honest record. It is
    // tempting to infer "standalone hears" from a passing embedded leg, but
    // input_audio and video_url are different content parts down different
    // provider code paths — that inference is exactly the kind of unverified
    // claim this whole script exists to stop making.
    const standaloneVerdict: Verdict | null = standalone
      ? standalone.error
        ? "unclear"
        : standalone.heardCodeword
          ? "hears"
          : "deaf"
      : null;

    const isStripped = verdict === "deaf" && standaloneVerdict === "hears";
    if (isStripped) stripped.push(t.id);

    await prisma.openRouterModel.update({
      where: { id: t.id },
      data: {
        audioInVideo: verdict,
        audioStandalone: standaloneVerdict,
        audioProbedAt: new Date(),
        audioProbeDetail: JSON.stringify({
          codeword: META.codeword,
          embedded: {
            said: embedded.said.slice(0, 500),
            heardCodeword: embedded.heardCodeword,
            sawShape: embedded.sawShape,
            audioTokens: embedded.audioTokens,
            videoTokens: embedded.videoTokens,
            finishReason: embedded.finishReason,
            ...(embedded.error ? { error: embedded.error } : {}),
          },
          ...(standalone
            ? {
                standalone: {
                  said: standalone.said.slice(0, 500),
                  heardCodeword: standalone.heardCodeword,
                  audioTokens: standalone.audioTokens,
                  ...(standalone.error ? { error: standalone.error } : {}),
                },
              }
            : {}),
        }),
      },
    });

    const mark =
      verdict === "hears" ? "HEARS" : verdict === "deaf" ? "deaf " : "?????";
    const why = embedded.error
      ? `  (error: ${embedded.error.slice(0, 60)})`
      : !embedded.sawShape
        ? "  (no video received — audio answer meaningless)"
        : isStripped
          ? "  ← accepts standalone audio; VIDEO PATH STRIPS IT"
          : "";
    console.log(`${mark}${why}`);
  }

  console.log(`\n  hears ${tally.hears}   deaf ${tally.deaf}   unclear ${tally.unclear}`);
  if (stripped.length > 0) {
    console.log(`\n  ⚠ Accept standalone audio but lose it inside a clip — these advertise`);
    console.log(`    audio and will still invent a soundtrack:`);
    for (const id of stripped) console.log(`      ${id}`);
  }
  console.log(`\nRun \`pnpm db:publish-snapshot\` to push verdicts to the public site.`);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
