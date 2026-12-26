import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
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
  console.error("Usage: node server-switch.mjs --app <OpenChamber NSH Test.app> --out <new folder> [--keys-stdin]\nMoves the running app between its own server and two others: copies of the app, each with a profile of its own. Two windows are on two servers at once in between. --keys-stdin takes what seed-profile.mjs takes; without it no message is sent.");
  process.exit(2);
}
process.umask(0o077);
const out = resolve(option("--out"));
await mkdir(out);
const keys = args.includes("--keys-stdin") ? await text(process.stdin) : null;
const password = randomBytes(12).toString("hex");
const SERVERS = { local: "First", second: "Second", locked: "Locked" };
const started = {};
const verdicts = [];
const memory = {};
const composer = (element) => element.role === "AXTextArea" && element.label?.startsWith("Plan, build, or ask");
const chatOf = (server) => `${SERVERS[server]} Short question`;
const idEnds = (end) => (element) => element.id?.endsWith(end);
const passwordField = (element) => /TextField$/.test(element.role ?? "") && !/search/i.test(element.label ?? "");
const secrets = async () => JSON.parse(await readFile(hostsFile(started.local), "utf8")).hosts.map((host) => host.clientToken).filter(Boolean);
const hostsFile = ({ home }) => join(home, "Library/Application Support/dev.openchamber.nsh.testbuild/desktop-hosts.json");

