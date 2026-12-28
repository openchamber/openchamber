import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { archived, changed, commit, installDependencies, move, newFolder, nsh, packagedTerminal, patchedCompiler, quick, run, script, serverPayload, sha256, step, timings } from "./packaging.mjs";

const out = await newFolder("win32", "package-windows.mjs");
const terminal = await packagedTerminal(process.arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc");
const compiler = await step("compiler", patchedCompiler);
await step("dependencies", installDependencies);
const payload = await step("server", serverPayload);

const { name, schemes } = JSON.parse(await readFile(join(nsh, "nsh.json"), "utf8"));
const work = await mkdtemp(join(dirname(out), ".nsh-package-"));
try {
  await step("app", () => script("nsh", ["package", "--target", "windows", "-o", join(work, "native").replaceAll("\\", "/")]));
  const app = join(work, name);
  await move(join(work, "native", name), app);
  await rm(join(work, "native"), { recursive: true, force: true });
  if (!existsSync(join(app, `${name}.exe`))) throw new Error(`nsh package left no ${name}.exe`);
  await step("stage", async () => {
    run(process.execPath, [join(nsh, "tools/desktop/stage-server.mjs"), "windows", app, payload]);
    const about = join(app, "nsh/app.json");
    const info = JSON.parse(await readFile(about, "utf8"));
    if (schemes && !info.schemes) await writeFile(about, JSON.stringify({ ...info, schemes }));
  });
  const archive = join(work, "app.zip");
  if (archived) await step("archive", () => run(join(process.env.SystemRoot, "System32/tar.exe"), [...(quick ? ["--options", "zip:compression-level=1"] : []), "-a", "-cf", archive, "-C", work, "--", name]));
  await writeFile(join(work, "build.json"), `${JSON.stringify({
    commit,
    changed: Boolean(changed),
    quick,
    compiler,
    terminal,
    app: name,
    executableSha256: await sha256(join(app, `${name}.exe`)),
    archiveSha256: archived ? await sha256(archive) : null,
    seconds: timings,
  }, null, 2)}\n`);
  await move(work, out);
} catch (error) {
  await rm(work, { recursive: true, force: true, maxRetries: 10 });
  throw error;
}
console.log(`Packaged ${commit.slice(0, 10)}: ${join(out, name)}`);
console.log(Object.entries(timings).map(([step, seconds]) => `${step} ${seconds}s`).join(", "));
