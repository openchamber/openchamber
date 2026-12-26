import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, request as forward } from "node:http";
import { connect, createServer as createListener } from "node:net";
import { userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { text } from "node:stream/consumers";

import { DrivenApp, pause, says, stopAll } from "./drive.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
if (!option("--app") || !option("--out")) {
  console.error("Usage: node ssh-switch.mjs --app <OpenChamber NSH Test.app> --out <new folder> [--keys-stdin]\nMoves the running app to a server behind SSH and back. The server is a copy of the app with a password, the SSH server is a process of its own with a key of its own, and a proxy between them counts cookies and sign-ins. --keys-stdin takes what seed-profile.mjs takes; without it no message is sent.");
  process.exit(2);
}
process.umask(0o077);
const out = resolve(option("--out"));
await mkdir(out);
const keys = args.includes("--keys-stdin") ? await text(process.stdin) : null;
const password = randomBytes(12).toString("hex");
const MACHINE = "ssh-test";
const IMAGE = { first: "/api/version?counted-image=first", second: "/api/version?counted-image=second" };
const local = join(out, "local"), far = join(out, "far"), keyFolder = join(out, "ssh");
const store = join(local, "home/Library/Application Support/dev.openchamber.nsh.testbuild");
const proxies = [];
const verdicts = [];
const composer = (element) => element.role === "AXTextArea" && element.label?.startsWith("Plan, build, or ask");
const passwordField = (element) => /TextField$/.test(element.role ?? "") && !/search/i.test(element.label ?? "");
const words = (element) => element.value ?? element.label ?? "";
const chatOf = (name) => `${name} Short question`;
const savedHosts = async () => JSON.parse(await readFile(join(store, "desktop-hosts.json"), "utf8")).hosts;
let app;
let farApp;
let sshd;

try {
  const server = { port: 0 };
  const counted = await proxy(server);
  await seed(far, "Remote", { desktopUiPassword: password });
  await writeFile(join(far, "profile/Sample project/README.md"), `# Remote project\n\n![Counted image](http://127.0.0.1:${counted.port}${IMAGE.first})\n`);
  farApp = await launch(far, "app");
  await farApp.find((element) => says(element, chatOf("Remote")), { timeout: 60_000, what: "The chats of the far server" });
  server.port = JSON.parse(await readFile(join(far, "profile/settings.json"), "utf8")).desktopLocalPort;
  const command = await startSsh();
  await seed(local, "First");
  await mkdir(store, { recursive: true });
  await saveMachine(command, counted.port);
  app = await launch(local, "app");
  await path("the first server", () => shows("First", "Remote"));
  await path("connect and sign in", async () => {
    await choose("ssh");
    await app.click(await app.find(passwordField, { timeout: 70_000, what: "The sign-in" }));
    await app.ask({ do: "type", text: password });
    await app.key("Return");
    await shows("Remote", "First");
    if (tunnels().length !== 1) throw new Error(`The app runs ${tunnels().length} ssh processes, not 1`);
  });
  await path("a message there", async () => {
    await app.click(await app.find((element) => element.role === "AXButton" && element.label === chatOf("Remote"), { what: "The chat of the SSH server" }));
    const field = await app.find(composer, { what: "The composer" });
    if (!keys) return;
    await app.click(field);
    await app.ask({ do: "type", text: "Reply with only the word papaya" });
    await app.key("Return");
    await app.find((element) => element.role === "AXStaticText" && /^\W*papaya\W*$/i.test(words(element)), { timeout: 90_000, what: "The answer" });
  });
  await path("an image", async () => {
    await app.click(await app.find((element) => element.role === "AXCheckBox" && element.label === "Files", { what: "The Files button" }));
    await app.click(await app.find((element) => words(element) === "README.md", { what: "README.md" }));
    await until(async () => counted.met.images >= 2, () => `The app asked for the image ${counted.met.images} times, not twice with the redirect`);
  });
  await path("local and back", async () => {
    await choose("local");
    await shows("First", "Remote");
    await choose("ssh");
    await shows("Remote", "First");
  });
  for (const round of [1, 2]) await path(`ssh killed, its port free, ${round}`, () => comesBack(counted.met));
  for (const round of [1, 2]) {
    await path(`ssh killed, ${round}`, () => killTunnel(round === 1 ? 45_000 : 12_000));
    await path(`chosen again, ${round}`, async () => {
      await choose("local");
      await shows("First", "Remote");
      await choose("ssh");
      await shows("Remote", "First");
    });
  }
  await path("another command asks for the sign-in", async () => {
    await choose("local");
    await shows("First", "Remote");
    await restart("changed", () => saveMachine(command.replace(" -p ", " -o ServerAliveInterval=30 -p "), counted.port));
    const before = { ...counted.met };
    await choose("ssh");
    await app.find(passwordField, { timeout: 70_000, what: "The sign-in after the command changed" });
    await pause(8000);
    if ((await app.elements()).some((element) => says(element, chatOf("Remote")))) throw new Error("The chats of the SSH server show without a sign-in");
    if (counted.met.requests === before.requests) throw new Error("The server was not asked at all");
    if (counted.met.withSecret !== before.withSecret) throw new Error(`${counted.met.withSecret - before.withSecret} requests carried a sign-in`);
  });
  await path("a deleted machine is refused", async () => {
    await restart("deleted", () => saveMachine(null));
    const entry = (await savedHosts()).find((host) => host.id.endsWith(MACHINE));
    if (!entry) throw new Error("desktop-hosts.json has no entry of the machine");
    const port = Number(new URL(entry.url ?? entry.apiUrl).port);
    if (!port) throw new Error("The entry of the machine has no port");
    const stranger = await proxy(null, port);
    await choose("ssh");
    const message = "This SSH machine is missing from the list of SSH machines";
    await app.find((element) => says(element, message), { what: `"${message}"` });
    await pause(8000);
    await stranger.close();
    if (stranger.met.requests) throw new Error(`The port of the deleted machine got ${stranger.met.requests} requests`);
    if (tunnels().length) throw new Error("The app started ssh for the deleted machine");
  });
  await path("an old saved address loses its token", async () => {
    const token = `oc_client_${"0123456789abcdef".repeat(4)}`;
    const old = await proxy(server);
    await restart("old", async () => {
      const file = join(store, "desktop-hosts.json");
      const saved = JSON.parse(await readFile(file, "utf8"));
      saved.hosts.push({ id: "old", label: "Old server", url: `http://127.0.0.1:${old.port}`, clientToken: token });
      await writeFile(file, JSON.stringify(saved));
    });
    await choose("old");
    await app.find((element) => says(element, "Unlock OpenChamber"), { timeout: 30_000, what: "The sign-in of the old server" });
    await pause(6000);
    if (!old.met.requests) throw new Error("The old server was not asked at all");
    if (old.met.withSecret) throw new Error(`${old.met.withSecret} requests carried a sign-in`);
  });
  await path("no cookie in any request", async () => {
    const all = proxies.map(({ met }) => met);
    console.log(`     ${all.map((met) => met.requests).join(" + ")} requests, ${counted.met.images} for an image`);
    const cookies = all.flatMap((met) => met.cookies);
    if (cookies.length) throw new Error(`${cookies.length} requests carried a cookie: ${[...new Set(cookies)].slice(0, 6).join(", ")}`);
  });
  await path("nothing secret in the logs", async () => {
    const hidden = [password, ...(await savedHosts()).map((host) => host.clientToken).filter(Boolean)];
    const found = spawnSync("/usr/bin/grep", ["-rlF", ...hidden.flatMap((secret) => ["-e", secret]), "--include=*.log", out], { encoding: "utf8" });
    if (found.stdout.trim()) throw new Error(`A password or a token is in ${found.stdout.trim()}`);
    if (found.status !== 1) throw new Error(`The logs could not be searched: ${found.stderr.trim()}`);
  });
} catch (error) {
  verdicts.push({ name: "preparation", error: error.message });
  console.log(`FAIL preparation: ${error.message}`);
} finally {
  for (const root of [local, far]) await stopAll(bundleOf(root)).catch((error) => console.error(error.message));
  sshd?.kill();
  for (const each of proxies) await each.close();
}
const failed = verdicts.filter((verdict) => verdict.error);
await writeFile(join(out, "verdict.json"), `${JSON.stringify({ passed: failed.length === 0, model: Boolean(keys), paths: verdicts }, null, 2)}\n`);
console.log(`${verdicts.length - failed.length} of ${verdicts.length} paths passed${keys ? "" : ", no message was sent"}`);
process.exitCode = failed.length === 0 ? 0 : 1;

function bundleOf(root) {
  return join(root, "OpenChamber NSH Test.app");
}

async function seed(root, name, settings = {}) {
  await mkdir(root);
  const profile = join(root, "profile");
  const copied = spawnSync("/bin/cp", ["-cR", resolve(option("--app")), bundleOf(root)], { encoding: "utf8" });
  if (copied.status !== 0) throw new Error(`The app was not copied: ${copied.stderr.trim()}`);
  const seeded = spawnSync(process.execPath, [join(here, "seed-profile.mjs"), "--app", bundleOf(root), "--profile", profile, "--named", name, ...(keys ? ["--keys-stdin"] : [])], { input: keys ?? "", encoding: "utf8" });
  if (seeded.status !== 0) throw new Error(`The profile ${name} was not made: ${seeded.stderr.trim().split("\n").at(-1)}`);
  const file = join(profile, "settings.json");
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), ...settings }));
}

