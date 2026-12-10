import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);

const device = option("device");
const app = option("app");
const out = path.resolve(option("out", "units/mobile"));
const runs = Number(option("runs", "5"));
const fixtures = option("fixtures", path.join(process.env.HOME, ".openchamber-nsh/fixtures/transcript"));
const serveSim = option("serve-sim", path.resolve(import.meta.dirname, "../../../mobile/node_modules/.bin/serve-sim"));
const only = option("only") ? new Set(option("only").split(",")) : null;
const duo = flag("duo");
if (!device || !app) {
  console.error("usage: run.mjs --device <udid> --app <OpenChamber.app> --out <dir>");
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const sh = (cmd, argv, options = {}) => execFileSync(cmd, argv, { encoding: "utf8", ...options });
const simctl = (...argv) => sh("xcrun", ["simctl", ...argv]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const bundleId = JSON.parse(readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../nsh.json"), "utf8")).id;
let commandFile;
const stderrFile = path.join(out, "app.stderr.log");
const results = { device, bundleId, startedAt: new Date().toISOString(), phases: {} };

const sim = (...argv) => sh(serveSim, [...argv, "-d", device]);
const tap = (x, y) => sim("tap", String(x), String(y));
const confirmSystemDialog = async () => {
  const confirm = await target(label => label === "Open" || label === "Allow");
  if (confirm) tap(...confirm);
};
async function target(matches) {
  const bridge = createRequire(import.meta.url)("../../../mobile/node_modules/serve-sim/dist/native/serve-sim-native.node");
  const roots = JSON.parse(await bridge.axDescribe(device));
  const screen = roots[0]?.frame;
  const pending = [...roots];
  while (pending.length) {
    const node = pending.shift();
    if (matches(node.AXLabel || "", node) && screen && node.frame.width > 0) {
      return [(node.frame.x + node.frame.width / 2) / screen.width, (node.frame.y + node.frame.height / 2) / screen.height];
    }
    pending.push(...(node.children ?? []));
  }
  return null;
}
const gesture = (json) => sim("gesture", JSON.stringify(json));
let hid;
let swipeFrame;
async function swipe(from, to, steps = 12, stepMs = 16) {
  const native = createRequire(import.meta.url)("../../../mobile/node_modules/serve-sim/dist/native/serve-sim-native.node");
  const frame = swipeFrame ??= JSON.parse(await native.axDescribe(device))[0].frame;
  hid ??= new native.SimHID(device, path.resolve(import.meta.dirname, "../../../mobile/node_modules/serve-sim/dist/simduo/serve-sim-duo-hid"));
  const touch = (type, x, y) => hid.touch(type, x, y, frame.width, frame.height, 0);
  await touch("begin", ...from);
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    await touch("move", from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t);
    await sleep(stepMs);
  }
  await touch("end", ...to);
}

function cpuSeconds(pid) {
  const text = sh("ps", ["-o", "time=", "-p", String(pid)]).trim();
  const parts = text.split(/[:-]/).map(Number);
  let seconds = 0;
  for (const part of parts) seconds = seconds * 60 + part;
  return seconds;
}
function footprintMb(pid) {
  try {
    const text = sh("footprint", ["-p", String(pid)], { stdio: ["ignore", "pipe", "ignore"] });
    const match = text.match(/phys_footprint:\s*([\d.]+)\s*([KMG]B)/) ?? text.match(/Footprint:\s*([\d.]+)\s*([KMG]B)/);
    if (!match) return null;
    const scale = { KB: 1 / 1024, MB: 1, GB: 1024 }[match[2]];
    return Number(match[1]) * scale;
  } catch {
    return null;
  }
}
function rssMb(pid) {
  return Number(sh("ps", ["-o", "rss=", "-p", String(pid)]).trim()) / 1024;
}
async function sampleCpu(pid, ms, interval = 1000) {
  const samples = [];
  let lastCpu = cpuSeconds(pid);
  const firstCpu = lastCpu;
  let lastAt = Date.now();
  const firstAt = lastAt;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await sleep(interval);
    const cpu = cpuSeconds(pid);
    const at = Date.now();
    samples.push(((cpu - lastCpu) / ((at - lastAt) / 1000)) * 100);
    lastCpu = cpu;
    lastAt = at;
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = (lastCpu - firstCpu) * 100000 / (lastAt - firstAt);
  return { mean: round(mean), median: round(sorted[Math.floor(sorted.length / 2)] ?? 0), max: round(sorted.at(-1) ?? 0), samples: samples.map(round) };
}
const round = (n) => Math.round(n * 10) / 10;

function marks() {
  if (!existsSync(stderrFile)) return [];
  return readFileSync(stderrFile, "utf8")
    .split("\n")
    .map((line) => line.match(/^\[oc-perf\] (\d+) (.*)$/))
    .filter(Boolean)
    .map((match) => ({ at: Number(match[1]), line: match[2] }));
}
async function waitMark(pattern, after, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const found = marks().find((mark) => mark.at >= after && pattern.test(mark.line));
    if (found) return found;
    await sleep(50);
  }
  return null;
}
async function command(text) {
  writeFileSync(commandFile, text);
  const end = Date.now() + 3000;
  while (existsSync(commandFile) && Date.now() < end) await sleep(50);
  if (existsSync(commandFile)) throw new Error("App did not acknowledge the command");
}
function shot(name) {
  const file = path.join(out, `${name}.png`);
  simctl("io", device, "screenshot", "--type=png", ...(duo ? ["--display=1"] : []), file);
  return path.basename(file);
}

function launch(extraEnv = {}) {
  rmSync(stderrFile, { force: true });
  const env = {
    ...process.env,
    SIMCTL_CHILD_OPENCHAMBER_NSH_MARKS: "1",
    SIMCTL_CHILD_OPENCHAMBER_NSH_SCROLL_LOG: "1",
    SIMCTL_CHILD_OPENCHAMBER_NSH_FIXTURES: fixtures,
    SIMCTL_CHILD_OPENCHAMBER_NSH_COMMAND: commandFile,
    ...Object.fromEntries(Object.entries(extraEnv).map(([key, value]) => [`SIMCTL_CHILD_${key}`, value])),
  };
  const started = Date.now();
  const text = sh("xcrun", ["simctl", "launch", "--terminate-running-process", `--stderr=${stderrFile}`, device, bundleId], { env });
  const pid = Number(text.trim().split(":").pop());
  return { pid, started };
}
function terminate() {
  try {
    simctl("terminate", device, bundleId);
  } catch {}
}
const want = (phase) => !only || only.has(phase);

async function main() {
  simctl("bootstatus", device, "-b");
  simctl("install", device, app);
  commandFile = path.join(simctl("get_app_container", device, bundleId, "data").trim(), "tmp", "mobile-gate-command");
  rmSync(commandFile, { force: true });

  if (want("start")) {
    const cold = [];
    for (let i = 0; i < runs; i += 1) {
      terminate();
      await sleep(1500);
      const { pid, started } = launch();
      const mounted = await waitMark(/^mounted/, 0);
      const layout = await waitMark(/^layout$/, 0);
      await sleep(1500);
      cold.push({ pid, mountedMs: mounted ? mounted.at - started : null, layoutMs: layout ? layout.at - started : null, footprintMb: footprintMb(pid), rssMb: round(rssMb(pid)) });
    }
    results.phases.start = cold;
    shot("01-start");
  }

  let { pid } = launch();
  if (!(await waitMark(/^layout$/, 0)) || !marks().some(mark => /^mounted rows=[1-9]/.test(mark.line))) throw new Error("Transcript did not mount with rows");
  await sleep(3000);

  if (want("idle")) {
    results.phases.idle = { cpu: await sampleCpu(pid, 10000), footprintMb: footprintMb(pid), rssMb: round(rssMb(pid)) };
  }
  const save = () => writeFileSync(path.join(out, "results.json"), JSON.stringify(results, null, 2));
  save();
  let helper;
  if (!only || ["scroll", "drawer", "keyboard", "gestures", "lan"].some(want)) {
    helper = spawn(serveSim, ["--no-preview", "-q", device], { stdio: ["ignore", "pipe", "inherit"] });
    process.once("exit", () => helper.kill());
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timed out starting simulator input")), 20000);
      helper.stdout.once("data", () => { clearTimeout(timeout); resolve(); });
      helper.once("error", reject);
      helper.once("exit", () => reject(new Error("Simulator input helper exited before startup")));
    });
    if (duo) sim("fold", "0");
  }

  if (want("scroll")) {
    const native = createRequire(import.meta.url)("../../../mobile/node_modules/serve-sim/dist/native/serve-sim-native.node");
    swipeFrame = JSON.parse(await native.axDescribe(device))[0].frame;
    const before = Date.now();
    const scrollRuns = [];
    const sampler = sampleCpu(pid, 10000, 500);
    const until = Date.now() + 9500;
    while (Date.now() < until) {
      await swipe([0.5, 0.35], [0.5, 0.75], 8, 12);
      await sleep(250);
      await swipe([0.5, 0.75], [0.5, 0.35], 8, 12);
      await sleep(250);
    }
    scrollRuns.push(await sampler);
    const positions = marks().filter(mark => mark.at >= before && mark.line.startsWith("scroll ")).map(mark => mark.line.split(" ")[2]);
    results.phases.scroll = { cpu: new Set(positions).size > 1 ? scrollRuns[0] : null, positions, footprintMb: footprintMb(pid) };
    shot("02-scrolled");
    await command("end");
    save();
  }

  if (want("stream")) {
    const before = Date.now();
    const beforeCpu = cpuSeconds(pid);
    await command("send");
    await sleep(2500);
    shot("03-streaming");
    const idle = await waitMark(/^idle$/, before, 60000);
    const busy = marks().find(mark => mark.at >= before && mark.line === "busy");
    const elapsed = Date.now() - before;
    results.phases.stream = { commandToIdleCpuPercent: busy && idle && busy.at < idle.at ? round((cpuSeconds(pid) - beforeCpu) * 100000 / elapsed) : null, footprintMb: footprintMb(pid), streamMs: busy && idle ? idle.at - busy.at : null };
    save();
  }

  if (want("drawer")) {
    const before = Date.now();
    await swipe([0.01, 0.5], [0.8, 0.5], 14, 16);
    const opened = await waitMark(/^drawer open/, before, 5000);
    await sleep(400);
    shot("04-drawer");
    results.phases.drawer = { edgeSwipeOpened: Boolean(opened), mark: opened?.line ?? null };
    const closeBefore = Date.now();
    await swipe([0.97, 0.5], [0.1, 0.5], 14, 16);
    const closed = await waitMark(/^drawer closed/, closeBefore, 5000);
    results.phases.drawer.edgeSwipeClosed = Boolean(closed);
    await command("drawer");
    await waitMark(/^drawer open/, closeBefore, 5000);
    await command("close");
    await sleep(500);
  }

  if (want("keyboard")) {
    const before = Date.now();
    await command("focus");
    const shown = await waitMark(/^keyboard [1-9]/, before, 5000);
    await sleep(600);
    shot("05-keyboard");
    sim("type", "Hello from NSH on iOS");
    await sleep(500);
    shot("06-typed");
    const hideBefore = Date.now();
    await command("blur");
    const hidden = await waitMark(/^keyboard 0$/, hideBefore, 5000);
    await sleep(500);
    results.phases.keyboard = {
      shownAfterMs: shown ? shown.at - before : null,
      height: shown ? Number(shown.line.split(" ")[1]) : null,
      hiddenAfterMs: hidden ? hidden.at - hideBefore : null,
    };
  }

  if (want("sheets")) {
    await command("model");
    await sleep(700);
    shot("07-model-sheet");
    await command("close");
    await sleep(500);
  }

  if (want("recording")) {
    const recorder = spawn("xcrun", ["simctl", "io", device, "recordVideo", "--codec=h264", path.join(out, "phone.mp4")], { stdio: "ignore" });
    const ended = new Promise(resolve => recorder.once("exit", resolve));
    try {
      await sleep(1200);
      for (const action of ["drawer", "close", "model", "close", "focus", "blur"]) {
        await command(action);
        await sleep(650);
      }
    } finally {
      recorder.kill("SIGINT");
      await ended;
    }
  }

  if (option("pairing-info")) {
    const { url, pairingLink } = JSON.parse(readFileSync(option("pairing-info"), "utf8"));
    await command("row 0");
    await sleep(700);
    const beforePull = marks().filter(mark => mark.line.startsWith("scroll ")).at(-1)?.line;
    await swipe([0.5, 0.3], [0.5, 0.7], 14, 16);
    await sleep(1000);
    results.phases.pull = { before: beforePull, after: marks().filter(mark => mark.line.startsWith("scroll ")).at(-1)?.line };
    shot("13-pull");
    await command("end");
    await sleep(600);
    const modelChip = await target(label => label.startsWith("Model:"));
    if (modelChip) {
      gesture({ type: "begin", x: modelChip[0], y: modelChip[1] });
      await sleep(800);
      gesture({ type: "end", x: modelChip[0], y: modelChip[1] });
      await sleep(450);
      results.phases.longPress = Boolean(await target(label => label.includes("1M context")));
      shot("09-long-press");
      await command("close");
    }
    const message = await target(label => label.includes("Що лишилось"));
    if (message) {
      gesture({ type: "begin", x: message[0], y: message[1] });
      await sleep(800);
      gesture({ type: "end", x: message[0], y: message[1] });
      await sleep(450);
      results.phases.selectionMenu = Boolean(await target(label => label === "Copy"));
      shot("10-selection");
    }
    try {
      sh("xcrun", ["simctl", "openurl", device, pairingLink], { stdio: "ignore" });
    } catch {
      throw new Error("Simulator could not open the pairing link");
    }
    const deadline = Date.now() + 20000;
    while (!marks().some(mark => /^connect sessions /.test(mark.line)) && Date.now() < deadline) {
      await confirmSystemDialog();
      await sleep(500);
    }
    results.phases.lan = marks().filter(mark => mark.line.startsWith("connect ")).map(mark => mark.line);
    shot("08-lan");
    if (!results.phases.lan.length) {
      await command(`pair ${pairingLink}`);
      await waitMark(/^connect sessions /, 0, 20000);
      results.phases.lanViaDriver = marks().filter(mark => mark.line.startsWith("connect ")).map(mark => mark.line);
      shot("11-lan-driver");
    }
    save();
    terminate();
    const coldQuery = new URLSearchParams({ v: "3", i: "expired", s: "expired", l: url });
    simctl("openurl", device, `openchamber://connect?${coldQuery}`);
    const until = Date.now() + 16000;
    while (Date.now() < until) {
      await confirmSystemDialog();
      if (await target(label => label.includes("pairing redeem"))) {
        results.phases.coldLink = true;
        break;
      }
      await sleep(500);
    }
    results.phases.coldLink ??= false;
    shot("12-cold-link");
  }

  results.marks = marks().map((mark) => mark.line).filter(line => !line.includes("://"));
  writeFileSync(path.join(out, "results.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results.phases, null, 2));
  terminate();
  helper?.kill();
  await hid?.close();
}

main().catch((error) => {
  console.error(error);
  terminate();
  process.exit(1);
});