try {
  await start("second");
  await start("locked", { desktopUiPassword: password });
  await start("local", {}, async (server) => {
    const saved = (id) => ({ id, label: `${SERVERS[id]} server`, url: `http://127.0.0.1:${started[id].port}` });
    await mkdir(dirname(hostsFile(server)), { recursive: true });
    await writeFile(hostsFile(server), JSON.stringify({ hosts: [saved("second"), saved("locked")], defaultHostId: "local", initialHostChoiceCompleted: true }));
  });
  const { app } = started.local;
  await path("the first server", () => shows("local"));
  await path("the second server's chats", async () => {
    await choose("second");
    await shows("second");
  });
  await path("a message there", async () => {
    await open("second");
    await ask("papaya");
  });
  const [main] = await windows();
  let second;
  await path("a new window is on the default server", async () => {
    memory["one window"] = footprint();
    second = await opened(() => app.ask({ do: "menu", path: ["File", "New Window"] }));
    await shows("local", second);
    await shows("second", main);
  });
  await path("a message in the other window", async () => {
    await open("local", second);
    await ask("lemon", second);
    memory["two windows on two servers"] = footprint();
    if (keys && await on(main, "lemon")) throw new Error("The message is in the window of the other server too");
    if (await on(second, "papaya")) throw new Error("The other server's message is in the new window");
  });
  await path("both windows on one server", async () => {
    await choose("second", second);
    await shows("second", second);
    await shows("second", main);
    await pause(3000);
    memory["two windows on one server"] = footprint();
  });
  await path("a mini chat on the other server", async () => {
    const mini = await opened(() => app.ask({ do: "menu", path: ["File", "New Mini Chat"] }));
    await app.find(within(mini, composer), { what: "The composer of the Mini Chat" });
    await ask("tangerine", mini);
    if (keys) {
      const [there, atHome] = ["second", "local"].map((id) => spawnSync("/usr/bin/grep", ["-rqaF", "only the word tangerine", join(started[id].root, "profile/opencode-data/data")]).status === 0);
      if (!there || atHome) throw new Error("The Mini Chat's message is not on the server of the window it was opened from");
    }
    await app.click(await app.find(within(mini, composer), { what: "The composer of the Mini Chat" }));
    await app.key("w", ["cmd"]);
    await until(async () => !(await windows()).includes(mini), () => "The Mini Chat did not close");
  });
  await path("one window leaves, the other stays", async () => {
    await choose("local", second);
    await shows("local", second);
    await shows("second", main);
    if (keys && !(await on(main, "papaya"))) throw new Error("The chat of the window that stayed is gone");
  });
  await path("open in new window", async () => {
    await list(second);
    const third = await opened(async () => app.click(await app.find(idEnds("-servers-hosts-window-second"), { what: "The button of a new window" })));
    await shows("second", third);
    await shows("local", second);
    await app.key("w", ["cmd"]);
    await until(async () => !(await windows()).includes(third), () => "The third window did not close");
    await app.key("Escape");
    await shows("second", main);
  });
  await path("the second window closes", async () => {
    if ((await windows())[0] !== second) throw new Error("The second window is not in front");
    await app.key("w", ["cmd"]);
    await until(async () => (await windows()).length === 1, () => "The second window did not close");
    await shows("second", main);
    await choose("local");
    await shows("local");
    if (await on(main, "papaya")) throw new Error("The other server's message is still on screen");
  });
  await path("a message at home", async () => {
    await open("local");
    await ask("mango");
  });
  await path("sign-in and the way back", async () => {
    await choose("locked");
    await app.find(passwordField, { what: "The sign-in" });
    await shows(null);
    await app.picture(join(out, "sign-in.jpg"));
    await signIn("wrong");
    await app.find((element) => says(element, "Incorrect password"), { what: "The message about the wrong password" });
    await app.click(await app.find(idEnds("session-auth-servers"), { what: "The way back" }));
    await app.click(await app.find(idEnds("-switch-local"), { what: "Local in the list" }));
    await shows("local");
  });
  await path("the right password", async () => {
    await choose("locked");
    await app.find(passwordField, { what: "The sign-in" });
    await signIn(password);
    await shows("locked");
    await choose("local");
    await shows("local");
    if ((await secrets()).length !== 1) throw new Error("The new token was not saved with its server");
    await choose("locked");
    await shows("locked");
    await choose("local");
    await shows("local");
  });
  await path("away and back while an answer is written", async () => {
    if (!keys) return;
    await open("local");
    await type("Count from 1 to 60 in words, one number per line, nothing else");
    await pause(2500);
    await choose("second");
    await shows("second");
    await choose("local");
    await open("local");
    await app.find((element) => element.role === "AXStaticText" && /fifty-nine[\s\S]*sixty/i.test(element.value ?? element.label ?? ""), { timeout: 120_000, what: "The whole answer" });
  });
  await path("a server that is off", async () => {
    await started.second.app.quit();
    await choose("second");
    await app.find((element) => says(element, "unreachable"), { timeout: 30_000, what: "The message about the server" });
    await app.picture(join(out, "unreachable.jpg"));
    await app.key("Escape");
    await shows("local");
  });
  await path("nothing secret in the logs", async () => {
    const hidden = [password, ...await secrets()];
    for (const server of Object.values(started)) {
      const found = spawnSync("/usr/bin/grep", ["-rlF", ...hidden.flatMap((secret) => ["-e", secret]), "--include=*.log", server.root], { encoding: "utf8" });
      if (found.stdout.trim()) throw new Error(`A password or a token is in ${found.stdout.trim()}`);
      if (found.status !== 1) throw new Error(`The logs could not be searched: ${found.stderr.trim()}`);
    }
  });
} catch (error) {
  verdicts.push({ name: "preparation", error: error.message });
  console.log(`FAIL preparation: ${error.message}`);
} finally {
  for (const server of Object.values(started)) await stopAll(server.bundle).catch((error) => console.error(error.message));
}
const failed = verdicts.filter((verdict) => verdict.error);
await writeFile(join(out, "verdict.json"), `${JSON.stringify({ passed: failed.length === 0, model: Boolean(keys), memory, paths: verdicts }, null, 2)}\n`);
for (const [state, size] of Object.entries(memory)) console.log(`     ${state}: ${size}`);
console.log(`${verdicts.length - failed.length} of ${verdicts.length} paths passed${keys ? "" : ", no message was sent"}`);
process.exitCode = failed.length === 0 ? 0 : 1;

async function start(id, settings = {}, prepare = async () => undefined) {
  const root = join(out, id);
  const profile = join(root, "profile");
  const bundle = join(root, "OpenChamber NSH Test.app");
  const server = { root, bundle, home: join(root, "home") };
  await mkdir(root);
  const copied = spawnSync("/bin/cp", ["-cR", resolve(option("--app")), bundle], { encoding: "utf8" });
  if (copied.status !== 0) throw new Error(`The app was not copied: ${copied.stderr.trim()}`);
  const seeded = spawnSync(process.execPath, [join(here, "seed-profile.mjs"), "--app", bundle, "--profile", profile, "--named", SERVERS[id], ...(keys ? ["--keys-stdin"] : [])], { input: keys ?? "", encoding: "utf8" });
  if (seeded.status !== 0) throw new Error(`The profile of ${id} was not made: ${seeded.stderr.trim().split("\n").at(-1)}`);
  const file = join(profile, "settings.json");
  const written = { ...JSON.parse(await readFile(file, "utf8")), ...settings };
  await writeFile(file, JSON.stringify(written));
  await prepare(server);
  started[id] = server;
  server.app = await DrivenApp.launch({ app: bundle, home: server.home, profile, folder: join(root, "drive"), log: join(root, "app.log") });
  await server.app.find((element) => says(element, chatOf(id)), { timeout: 60_000, what: `The chats of ${id}` });
  server.port = JSON.parse(await readFile(file, "utf8")).desktopLocalPort;
}

