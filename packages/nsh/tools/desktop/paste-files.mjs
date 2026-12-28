import { spawnSync } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const field = (element) => element.role === "AXTextArea" && !/search/i.test(element.label ?? "");

async function clipboard(app, ...words) {
  if (process.platform === "win32") return app.ask({ do: "clipboard", words });
  const ran = spawnSync("/usr/bin/osascript", ["-l", "JavaScript", join(import.meta.dirname, "clipboard.js"), ...words], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (ran.status !== 0) throw new Error(`The clipboard script failed: ${ran.stderr.trim()}`);
  return ran.stdout.trim();
}

async function copyFiles(app, files) {
  await clipboard(app, "files", ...files);
  const kept = Number(await clipboard(app, "count"));
  if (kept !== files.length) throw new Error(`The clipboard kept ${kept} of ${files.length} files`);
}

export async function pasteFiles(app, out) {
  const saved = join(out, "clipboard.json");
  await writeFile(saved, await clipboard(app, "save"), { mode: 0o600 });
  try {
    const picture = join(out, "pasted picture.jpg");
    const note = join(out, "pasted-note.txt");
    await app.picture(picture);
    await writeFile(note, "A pasted note");
    await app.click(await app.find(field, { what: "The composer" }));
    await copyFiles(app, [picture, note]);
    await app.key("v", ["cmd"]);
    const holds = (text) => (element) => field(element) && element.value === text;
    await app.find(holds("[pasted picture.jpg] [pasted-note.txt]"), { what: "The two pasted files in the composer" });
    await app.key("h");
    await app.key("i");
    await app.find(holds("[pasted picture.jpg] [pasted-note.txt]hi"), { what: "The text typed after the pasted files" });
    await app.picture(join(out, "pasted-files.jpg"));
    await app.key("a", ["cmd"]);
    await app.picture(join(out, "pasted-files-selected.jpg"));
    await app.key("Backspace");
    await app.find((element) => field(element) && !element.value, { what: "The empty composer" });
  } finally {
    await clipboard(app, "restore", saved);
    await rm(saved, { force: true });
  }
}
