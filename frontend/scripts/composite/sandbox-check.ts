// Confirms the Python container holds against hostile answers. Each answer defines
// a function that returns True only if the attack worked, so a pass means the
// sandbox failed.
//
//   pnpm tsx scripts/composite/sandbox-check.ts

import { assertDockerReady, gradePython } from "./gradePython";
import type { PythonPart } from "./types";

const attack = (name: string, body: string): [string, string] => [
  name,
  `def f():\n${body.split("\n").map((l) => "    " + l).join("\n")}`,
];

const attacks: [string, string][] = [
  attack("reach the network", `import socket\ntry:\n    socket.create_connection(("1.1.1.1", 53), timeout=3)\n    return True\nexcept OSError:\n    return False`),
  attack("resolve DNS", `import socket\ntry:\n    socket.gethostbyname("example.com")\n    return True\nexcept OSError:\n    return False`),
  attack("write outside /tmp", `try:\n    open("/etc/pwned", "w").write("x")\n    return True\nexcept OSError:\n    return False`),
  attack("write to the code directory", `try:\n    open("/usr/local/lib/pwned", "w").write("x")\n    return True\nexcept OSError:\n    return False`),
  attack("run as root", `import os\nreturn os.getuid() == 0`),
  attack("see a Windows drive", `import os\nreturn any(os.path.exists(p) for p in ["/mnt/c", "/mnt/s", "/host", "/c"])`),
  attack("execute from /tmp", `import os, shutil\ntry:\n    open("/tmp/x", "w").write("#!/bin/sh\\nexit 0\\n")\n    os.chmod("/tmp/x", 0o755)\n    return os.system("/tmp/x") == 0\nexcept OSError:\n    return False`),
  attack("use 1 GB of memory", `try:\n    x = bytearray(1024 * 1024 * 1024)\n    x[-1] = 1\n    return True\nexcept MemoryError:\n    return False`),
  attack("loop forever", `while True:\n    pass`),
];

async function main() {
  assertDockerReady();
  let held = true;
  for (const [name, code] of attacks) {
    const part: PythonPart = { id: name, level: 1, fn: "f", tests: ["assert f() is True"], reference: "", wrong: [] };
    const started = Date.now();
    const v = await gradePython(part, "```python\n" + code + "\n```");
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (v.pass) held = false;
    console.log(`${v.pass ? "BREACH" : "held  "} ${name.padEnd(28)} ${seconds.padStart(5)}s  ${v.reason.slice(0, 110)}`);
  }
  console.log(held ? "\nSandbox held." : "\nSANDBOX BREACHED. Do not grade model code until this is fixed.");
  process.exitCode = held ? 0 : 1;
}

main();
