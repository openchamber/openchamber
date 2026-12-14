import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const [hostPath, expectedSha, appPath, output] = process.argv.slice(2);
if (!hostPath || !/^[a-f0-9]{64}$/.test(expectedSha ?? "") || !appPath || !output) {
  throw new Error("usage: bun measure-stream.mjs <linux-host> <sha256> <nsh-package> <new-output-dir>");
}
const hashHost = async () => {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(hostPath)) hash.update(chunk);
  const sha = hash.digest("hex");
  if (sha !== expectedSha) throw new Error(`Host checksum mismatch: ${sha}`);
  return sha;
};
const shaBefore = await hashHost();
fs.mkdirSync(output);
const log = (record) => fs.appendFileSync(path.join(output, "result.jsonl"), `${JSON.stringify(record)}\n`);
log({ shaBefore });

const fixtures = path.resolve(output, "fixture");
fs.mkdirSync(fixtures);
const sessionID = "parity-stream";
const messageID = "answer";
const partID = "code";
const opening = "```ts\n";
const deltas = Array.from({ length: 240 }, (_, i) => `const line${i + 1} = ${i + 1};\n`);
deltas.push("```\n\nstream parity finished");
const eventAt = (t, type, properties) => ({ t, event: { type, properties: { sessionID, ...properties } } });
const replay = [
  eventAt(0, "session.status", { status: { type: "busy" } }),
  ...deltas.map((delta, i) => eventAt(70 * (i + 1), "message.part.delta", { messageID, partID, field: "text", delta })),
  eventAt(70 * (deltas.length + 1), "session.idle", {}),
];
fs.writeFileSync(path.join(fixtures, "session.json"), JSON.stringify({
  session: { id: sessionID, title: "Code stream", directory: "/parity" },
  messages: [{
    info: { id: messageID, sessionID, role: "assistant", time: { created: 1 } },
    parts: [{ id: partID, sessionID, messageID, type: "text", text: opening, time: { start: 1 } }],
  }],
}));
fs.writeFileSync(path.join(fixtures, "stream.jsonl"), `${replay.map((entry) => JSON.stringify(entry)).join("\n")}\n`);

const theme = fs.readFileSync(path.join(appPath, "theme/themes/openchamber.theme.json"), "utf8");
const capabilities = fs.readFileSync(path.join(appPath, ".nsh/layout-dump/capabilities.json"), "utf8");
const source = Buffer.from(`import {setup} from "nsh:rt";\nsetup("{}", ${JSON.stringify(theme)});\n${
  fs.readFileSync(new URL("./stream-probe.js", import.meta.url), "utf8")
}`);
const clockTicks = Number((await Bun.$`getconf CLK_TCK`.quiet()).text().trim());
if (!Number.isInteger(clockTicks) || clockTicks <= 0) throw new Error("Could not read Linux CLK_TCK");

const ready = Promise.withResolvers();
const pending = new Map();
let socket;
let sequence = 0;
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request, runtime) {
    if (runtime.upgrade(request)) return;
    return new Response(null, { status: 404 });
  },
  websocket: {
    message(ws, raw) {
      const message = JSON.parse(raw);
      if (message.type === "hello") {
        socket = ws;
        const send = (value) => ws.send(JSON.stringify(value));
        send({ type: "hello", protocol: message.protocol, session: 1, test: true });
        send({ type: "test_setup", trace: false, storage: [], environment: {
          host_params: { fixtures }, locale: "en-US", languages: ["en-US"],
        } });
        send({ type: "bundle", version: 1, format: "source", app_id: "dev.openchamber.nsh", capabilities });
        ws.send(source);
        ready.resolve();
      } else if (message.type === "step_done") {
        pending.get(message.id)?.resolve(message.outcome);
      } else if (message.type === "log") {
        fs.appendFileSync(path.join(output, "console.jsonl"), `${JSON.stringify(message)}\n`);
      }
    },
    close() {
      for (const waiter of pending.values()) waiter.reject(new Error("GTK host disconnected"));
    },
  },
});
const host = Bun.spawn([hostPath, "--dev-server", `ws://127.0.0.1:${server.port}/ws`, "--data-dir",
  path.resolve(output, "host-data"), "--background", "--window-size", "900x720"], {
  env: { ...Bun.env, NSH_DEV_APP_DIR: appPath },
  stdout: Bun.file(path.join(output, "host.stdout.log")),
  stderr: Bun.file(path.join(output, "host.stderr.log")),
});
async function withDeadline(promise, ms, description) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out: ${description}`)), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}
async function step(name, parameters) {
  const id = ++sequence;
  const waiter = Promise.withResolvers();
  pending.set(id, waiter);
  try {
    socket.send(JSON.stringify({ type: "step", id, step: { step: name, ...parameters } }));
    const outcome = await withDeadline(waiter.promise, (parameters.timeout_ms ?? 12000) + 2000, name);
    if (outcome.outcome !== "done") throw new Error(`${name}: ${outcome.message}`);
    return outcome.value;
  } finally {
    pending.delete(id);
  }
}
const waitFor = (selector, timeout_ms) => step("wait_for", { selector, timeout_ms, gone: false });
function cpuTicks() {
  const stat = fs.readFileSync(`/proc/${host.pid}/stat`, "utf8");
  const fields = stat.slice(stat.lastIndexOf(")") + 2).trim().split(/\s+/);
  return Number(fields[11]) + Number(fields[12]);
}

async function capture(name) {
  const png = Buffer.from(await step("screenshot", {}), "base64");
  if (!png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    throw new Error(`Missing frame for ${name}`);
  }
  fs.writeFileSync(path.join(output, `${name}.png`), png);
}

async function measure(phase, work) {
  const before = cpuTicks();
  const start = performance.now();
  await work();
  const wallSeconds = (performance.now() - start) / 1000;
  const cpuSeconds = (cpuTicks() - before) / clockTicks;
  if (!Number.isFinite(cpuSeconds) || cpuSeconds < 0) throw new Error(`Invalid CPU counters for ${phase}`);
  return { phase, cpuSeconds, wallSeconds, oneCorePct: 100 * cpuSeconds / wallSeconds };
}

async function idle(phase) {
  await Bun.sleep(1000);
  log(await measure(phase, () => Bun.sleep(5000)));
}

try {
  await withDeadline(Promise.race([ready.promise, host.exited.then((exit) => {
    throw new Error(`GTK host exited: ${exit}`);
  })]), 15000, "host handshake");
  await step("ready", { timeout_ms: 12000 });
  await waitFor("id:probe-start", 10000);
  await waitFor("text:Start code stream", 10000);
  await capture("visible-start");
  await idle("idle-before");
  const sample = await measure("stream", async () => {
    await step("press", { selector: "id:probe-start" });
    await waitFor("text:Replay complete", 30000);
    await waitFor("text:stream parity finished", 2000);
  });
  if (sample.wallSeconds < 16) throw new Error("Invalid replay duration");
  await capture("visible-final");
  log({ ...sample, lines: 240, deltas: deltas.length });
  await idle("idle-after");
} catch (error) {
  log({ error: String(error) });
  throw error;
} finally {
  host.kill();
  await host.exited;
  server.stop(true);
  log({ shaAfter: await hashHost() });
}
