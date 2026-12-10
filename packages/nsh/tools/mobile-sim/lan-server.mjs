import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const infoFile = process.argv[2];
if (!infoFile) throw new Error("Pass a new private handoff file path");
const host = execFileSync("ipconfig", ["getifaddr", "en0"], { encoding: "utf8" }).trim();
const reservation = net.createServer();
await new Promise((resolve, reject) => reservation.once("error", reject).listen(0, host, resolve));
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));
const url = `http://${host}:${port}`;
const password = randomBytes(32).toString("hex");
const home = mkdtempSync(path.join(os.tmpdir(), "nsh-mobile-lan-"));
const cwd = path.resolve(import.meta.dirname, "../../../web");
const binary = process.env.OPENCODE_BINARY || execFileSync("which", ["opencode"], { encoding: "utf8" }).trim();
let ownsHandoff = false;
const child = spawn("bun", ["server/index.js", "--port", String(port)], {
  cwd, stdio: ["ignore", "ignore", "inherit"],
  env: {
    PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: path.join(home, "config"),
    XDG_DATA_HOME: path.join(home, "data"), XDG_STATE_HOME: path.join(home, "state"),
    XDG_CACHE_HOME: path.join(home, "cache"), OPENCHAMBER_DATA_DIR: path.join(home, "oc"),
    OPENCHAMBER_HOST: host, OPENCHAMBER_LAN_URL: url, OPENCHAMBER_RELAY_HOST: "off",
    OPENCHAMBER_UI_PASSWORD: password, OPENCODE_BINARY: binary, OPENCODE_DISABLE_MODELS_FETCH: "1",
  },
});
const stopped = new Promise(resolve => child.once("exit", resolve));
const stop = () => child.kill("SIGTERM");
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
try {
  let online = false;
  for (let i = 0; i < 120 && child.exitCode === null && !child.signalCode; i++) {
    if ((await fetch(`${url}/health`).catch(() => null))?.ok) { online = true; break; }
    await delay(500);
  }
  if (!online) throw new Error("Isolated server did not start");
  const anonymous = await fetch(`${url}/api/session`);
  if (anonymous.status !== 401) throw new Error(`Anonymous session list returned ${anonymous.status}`);
  const login = await fetch(`${url}/auth/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
  const cookie = login.headers.getSetCookie().map(line => line.split(";")[0]).join("; ");
  if (!login.ok || !cookie) throw new Error(`Password sign-in failed: ${login.status}`);
  const response = await fetch(`${url}/api/client-auth/pairing/sessions`, {
    method: "POST", headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ allowedClientKinds: ["mobile"], includeRelay: false, serverUrl: url }),
  });
  if (!response.ok) throw new Error(`Pairing creation failed: ${response.status}`);
  const { pairing } = await response.json();
  if (!pairing?.id || !pairing.secret) throw new Error("Server returned no pairing");
  const query = new URLSearchParams({ v: "3", i: pairing.id, s: pairing.secret, l: url });
  writeFileSync(infoFile, JSON.stringify({ url, pairingLink: `openchamber://connect?${query}` }), { mode: 0o600, flag: "wx" });
  ownsHandoff = true;
  console.log("Fixture ready; anonymous listing denied");
  await stopped;
} finally {
  stop();
  await stopped;
  if (ownsHandoff) rmSync(infoFile, { force: true });
  rmSync(home, { recursive: true, force: true });
}
