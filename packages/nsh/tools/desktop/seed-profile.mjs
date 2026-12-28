import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { text } from "node:stream/consumers";

const MODEL = { id: "deepseek-v4.1-flash", providerID: "opencode-go" };
const KEY_INTEGRATIONS = new Set(["opencode", "zai-coding-plan"]);

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const app = option("--app");
const profile = option("--profile");
if (!app || !profile) {
  console.error("Usage: node seed-profile.mjs --app <OpenChamber NSH Test.app> --profile <new settings folder> [--keys-stdin] [--named <word before every chat>]\n--keys-stdin reads {\"opencode\":\"...\",\"zai-coding-plan\":\"...\"} and prints none of it.");
  process.exit(2);
}
const named = option("--named") ? `${option("--named")} ` : "";
process.umask(0o077);
const settings = resolve(profile);
if (existsSync(join(settings, "settings.json"))) throw new Error(`${settings} already holds a profile`);
let keys = {};
if (args.includes("--keys-stdin")) {
  try {
    keys = JSON.parse(await text(process.stdin));
  } catch {
    throw new Error("The keys on standard input are not JSON");
  }
}
for (const name of Object.keys(keys)) if (!KEY_INTEGRATIONS.has(name)) throw new Error(`${name} is not an allowed provider`);

const onWindows = process.platform === "win32";
const server = join(resolve(app), onWindows ? "openchamber-server" : "Contents/Resources/openchamber-server");
const project = join(settings, "Sample project");
await seedProject();

const environment = onWindows ? { ...process.env } : { HOME: process.env.HOME, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LANG: "en_US.UTF-8" };
for (const part of ["data", "config", "state", "cache"]) {
  const folder = join(settings, "opencode-data", part);
  await mkdir(folder, { recursive: true });
  environment[`XDG_${part.toUpperCase()}_HOME`] = folder;
}
const password = randomBytes(24).toString("hex");
const port = await freePort();
const child = spawn(join(server, onWindows ? "node.exe" : "node"), [join(server, "opencode-server/serve.mjs"), "serve", "--hostname", "127.0.0.1", "--port", String(port)], {
  cwd: project,
  env: { ...environment, OPENCODE_PASSWORD: password },
  stdio: ["ignore", "inherit", "inherit"],
});
try {
  await answers("/api/location");
  for (const [integration, key] of Object.entries(keys)) {
    await answers(`/api/integration/${integration}`);
    await request("POST", `/api/integration/${integration}/connect/key`, { key, label: "NSH test app" });
  }
  const now = Date.now();
  await importChat(`${named}Release notes and scrolling`, now - 3 * 3_600_000, 120);
  await importChat(`${named}Refactor the date parser`, now - 26 * 3_600_000, 40);
  await importChat(`${named}Short question`, now - 50 * 3_600_000, 2);
} finally {
  child.kill("SIGTERM");
  await new Promise((done) => (child.exitCode === null ? child.once("exit", done) : done()));
}
await writeFile(join(settings, "settings.json"), `${JSON.stringify({
  desktopLocalPort: await freePort(),
  reportUsage: false,
  locale: "en",
  desktopKeepServerRunning: false,
  defaultModel: `${MODEL.providerID}/${MODEL.id}`,
  projects: [{ id: "sample-project", path: project, label: "Sample project", addedAt: Date.now(), lastOpenedAt: Date.now() }],
  activeProjectId: "sample-project",
}, null, 2)}\n`);
console.log(`Profile ready: ${settings}`);

async function seedProject() {
  await mkdir(join(project, "src"), { recursive: true });
  await writeFile(join(project, "README.md"), "# Sample project\n\nA small project for clicking through the NSH test app.\n");
  await writeFile(join(project, "src/dates.ts"), "export const parseDay = (value: string): Date => {\n  const [year, month, day] = value.split(\"-\").map(Number);\n  return new Date(Date.UTC(year, month - 1, day));\n};\n");
  const git = (...words) => {
    const result = spawnSync(onWindows ? "git" : "/usr/bin/git", ["-c", "user.name=NSH test", "-c", "user.email=nsh@example.invalid", "-c", "commit.gpgsign=false", ...words], { cwd: project, stdio: "ignore" });
    if (result.status !== 0) throw new Error(`git ${words[0]} failed in the sample project`);
  };
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-q", "-m", "Start the sample project");
  await writeFile(join(project, "src/format.ts"), "export const formatDay = (day: Date): string => day.toISOString().slice(0, 10);\n");
}