async function path(name, work) {
  const { app } = started.local;
  let error = null;
  try {
    await app.ask({ do: "activate" });
    await work();
  } catch (reason) {
    error = reason.message;
  }
  const file = name.replaceAll(" ", "-").replaceAll("'", "");
  if (app.running()) {
    await app.picture(join(out, `${file}.jpg`)).catch((reason) => { error ??= `No picture: ${reason.message}`; });
    if (error) await writeFile(join(out, `${file}.tree.json`), JSON.stringify(await app.ask({ do: "tree" }).catch(() => []), null, 1));
  }
  verdicts.push({ name, error });
  console.log(`${error ? "FAIL" : "ok  "} ${name}${error ? `: ${error}` : ""}`);
}

async function windows() {
  return (await started.local.app.ask({ do: "state" })).windows.map((window) => window.number);
}

async function opened(act) {
  const before = await windows();
  await act();
  let added = [];
  await until(async () => (added = (await windows()).filter((window) => !before.includes(window))).length === 1, () => `${added.length} windows opened, not 1`);
  return added[0];
}

async function on(window, word) {
  return (await started.local.app.elements()).some((element) => element.window === window && says(element, word));
}

function footprint() {
  const measured = spawnSync("/usr/bin/footprint", ["-p", String(started.local.app.pid)], { encoding: "utf8" });
  return /phys_footprint:\s*([\d.]+ ?\w+)/i.exec(measured.stdout)?.[1] ?? "not measured";
}

function within(window, matches) {
  return (element) => (window === undefined || element.window === window) && matches(element);
}

async function list(window) {
  const { app } = started.local;
  if ((await app.elements()).some((element) => element.id?.includes("-servers-hosts-switch-"))) return;
  await app.click(await app.find(within(window, (element) => element.id?.endsWith("-servers") && !element.id.startsWith("session-auth")), { what: "The button of the server list" }));
}

async function choose(id, window) {
  const { app } = started.local;
  await list(window);
  await app.click(await app.find(idEnds(`-servers-hosts-switch-${id}`), { what: `${SERVERS[id]} in the server list` }));
}

async function shows(id, window) {
  const { app } = started.local;
  const others = Object.keys(SERVERS).filter((other) => other !== id);
  let left = "";
  await until(async () => {
    const elements = (await app.elements()).filter(within(window, () => true));
    const old = elements.find((element) => others.some((other) => says(element, chatOf(other))));
    left = old ? `"${old.label ?? old.value}" is still on screen` : `The chats of ${id} did not appear in every window`;
    if (old) return false;
    const shown = window === undefined ? await windows() : [window];
    return id === null || shown.every((number) => elements.some((element) => element.window === number && says(element, chatOf(id))));
  }, () => left);
}

async function open(id, window) {
  const { app } = started.local;
  await app.click(await app.find(within(window, (element) => element.role === "AXButton" && element.label === chatOf(id)), { what: `The chat of ${id}` }));
  await app.find(within(window, (element) => says(element, `: ${chatOf(id).slice(0, 5).toLowerCase()}`) || composer(element)), { what: "The opened chat" });
}

async function type(message, window) {
  const { app } = started.local;
  await app.click(await app.find(within(window, composer), { what: "The composer" }));
  await app.ask({ do: "type", text: message });
  await app.key("Return");
}

async function ask(word, window) {
  if (!keys) return;
  await type(`Reply with only the word ${word}`, window);
  const { app } = started.local;
  await app.find(within(window, (element) => element.role === "AXStaticText" && !says(element, "Reply with") && new RegExp(`^\\W*${word}\\W*$`, "i").test(element.value ?? element.label ?? "")), { timeout: 90_000, what: `The answer "${word}"` });
}

async function signIn(secret) {
  const { app } = started.local;
  await app.click(await app.find(passwordField, { what: "The password field" }));
  await app.key("a", ["cmd"]);
  await app.ask({ do: "type", text: secret });
  await app.key("Return");
}

async function until(holds, otherwise) {
  const deadline = Date.now() + 20_000;
  while (!(await holds())) {
    if (Date.now() > deadline) throw new Error(otherwise());
    await pause(200);
  }
}
