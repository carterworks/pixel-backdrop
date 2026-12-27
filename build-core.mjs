import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = mkdtempSync(join(tmpdir(), "pixel-backdrop-"));
try {
  const wasm = join(out, "core.wasm");
  execFileSync(
    "blood",
    ["build", "backdrop", "--emit", "cdylib", "--target", "wasm32-unknown-unknown", "--lto", "full", "--opt", "2", "-o", wasm],
    { stdio: "inherit" },
  );
  // Inlined, so a page or bundler needs no loader, no second request and no `await`.
  writeFileSync(
    "src/lib/wasm.ts",
    `export const WASM: string =\n  "${readFileSync(wasm, "base64")}";\n`,
  );
} finally {
  rmSync(out, { recursive: true });
}
