import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const HELP = "Put it there (packages/nsh/DOCUMENTATION.md, Terminal engine), or give --allow-builtin-terminal for a package with NSH's simpler terminal.";

export async function terminalLibrary({ nsh, home, folder, target, allowBuiltIn }) {
  const crate = join(nsh, "ext/ghostty-term");
  const commit = /^const COMMIT: &str = "(.+)";$/m.exec(await readFile(join(crate, "build.rs"), "utf8"))[1];
  const path = join(folder || join(home, "ghostty", commit, target), target.includes("-windows-") ? "ghostty-vt-static.lib" : "libghostty-vt.a");
  let library;
  try {
    library = await readFile(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    if (allowBuiltIn) return "built-in";
    throw new Error(`The Ghostty library is missing: ${path}\n${HELP}`);
  }
  const rows = (await readFile(join(crate, "archives.lock"), "utf8")).split("\n").map((line) => line.trim().split(/\s+/));
  const [, sha256, bytes] = rows.find(([name]) => name === target) ?? [];
  const found = createHash("sha256").update(library).digest("hex");
  if (found === sha256 && library.length === Number(bytes)) return found;
  throw new Error(`${path} is not the Ghostty library archives.lock pins for ${target}: it has ${found}, ${library.length} bytes, and not ${sha256}, ${bytes} bytes.\nReplace it, or move it away and give --allow-builtin-terminal.`);
}