function launch(root, name) {
  return DrivenApp.launch({ app: bundleOf(root), home: join(root, "home"), profile: join(root, "profile"), folder: join(root, `drive-${name}`), log: join(root, `${name}.log`) });
}

async function restart(name, change) {
  await app.quit();
  await change();
  app = await launch(local, name);
  await app.find((element) => says(element, chatOf("First")), { timeout: 60_000, what: "The chats of the first server after a restart" });
}

async function startSsh() {
  await mkdir(keyFolder);
  const file = (name) => join(keyFolder, name);
  for (const name of ["host", "key"]) {
    const made = spawnSync("/usr/bin/ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "nsh-ssh-switch", "-f", file(name)], { encoding: "utf8" });
    if (made.status !== 0) throw new Error(`No SSH key: ${made.stderr.trim()}`);
  }
  await writeFile(file("allowed"), `restrict,port-forwarding ${await readFile(file("key.pub"), "utf8")}`);
  const port = await freePort();
  await writeFile(file("config"), [
    "ListenAddress 127.0.0.1", `Port ${port}`, `HostKey "${file("host")}"`, `AuthorizedKeysFile "${file("allowed")}"`,
    "PidFile none", "UsePAM no", "StrictModes no", "PasswordAuthentication no", "KbdInteractiveAuthentication no", "",
  ].join("\n"));
  sshd = spawn("/usr/sbin/sshd", ["-D", "-f", file("config")], { stdio: "ignore" });
  await until(() => new Promise((done) => {
    const socket = connect(port, "127.0.0.1", () => { socket.destroy(); done(true); });
    socket.on("error", () => done(false));
  }), () => "The SSH server did not start");
  return ["ssh", "-F", "/dev/null", "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none", "-i", file("key"), "-o", `UserKnownHostsFile=${file("known_hosts")}`,
    "-o", "GlobalKnownHostsFile=/dev/null", "-o", "StrictHostKeyChecking=accept-new", "-p", port, `${userInfo().username}@127.0.0.1`].join(" ");
}

function saveMachine(sshCommand, port) {
  const machine = { id: MACHINE, nickname: "SSH server", sshCommand, connectionTimeoutSec: 60, remoteOpenchamber: { mode: "external", preferredPort: port }, localForward: { bindHost: "127.0.0.1" } };
  return writeFile(join(store, "desktop-ssh.json"), JSON.stringify({ instances: sshCommand ? [machine] : [] }));
}

async function proxy(server, port = 0) {
  const met = { requests: 0, withSecret: 0, streams: 0, images: 0, cookies: [] };
  const note = (request) => {
    const place = request.url.split("?")[0];
    met.requests += 1;
    if (request.headers.authorization || request.headers.cookie || /token|password/i.test(request.url)) met.withSecret += 1;
    if (request.headers.authorization && place === "/api/event") met.streams += 1;
    if (request.headers.cookie) met.cookies.push(place);
    if (Object.values(IMAGE).includes(request.url)) met.images += 1;
  };
  const cookie = "nsh_counted=1; Path=/";
  const listener = createServer((request, response) => {
    note(request);
    if (!server) {
      response.writeHead(200, { "content-type": "application/json", "set-cookie": cookie }).end("{}");
      return;
    }
    if (request.url === IMAGE.first) {
      response.writeHead(302, { location: IMAGE.second, "set-cookie": cookie }).end();
      return;
    }
    if (request.url === IMAGE.second) {
      response.writeHead(200, { "content-type": "image/svg+xml", "set-cookie": cookie }).end('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="teal"/></svg>');
      return;
    }
    const onward = forward({ host: "127.0.0.1", port: server.port, method: request.method, path: request.url, headers: request.headers }, (answer) => {
      response.writeHead(answer.statusCode, { ...answer.headers, "set-cookie": [...(answer.headers["set-cookie"] ?? []), cookie] });
      answer.pipe(response);
    });
    onward.on("error", () => response.destroy());
    response.on("close", () => onward.destroy());
    request.pipe(onward);
  });
  listener.on("upgrade", (request, socket) => {
    note(request);
    socket.destroy();
  });
  listener.requestTimeout = 0;
  await new Promise((done, failure) => listener.once("error", failure).listen(port, "127.0.0.1", done));
  const made = {
    met,
    port: listener.address().port,
    close: () => new Promise((done) => {
      listener.close(done);
      listener.closeAllConnections();
    }),
  };
  proxies.push(made);
  return made;
}

function tunnels() {
  return spawnSync("/usr/bin/pgrep", ["-P", String(app.pid), "-x", "ssh"], { encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean).map(Number);
}

function portOf(pid) {
  const listening = spawnSync("/usr/sbin/lsof", ["-nP", "-a", "-p", String(pid), "-iTCP", "-sTCP:LISTEN"], { encoding: "utf8" }).stdout;
  return Number(/127\.0\.0\.1:(\d+)/.exec(listening)?.[1] ?? 0);
}

function lost(before) {
  return (element) => /answering|failed to connect|unreachable/i.test(words(element)) && !before.has(words(element));
}

async function comesBack(met) {
  const [pid] = tunnels();
  const port = portOf(pid);
  if (!port) throw new Error("The tunnel's port was not found");
  const before = new Set((await app.elements()).map(words));
  const from = Date.now();
  const since = () => `${((Date.now() - from) / 1000).toFixed(1)} s`;
  process.kill(pid, "SIGKILL");
  await until(() => tunnels().length === 0, () => "The killed ssh is still there", 20);
  await pause(400);
  if (tunnels().length) throw new Error("The app did not wait before it opened the tunnel again");
  const { streams } = met;
  await until(() => tunnels().some((now) => now !== pid && portOf(now) === port), () => "The app did not open the tunnel again on the same port", 50);
  const opened = since();
  await until(() => met.streams > streams, () => "The app did not listen to the server behind the tunnel again", 50);
  console.log(`     the tunnel is back after ${opened}, the app after ${since()}`);
  await pause(10_000);
  if ((await app.elements()).some(lost(before))) throw new Error("The app still says that the server is lost");
  await shows("Remote", "First");
  if (tunnels().length !== 1) throw new Error(`The app runs ${tunnels().length} ssh processes, not 1`);
}

async function killTunnel(watched) {
  const [pid] = tunnels();
  const port = portOf(pid);
  if (!port) throw new Error("The tunnel's port was not found");
  const before = new Set((await app.elements()).map(words));
  const from = Date.now();
  process.kill(pid, "SIGKILL");
  let stranger;
  await until(async () => {
    stranger = await proxy(null, port).catch(() => undefined);
    return Boolean(stranger);
  }, () => "The tunnel's port did not become free", 20);
  const said = await app.find(lost(before), { timeout: 90_000, what: "A message about the lost server" });
  console.log(`     after ${((Date.now() - from) / 1000).toFixed(1)} s on screen: ${words(said)}`);
  await pause(Math.max(0, watched - (Date.now() - from)));
  await stranger.close();
  await pause(3000);
  if (tunnels().length) throw new Error("The app opened the tunnel again after its port had been taken");
  if (stranger.met.requests) throw new Error(`Another program on the tunnel's port got ${stranger.met.requests} requests, ${stranger.met.withSecret} with a sign-in`);
}

async function path(name, work) {
  let error = null;
  try {
    await app.ask({ do: "activate" });
    await work();
  } catch (reason) {
    error = reason.message;
  }
  const file = name.replaceAll(/[ ,]+/g, "-");
  if (app.running()) {
    await app.picture(join(out, `${file}.jpg`)).catch((reason) => { error ??= `No picture: ${reason.message}`; });
    if (error) await writeFile(join(out, `${file}.tree.json`), JSON.stringify(await app.ask({ do: "tree" }).catch(() => []), null, 1));
  }
  verdicts.push({ name, error });
  console.log(`${error ? "FAIL" : "ok  "} ${name}${error ? `: ${error}` : ""}`);
}

async function choose(id) {
  const row = (element) => (id === "ssh" ? /-servers-hosts-switch-.*ssh-test$/.test(element.id ?? "") : element.id?.endsWith(`-servers-hosts-switch-${id}`));
  if (!(await app.elements()).some(row)) {
    await app.click(await app.find((element) => element.id?.endsWith("-servers") && !element.id.startsWith("session-auth"), { what: "The button of the server list" }));
  }
  let target = await app.find(row, { what: `${id} in the server list` });
  await until(async () => {
    const last = target;
    await pause(300);
    target = await app.find(row, { what: `${id} in the server list` });
    return JSON.stringify(target.frame) === JSON.stringify(last.frame);
  }, () => "The server list did not stop moving");
  await app.click(target);
}

function shows(name, other) {
  let left = "";
  return until(async () => {
    const elements = await app.elements();
    const old = elements.some((element) => says(element, chatOf(other)));
    left = old ? `${other}'s chats are still on screen` : `${name}'s chats did not appear`;
    return !old && elements.some((element) => says(element, chatOf(name)));
  }, () => left);
}

function freePort() {
  return new Promise((done, failure) => {
    const listener = createListener().once("error", failure).listen(0, "127.0.0.1", () => {
      const { port } = listener.address();
      listener.close(() => done(port));
    });
  });
}

async function until(holds, otherwise, every = 200) {
  const deadline = Date.now() + 40_000;
  while (!(await holds())) {
    if (Date.now() > deadline) throw new Error(otherwise());
    await pause(every);
  }
}