async function importChat(title, from, turns) {
  const id = (prefix, at) => `${prefix}_${at.toString(16).padStart(12, "0")}${randomBytes(7).toString("hex")}`;
  const sessionID = id("ses", from);
  const messages = [];
  for (let turn = 1; turn <= turns; turn += 1) {
    const at = from + turn * 60_000;
    messages.push({ id: id("msg", at), type: "user", time: { created: at }, text: `Step ${turn}: check ${title.toLowerCase()} once more and tell me what changed.` });
    messages.push({
      id: id("msg", at + 1000),
      type: "assistant",
      agent: "build",
      model: MODEL,
      time: { created: at + 1000, completed: at + 20_000 },
      content: answer(title, turn, at),
      finish: "stop",
      cost: 0,
      tokens: { input: 900, output: 240, reasoning: 0, cache: { read: 0, write: 0 } },
    });
  }
  const updated = from + (turns + 1) * 60_000;
  await request("POST", "/api/experimental/session/import", {
    info: {
      id: sessionID, projectID: "global", title, agent: "build", model: MODEL,
      location: { directory: project }, time: { created: from, updated, idle: updated, viewed: updated },
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    },
    messages,
    location: { directory: project },
  });
}

function answer(title, turn, at) {
  const content = [];
  if (turn % 3 === 0) {
    content.push({
      type: "tool", id: `call_${turn}`, name: "shell", executed: true,
      state: {
        status: "completed",
        input: { command: "git status --short", description: "Show changed files" },
        content: [{ type: "text", text: "?? src/format.ts\n" }],
        metadata: { exit: 0 },
      },
      time: { created: at + 2000, ran: at + 2100, completed: at + 2600 },
    });
  }
  const parts = [`### Step ${turn}: ${title.toLowerCase()}\n\nThe parser still reads \`YYYY-MM-DD\` in UTC, and **nothing else** depends on the local time zone.`];
  if (turn % 2 === 0) parts.push("```ts\nexport const parseDay = (value: string): Date => {\n  const [year, month, day] = value.split(\"-\").map(Number);\n  return new Date(Date.UTC(year, month - 1, day));\n};\n```");
  if (turn % 5 === 0) parts.push("| File | Lines | Tested |\n| --- | ---: | --- |\n| src/dates.ts | 4 | yes |\n| src/format.ts | 1 | no |");
  if (turn % 4 === 0) parts.push("1. Read the file\n2. Compare both branches\n3. Keep the [ISO format](https://www.iso.org/iso-8601-date-and-time-format.html)");
  parts.push("Дата й час показані однаково в обох вікнах. שלום, مرحبا, 日本語, 👩‍💻.");
  content.push({ type: "text", text: parts.join("\n\n") });
  return content;
}

async function answers(path) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`The server ended with ${child.exitCode}`);
    const answer = await fetch(`http://127.0.0.1:${port}${path}`, { headers: headers() }).catch(() => null);
    if (answer?.ok) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`The server did not answer ${path} within 30 s`);
}

function headers() {
  return { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`, "content-type": "application/json" };
}

async function request(method, path, body) {
  const answer = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: headers(), body: JSON.stringify(body) });
  if (!answer.ok) {
    const reason = path.endsWith("/connect/key") ? "" : `: ${(await answer.text()).slice(0, 400)}`;
    throw new Error(`${method} ${path} answered ${answer.status}${reason}`);
  }
}

function freePort() {
  return new Promise((found, failed) => {
    const probe = createServer();
    probe.once("error", failed);
    probe.listen(0, "127.0.0.1", () => {
      const { port: free } = probe.address();
      probe.close(() => found(free));
    });
  });
}
