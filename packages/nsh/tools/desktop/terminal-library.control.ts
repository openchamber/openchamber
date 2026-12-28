import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { terminalLibrary } from "./terminal-library.mjs";

const TARGETS = [["aarch64-apple-darwin", "libghostty-vt.a"], ["x86_64-pc-windows-msvc", "ghostty-vt-static.lib"]];
const LIBRARY = "library";
const real = resolve(import.meta.dir, "../..");
const made: string[] = [];
afterEach(() => { for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true }); });

function place(target: string, name: string, text?: string) {
  const root = mkdtempSync(join(tmpdir(), "terminal library "));
  made.push(root);
  const nsh = join(root, "nsh"), home = join(root, "home"), crate = join(nsh, "ext/ghostty-term");
  mkdirSync(crate, { recursive: true });
  writeFileSync(join(crate, "build.rs"), readFileSync(join(real, "ext/ghostty-term/build.rs")));
  writeFileSync(join(crate, "archives.lock"), `# target sha256 bytes\n${target} ${createHash("sha256").update(LIBRARY).digest("hex")} ${LIBRARY.length}\n`);
  const path = join(home, "ghostty/83fb95624b04", target, name);
  if (text !== undefined) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return { nsh, home, target, path };
}

for (const [target, name] of TARGETS) {
  test(`${target}: only the pinned library passes, and only a missing one can be allowed`, async () => {
    const pinned = place(target, name, LIBRARY);
    expect(await terminalLibrary(pinned)).toBe(createHash("sha256").update(LIBRARY).digest("hex"));
    expect(await terminalLibrary({ ...pinned, home: "/nowhere", folder: dirname(pinned.path) })).toHaveLength(64);

    const missing = place(target, name);
    await expect(terminalLibrary(missing)).rejects.toThrow(`missing: ${missing.path}`);
    expect(await terminalLibrary({ ...missing, allowBuiltIn: true })).toBe("built-in");

    const wrong = place(target, name, "another");
    await expect(terminalLibrary(wrong)).rejects.toThrow("is not the Ghostty library");
    await expect(terminalLibrary({ ...wrong, allowBuiltIn: true })).rejects.toThrow("is not the Ghostty library");
  });
}
