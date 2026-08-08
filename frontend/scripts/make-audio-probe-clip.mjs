// Build the stimulus used by `pnpm probe-audio` (scripts/probe-audio.ts).
//
//   node scripts/make-audio-probe-clip.mjs
//
// Produces three files in scripts/probe-assets/ :
//   audio-probe.mp4   6s clip — static visual + spoken codeword  (video_url probe)
//   audio-probe.mp3   the same audio, on its own                 (input_audio probe)
//   audio-probe.json  the expected answers, so grading can't drift from the clip
//
// Design notes, because each choice is load-bearing:
//
//   * The codeword is spoken ONLY. Nothing in the frames encodes it — no text,
//     no letters, nothing. If a model returns it, the audio track reached it.
//     There is no other channel it could have come from.
//   * The codeword is a two-word concrete phrase ("purple elephant") rather
//     than a tone or a nonce string. A tone invites "I hear a beep" from a model
//     that heard nothing (the 1kHz probe in the arena doc hit exactly that), and
//     an invented nonce gets mangled by TTS and mis-transcribed. A common phrase
//     survives synthesis and transcription intact but is still unguessable: a
//     silent model has no reason to say "elephant" about a yellow square.
//   * The visual is a CONTROL, not decoration. A model that cannot describe the
//     yellow square never received the video at all, so its audio answer is
//     meaningless rather than informative — that's a third outcome ("no video"),
//     not a deaf verdict, and the probe has to be able to tell them apart.
//   * The assets are committed. The verdicts stored per model are only
//     comparable if every model met the identical stimulus, including models
//     probed months apart, so regenerating on the fly would be wrong even though
//     ffmpeg is right here.
//
// Requires: ffmpeg on PATH, and Windows SAPI for TTS (PowerShell).

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, "probe-assets");

// Spoken, never shown. Said twice — one dropped word shouldn't fail a model
// that is genuinely hearing.
const CODEWORD = "purple elephant";
const SPOKEN = `The secret codeword is ${CODEWORD}. Again, the secret codeword is ${CODEWORD}.`;

// Shown, never spoken. The inverse control.
const SHAPE = "square";
const SHAPE_COLOR = "yellow";
const BG_COLOR = "0x0B1A3A"; // dark navy
const FG_COLOR = "0xF2C230"; // amber/yellow

// Tail padding after the speech ends. The clip length is derived from the
// synthesised audio rather than fixed: a fixed length plus ffmpeg's -shortest
// silently truncates the speech to the video, which cost the second reading of
// the codeword the first time this ran. Worse, it truncates only the EMBEDDED
// leg — the standalone mp3 keeps the full audio — so the two legs would no
// longer be the same stimulus and a clipped model would look like a model whose
// video path strips audio. The whole probe turns on that distinction.
const TAIL_PAD_SEC = 0.6;

function run(cmd, args) {
  return execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
}

function durationOf(file) {
  const out = run("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    file,
  ]);
  const d = parseFloat(out.trim());
  if (!Number.isFinite(d) || d <= 0) throw new Error(`Could not read duration of ${file}`);
  return d;
}

fs.mkdirSync(outDir, { recursive: true });

const wavPath = path.join(outDir, "_tts.wav");
const mp3Path = path.join(outDir, "audio-probe.mp3");
const mp4Path = path.join(outDir, "audio-probe.mp4");
const metaPath = path.join(outDir, "audio-probe.json");

// 1. Speak the codeword to a wav via SAPI. Rate is slowed one notch: default
//    SAPI pacing clips the first syllable after a leading silence on some voices.
console.log("Synthesising speech...");
const ps = `
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.Rate = -1
$s.SetOutputToWaveFile('${wavPath.replace(/\\/g, "\\\\")}')
$s.Speak('${SPOKEN.replace(/'/g, "''")}')
$s.Dispose()
`;
run("powershell", ["-NoProfile", "-Command", ps]);
if (!fs.existsSync(wavPath)) throw new Error("TTS produced no wav");

// 2. Standalone audio for the input_audio leg. mp3 because that is the format
//    every audio-capable provider on OpenRouter accepts (see mediaInput.ts).
console.log("Encoding standalone mp3...");
run("ffmpeg", ["-y", "-i", wavPath, "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-q:a", "5", mp3Path]);

// 3. The clip: solid navy, one centred amber square, codeword on the audio
//    track. Deliberately no motion — motion would give a frame-sampling model
//    something to narrate and muddy the visual control.
const speechSec = durationOf(wavPath);
const clipSec = +(speechSec + TAIL_PAD_SEC).toFixed(2);
console.log(`Rendering clip (speech ${speechSec.toFixed(2)}s → clip ${clipSec}s)...`);
run("ffmpeg", [
  "-y",
  "-f", "lavfi",
  "-i", `color=c=${BG_COLOR}:s=640x360:d=${clipSec}:r=15`,
  "-i", wavPath,
  "-filter_complex",
  // Centred 160x160 square: x=(640-160)/2=240, y=(360-160)/2=100
  `[0:v]drawbox=x=240:y=100:w=160:h=160:color=${FG_COLOR}:t=fill[v]`,
  "-map", "[v]",
  "-map", "1:a",
  "-c:v", "libx264",
  "-pix_fmt", "yuv420p",
  "-preset", "veryfast",
  "-c:a", "aac",
  "-b:a", "64k",
  // No -shortest: the video is the longer stream by TAIL_PAD_SEC, so letting
  // the mux run to the longest input is what guarantees the speech survives
  // whole. The trailing silence is harmless.
  mp4Path,
]);

fs.rmSync(wavPath, { force: true });

// 4. Freeze what a correct answer looks like next to the media that produced it.
fs.writeFileSync(
  metaPath,
  JSON.stringify(
    {
      codeword: CODEWORD,
      codewordTokens: CODEWORD.split(" "),
      shape: SHAPE,
      shapeColor: SHAPE_COLOR,
      spoken: SPOKEN,
      speechSec: +speechSec.toFixed(2),
      durationSec: clipSec,
      generatedAt: new Date().toISOString(),
      note:
        "Codeword is audio-only; shape is video-only. Neither appears in the other channel.",
    },
    null,
    2
  ) + "\n",
  "utf8"
);

const kb = (p) => `${(fs.statSync(p).size / 1024).toFixed(1)} KB`;
console.log(`\n  ${path.relative(here, mp4Path)}  ${kb(mp4Path)}`);
console.log(`  ${path.relative(here, mp3Path)}  ${kb(mp3Path)}`);
console.log(`  ${path.relative(here, metaPath)}`);
console.log(`\n  spoken : "${SPOKEN}"`);
console.log(`  shown  : ${SHAPE_COLOR} ${SHAPE} on navy`);
