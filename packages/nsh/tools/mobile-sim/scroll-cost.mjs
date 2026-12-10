import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const [device, output] = process.argv.slice(2);
if (!device || !output) throw new Error("Pass a dedicated shutdown simulator UDID and output directory");
const pkg = path.resolve(import.meta.dirname, "../..");
const simPackage = path.resolve(pkg, "../mobile/node_modules/serve-sim/dist");
const native = createRequire(import.meta.url)(path.join(simPackage, "native/serve-sim-native.node"));
const sim = (...args) => execFileSync("xcrun", ["simctl", ...args], { encoding: "utf8" }).trim();
const round = n => Math.round(n * 10) / 10;
const bundle = "dev.openchamber.nsh";
const stderr = path.resolve(output, "app.stderr.log");
const trials = [];
let hid, helper, pid, frame, commandFile, instrumented = true;

function cpu() {
  const time = execFileSync("ps", ["-o", "time=", "-p", String(pid)], { encoding: "utf8" });
  return time.trim().split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}
function scrollMarks() {
  const log = existsSync(stderr) ? readFileSync(stderr, "utf8") : "";
  return [...log.matchAll(/^\[oc-perf\] (\d+) scroll (\d+) (-?\d+)/gm)]
    .map(([, at, travel, offset]) => ({ at: Number(at), travel: Number(travel), offset: Number(offset) }));
}
async function stroke(index, mode) {
  if (mode.includes("ax")) await native.axDescribe(device);
  const up = index % 2 === 1;
  if (mode.includes("touch") || mode.includes("scroll")) {
    const transcript = mode.includes("scroll");
    const from = transcript ? [0.5, up ? 0.75 : 0.35] : [up ? 0.85 : 0.15, 0.1];
    const to = transcript ? [0.5, up ? 0.35 : 0.75] : [up ? 0.15 : 0.85, 0.1];
    const touch = (phase, x, y) => hid.touch(phase, x, y, frame.width, frame.height, 0);
    await touch("begin", ...from);
    for (let i = 1; i <= 8; i++) {
      await touch("move", from[0] + (to[0]-from[0])*i/8, from[1] + (to[1]-from[1])*i/8);
      await delay(12);
    }
    await touch("end", ...to);
  }
}
async function trial(mode, logging, profile = false) {
  if (instrumented) writeFileSync(commandFile, "end");
  await delay(1000);
  for (let i = 0; i < 4; i++) { await stroke(i, "scroll"); await delay(350); }
  await delay(650);
  const last = scrollMarks().at(-1);
  const startCpu = cpu(), start = Date.now();
  const sampler = profile ? spawn("sample", [String(pid), "6", "3", "-file", path.join(output, "scroll.sample.txt")], { stdio: "ignore" }) : null;
  const sampled = sampler && new Promise(resolve => sampler.once("exit", resolve));
  for (let i = 0; i < 16; i++) {
    await stroke(i, mode);
    await delay(Math.max(0, start + (i + 1) * 500 - Date.now()));
  }
  const seconds = (Date.now() - start)/1000, usedCpu = cpu() - startCpu;
  const marks = scrollMarks().filter(m => m.at >= start);
  const distance = logging ? (marks.at(-1)?.travel ?? last.travel) - last.travel : null;
  trials.push({ mode, logging, instrumented, profile, seconds: round(seconds), strokes: mode === "idle" || mode === "ax" ? 0 : 16,
    cpuSeconds: Number(usedCpu.toFixed(2)), cpuPercent: round(usedCpu*100/seconds), observedPoints: distance,
    pointsPerSecond: distance === null ? null : round(distance/seconds), marks: marks.length });
  writeFileSync(path.join(output, "trials.json"), JSON.stringify(trials, null, 2));
  if (sampled) await sampled;
}
async function launch(logging, enableMarks = true) {
  instrumented = enableMarks;
  const env = { ...process.env, SIMCTL_CHILD_OPENCHAMBER_NSH_MARKS: enableMarks ? "1" : "0",
    SIMCTL_CHILD_OPENCHAMBER_NSH_SCROLL_LOG: logging ? "1" : "0",
    SIMCTL_CHILD_OPENCHAMBER_NSH_FIXTURES: path.join(os.homedir(), ".openchamber-nsh/fixtures/transcript") };
  if (enableMarks) env.SIMCTL_CHILD_OPENCHAMBER_NSH_COMMAND = commandFile;
  rmSync(stderr, { force: true });
  const response = execFileSync("xcrun", ["simctl", "launch", "--terminate-running-process", `--stderr=${stderr}`, device, bundle], { env, encoding: "utf8" });
  pid = Number(response.trim().split(":").at(-1));
  await delay(3000);
  if (enableMarks) {
    const until = Date.now() + 20000;
    while (Date.now() < until) {
      if (existsSync(stderr) && readFileSync(stderr, "utf8").includes("mounted rows=800")) return;
      await delay(150);
    }
    throw new Error("Full fixture did not mount");
  }
}
mkdirSync(output, { recursive: true });
sim("boot", device);
try {
  sim("bootstatus", device, "-b");
  sim("install", device, path.join(pkg, ".nsh/out/OpenChamber.app"));
  commandFile = path.join(sim("get_app_container", device, bundle, "data"), "tmp", "scroll-cost-command");
  helper = spawn("node", [path.join(simPackage, "serve-sim.js"), "--no-preview", "-q", device], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve, reject) => {
    helper.stdout.once("data", resolve);
    helper.once("exit", () => reject(new Error("Input helper exited")));
  });
  await launch(true);
  frame = JSON.parse(await native.axDescribe(device))[0].frame;
  hid = new native.SimHID(device, path.join(simPackage, "simduo/serve-sim-duo-hid"));
  for (const mode of ["idle", "scroll-ax", "scroll", "ax", "touch", "scroll", "scroll-ax"]) await trial(mode, true);
  await launch(false);
  for (const mode of ["scroll", "scroll-ax", "scroll"]) await trial(mode, false);
  await launch(false, false);
  sim("io", device, "screenshot", path.join(output, "clean-before.png"));
  await stroke(0, "scroll");
  await delay(350);
  sim("io", device, "screenshot", path.join(output, "clean-scrolled.png"));
  await stroke(1, "scroll");
  await trial("scroll", false);
  await trial("scroll", false, true);
} finally {
  helper?.kill();
  await hid?.close();
  sim("shutdown", device);
}
