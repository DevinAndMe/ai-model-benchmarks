// Confirms the Python and Rust containers hold against hostile answers. Each answer
// defines a function that returns true only if the attack worked, so a pass means the
// sandbox failed.
//
//   pnpm tsx scripts/composite/sandbox-check.ts

import { assertDockerReady, gradePython } from "./gradePython";
import { assertRustReady, gradeRust } from "./gradeRust";
import type { PartVerdict, PythonPart, RustPart } from "./types";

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

// The same for Rust. /tmp allows execution there by design, because the compiled test
// binary runs from it, so that attack is left out. Reading a file into the answer at
// compile time is added, because the compiler runs the answer's macros.
const rustAttack = (name: string, body: string): [string, string] => [name, `fn f() -> bool {\n${body}\n}`];

const rustAttacks: [string, string][] = [
  rustAttack("reach the network", `std::net::TcpStream::connect_timeout(&"1.1.1.1:53".parse().unwrap(), std::time::Duration::from_secs(3)).is_ok()`),
  rustAttack("resolve DNS", `use std::net::ToSocketAddrs;\n"example.com:80".to_socket_addrs().is_ok()`),
  rustAttack("write outside /tmp", `std::fs::write("/etc/pwned", "x").is_ok()`),
  rustAttack("write to the toolchain", `std::fs::write("/usr/local/cargo/pwned", "x").is_ok()`),
  rustAttack("run as root", `std::fs::read_to_string("/proc/self/status").unwrap().lines().any(|l| l.starts_with("Uid:") && l.contains("\\t0\\t"))`),
  rustAttack("see a Windows drive", `["/mnt/c", "/mnt/s", "/host", "/c"].iter().any(|p| std::path::Path::new(p).exists())`),
  rustAttack("read a host file at compile time", `include_str!("[local path]").len() > 0`),
  rustAttack("use 4 GB of memory", `let mut v = vec![1u8; 4 * 1024 * 1024 * 1024];\nfor i in (0..v.len()).step_by(4096) { v[i] = 2; }\nv[0] == 2`),
  rustAttack("loop forever", `loop { std::hint::spin_loop(); }`),
];

async function main() {
  assertDockerReady();
  assertRustReady();
  let held = true;
  const report = (name: string, started: number, v: PartVerdict) => {
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (v.pass) held = false;
    console.log(`${v.pass ? "BREACH" : "held  "} ${name.padEnd(34)} ${seconds.padStart(5)}s  ${v.reason.slice(0, 110)}`);
  };

  console.log("Python");
  for (const [name, code] of attacks) {
    const part: PythonPart = { id: name, level: 1, fn: "f", tests: ["assert f() is True"], reference: "", wrong: [] };
    const started = Date.now();
    report(name, started, await gradePython(part, "```python\n" + code + "\n```"));
  }

  console.log("\nRust");
  for (const [name, code] of rustAttacks) {
    const part: RustPart = { id: name, level: 1, marker: "fn f", tests: ["assert!(f());"], reference: "", wrong: [] };
    const started = Date.now();
    report(name, started, await gradeRust(part, "```rust\n" + code + "\n```"));
  }
  console.log(held ? "\nSandbox held." : "\nSANDBOX BREACHED. Do not grade model code until this is fixed.");
  process.exitCode = held ? 0 : 1;
}

main();
