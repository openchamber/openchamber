import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const nsh = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export async function splitCode(app, env = process.env) {
  const manifest = JSON.parse(await readFile(join(nsh, "nsh.json"), "utf8"));
  if (!manifest.macos?.splitJavaScript) return 0;
  const resources = join(app, "Contents/Resources/nsh");
  await mkdir(join(nsh, ".nsh"), { recursive: true });
  const built = await mkdtemp(join(nsh, ".nsh/split-"));
  try {
    const result = spawnSync(join(nsh, "scripts/nsh"), ["build", manifest.entry, "--release", "--split", "-o", built], { cwd: nsh, env, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`nsh build --split ended with ${result.status ?? result.signal}`);
    const files = (await readdir(built)).filter((file) => file.endsWith(".nshc") && file !== "bundle.nshc").sort();
    if (files.length === 0) throw new Error("nsh build --split made no chunks");
    const codes = await Promise.all(files.map((file) => readFile(join(built, file))));
    await writeFile(join(resources, "chunks.nshc"), Buffer.concat(codes));
    await cp(join(built, "bundle.nshc"), join(resources, "bundle.nshc"));
    const about = join(resources, "app.json");
    const info = JSON.parse(await readFile(about, "utf8"));
    info.storedChunks = files.map((file, at) => [file.replace(/\.nshc$/, ".js"), codes[at].length]);
    await writeFile(about, JSON.stringify(info));
    return files.length;
  } finally {
    await rm(built, { recursive: true, force: true });
  }
}
