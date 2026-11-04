// Run a model's Python against the key inside a throwaway Docker container: no
// network, no mounts, read-only filesystem, an unprivileged user, and limits on
// memory, CPU, processes and time. The code and tests go in over stdin, so nothing
// from this machine is visible inside.

import { spawn, spawnSync } from "child_process";
import crypto from "crypto";
import { extractCode } from "./extract";
import type { PartVerdict, PythonPart } from "./types";

const IMAGE = "python:3.13-slim";
const CONTAINER_TIMEOUT_MS = 45000;

// The result line carries a random token passed on the command line, so text the
// answer prints cannot be mistaken for it. Each test gets a fresh namespace and its
// own alarm, so a loop or a crash in one test fails that test only.
const RUNNER = `
import contextlib, datetime, io, json, signal, sys
nonce = sys.argv[1]
job = json.loads(sys.stdin.read())
real_stdout = sys.stdout
class Timeout(BaseException):
    pass
def on_alarm(*_):
    raise Timeout()
signal.signal(signal.SIGALRM, on_alarm)
results = []
for test in job["tests"]:
    ns = {"__name__": "__answer__", "_dt": datetime, "__answer_source__": job["code"]}
    signal.setitimer(signal.ITIMER_REAL, 5)
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            exec(compile(job["code"], "answer.py", "exec"), ns)
            exec(compile(test, "test.py", "exec"), ns)
        results.append(None)
    except Timeout:
        results.append("timed out")
    except BaseException as e:
        results.append(f"{type(e).__name__}: {e}"[:200])
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
real_stdout.write("\\n" + nonce + json.dumps(results) + "\\n")
real_stdout.flush()
`;

export function assertDockerReady(): void {
  const r = spawnSync("docker", ["image", "inspect", IMAGE], { stdio: "ignore" });
  if (r.status !== 0) {
    throw new Error(`Docker image ${IMAGE} is not available. Start Docker Desktop, then run: docker pull ${IMAGE}`);
  }
}

function runInContainer(code: string, tests: string[]): Promise<{ results: (string | null)[] | null; error: string }> {
  const nonce = crypto.randomBytes(12).toString("hex");
  const name = `composite-${nonce}`;
  return new Promise((resolve) => {
    const child = spawn("docker", [
      "run", "--rm", "-i", "--name", name,
      "--network", "none",
      "--read-only",
      "--tmpfs", "/tmp:rw,size=16m,noexec",
      "--memory", "256m", "--memory-swap", "256m",
      "--cpus", "1",
      "--pids-limit", "64",
      "--cap-drop", "ALL",
      "--security-opt", "no-new-privileges",
      "--user", "65534:65534",
      IMAGE,
      "python", "-I", "-B", "-c", RUNNER, nonce,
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
      const line = out.split("\n").find((l) => l.startsWith(nonce));
      if (line) resolve({ results: JSON.parse(line.slice(nonce.length)), error: "" });
      else resolve({ results: null, error: err.trim().slice(0, 200) || "the container produced no result" });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({ code, tests }));
  });
}

export async function gradePython(part: PythonPart, response: string): Promise<PartVerdict> {
  const code = extractCode(response, "python", `def ${part.fn}`);
  if (!code) return { pass: false, reason: "empty answer" };
  const { results, error } = await runInContainer(code, part.tests);
  if (!results) return { pass: false, reason: `did not run: ${error}` };
  const failed = results.findIndex((r) => r !== null);
  if (failed === -1) return { pass: true, reason: "" };
  const count = results.filter((r) => r !== null).length;
  const first = part.tests[failed].split("\n").pop()!.slice(0, 90);
  return { pass: false, reason: `${count} of ${results.length} tests failed; first: ${first} (${results[failed]})` };
}
