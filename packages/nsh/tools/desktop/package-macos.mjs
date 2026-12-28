import { existsSync } from "node:fs";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { changed, commit, installDependencies, newFolder, nsh, packagedTerminal, packaging, patchedCompiler, quick, run, serverPayload, sha256, step, timings } from "./packaging.mjs";
import { splitCode } from "./split-code.mjs";

const APP_ID = "dev.openchamber.nsh.testbuild";

const out = await newFolder("darwin", "package-macos.mjs");
const terminal = await packagedTerminal(process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin");
const compiler = await step("compiler", patchedCompiler);
await step("dependencies", installDependencies);
const payload = await step("server", serverPayload);
const built = await step("app", packageApp);

const work = await mkdtemp(join(dirname(out), ".nsh-package-"));
try {
  const app = join(work, basename(built));
  run("/usr/bin/ditto", [built, app]);
  await step("split", () => splitCode(app, packaging));
  await step("sign", () => {
    run(process.execPath, [join(nsh, "tools/desktop/stage-server.mjs"), "macos", app, payload]);
    run("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", app]);
    run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
  });
  const id = run("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", join(app, "Contents/Info.plist")], { capture: true }).trim();
  if (id !== APP_ID) throw new Error(`The app is ${id}, not ${APP_ID}`);
  const archive = join(work, "app.zip");
  await step("archive", () => run("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, archive]));
  const executable = run("/usr/bin/plutil", ["-extract", "CFBundleExecutable", "raw", join(app, "Contents/Info.plist")], { capture: true }).trim();
  await writeFile(join(work, "build.json"), `${JSON.stringify({
    commit,
    changed: Boolean(changed),
    quick,
    compiler,
    terminal,
    app: basename(app),
    executableSha256: await sha256(join(app, "Contents/MacOS", executable)),
    archiveSha256: await sha256(archive),
    seconds: timings,
  }, null, 2)}\n`);
  await rename(work, out);
} catch (error) {
  await rm(work, { recursive: true, force: true });
  throw error;
}
console.log(`Packaged ${commit.slice(0, 10)}: ${join(out, basename(built))}`);
console.log(Object.entries(timings).map(([name, seconds]) => `${name} ${seconds}s`).join(", "));

async function packageApp() {
  run(join(nsh, "scripts/nsh"), ["package", "--target", "macos", "."], { cwd: nsh, env: packaging });
  const folder = join(nsh, ".nsh/out");
  const manifest = JSON.parse(await readFile(join(nsh, "nsh.json"), "utf8"));
  const app = join(folder, `${manifest.name}.app`);
  if (!existsSync(app)) throw new Error(`nsh package left no ${app}`);
  return app;
}
