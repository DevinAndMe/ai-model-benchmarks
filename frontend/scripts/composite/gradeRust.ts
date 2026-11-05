// Compile a model's Rust with the key's tests and run them inside a throwaway Docker
// container: no network, no mounts, read-only filesystem, an unprivileged user, and
// limits on memory, CPU, processes and time. Unlike the Python container, /tmp allows
// execution here, because the compiled test binary has to run from somewhere.
//
// The compiler is part of the grade: an answer that does not borrow-check fails.

import { spawn, spawnSync } from "child_process";
import crypto from "crypto";
import { extractCode } from "./extract";
import type { PartVerdict, RustPart } from "./types";

const IMAGE = "rust:1.99.1-slim";
const CONTAINER_TIMEOUT_MS = 120000;
const TEST_MODULE = "__key_tests";

export function assertRustReady(): void {
  const r = spawnSync("docker", ["image", "inspect", IMAGE], { stdio: "ignore" });
  if (r.status !== 0) {
    throw new Error(`Docker image ${IMAGE} is not available. Start Docker Desktop, then run: docker pull ${IMAGE}`);
  }
}

function buildSource(code: string, tests: string[]): string {
  const fns = tests.map((body, i) => `    #[test]\n    fn t${i}() {\n${body}\n    }`).join("\n");
  return `${code}\n\n#[cfg(test)]\nmod ${TEST_MODULE} {\n    use super::*;\n${fns}\n}\n`;
}

// The status line carries a random token, so text the answer prints cannot pass as it.
function shellScript(nonce: string): string {
  return [
    "cat > /tmp/a.rs",
    "if ! timeout 60 rustc --edition 2024 --test -A warnings -C debuginfo=0 -o /tmp/t /tmp/a.rs 2>/tmp/err; then",
    `  echo "${nonce} compile"`,
    "  cat /tmp/err",
    "  exit 0",
    "fi",
    `timeout 15 /tmp/t --test-threads=1 ${TEST_MODULE}:: 2>&1`,
    "code=$?",
    // A test killed mid-run leaves its line unfinished, so start the status on a new one.
    "echo",
    `echo "${nonce} ran $code"`,
  ].join("\n");
}

type ContainerResult =
  | { kind: "compile"; message: string }
  | { kind: "ran"; output: string; exitCode: number }
  | { kind: "error"; message: string };

function runInContainer(source: string): Promise<ContainerResult> {
  const nonce = crypto.randomBytes(12).toString("hex");
  const name = `composite-${nonce}`;
  return new Promise((resolve) => {
    const child = spawn("docker", [
      "run", "--rm", "-i", "--name", name,
      "--network", "none",
      "--read-only",
      "--tmpfs", "/tmp:rw,size=256m,exec",
      "--memory", "1g", "--memory-swap", "1g",
      "--cpus", "2",
      "--pids-limit", "128",
      "--cap-drop", "ALL",
      "--security-opt", "no-new-privileges",
      "--user", "65534:65534",
      "-e", "TMPDIR=/tmp",
      IMAGE,
      "sh", "-c", shellScript(nonce),
    ]);
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => {
      spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
    }, CONTAINER_TIMEOUT_MS);
    child.on("close", () => {
      clearTimeout(timer);
      const lines = out.split("\n");
      const at = lines.findIndex((l) => l.startsWith(nonce));
      if (at < 0) {
        resolve({ kind: "error", message: err.trim().slice(0, 200) || "the container produced no result (killed or out of memory)" });
        return;
      }
      const [, what, code] = lines[at].trim().split(" ");
      if (what === "compile") resolve({ kind: "compile", message: lines.slice(at + 1).join("\n") });
      else resolve({ kind: "ran", output: lines.slice(0, at).join("\n"), exitCode: Number(code) });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(source);
  });
}

export async function gradeRust(part: RustPart, response: string): Promise<PartVerdict> {
  const code = extractCode(response, "rust", part.marker);
  if (!code) return { pass: false, reason: "empty answer" };
  for (const word of part.mustUse ?? []) {
    if (!code.includes(word)) return { pass: false, reason: `does not use ${word}` };
  }

  const result = await runInContainer(buildSource(code, part.tests));
  if (result.kind === "error") return { pass: false, reason: `did not run: ${result.message}` };
  if (result.kind === "compile") {
    const first = result.message.split("\n").find((l) => l.startsWith("error")) ?? "compile error";
    return { pass: false, reason: `does not compile: ${first.slice(0, 160)}` };
  }

  // Every test has to report in, so an answer that exits the process early cannot pass.
  const passed = part.tests.filter((_, i) => result.output.includes(`test ${TEST_MODULE}::t${i} ... ok`)).length;
  if (result.exitCode === 0 && passed === part.tests.length) return { pass: true, reason: "" };
  if (result.exitCode === 124) return { pass: false, reason: "tests timed out" };
  const failed = part.tests.findIndex((_, i) => !result.output.includes(`test ${TEST_MODULE}::t${i} ... ok`));
  const line = part.tests[failed]?.trim().split("\n")[0].slice(0, 90) ?? "";
  return { pass: false, reason: `${part.tests.length - passed} of ${part.tests.length} tests failed; first: ${line}` };
}
