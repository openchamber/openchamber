import { createHash, randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { borrowModels, dictate, dictateAloud, dictateInFields, keepModels } from "./dictate.mjs";
import { DrivenApp, named, pause, says, stopAll } from "./drive.mjs";
import { pasteFiles } from "./paste-files.mjs";

const CHATS = ["Release notes and scrolling", "Refactor the date parser", "Short question"];
const SECTIONS = ["Appearance", "Shortcuts", "Providers"];
const composer = (element) => element.role === "AXTextArea" && element.label?.startsWith("Plan, build, or ask");
const TURNS = 120;
const BROKEN = /something went wrong|unknown desktop command/i;

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
if (!option("--app") || !option("--profile") || !option("--out")) {
  console.error("Usage: node smoke.mjs --app <app> --profile <seeded settings folder> --out <new folder> [--home <kept app storage>] [--close-to-tray] [--no-model] [--speech-models <kept folder>] [--microphone]\n--microphone only dictates through the real microphone and waits for a person to allow it.");
  process.exit(2);
}
const out = resolve(option("--out"));
await mkdir(out, { recursive: true });
const launch = {
  app: resolve(option("--app")),
  profile: resolve(option("--profile")),
  home: resolve(option("--home") ?? join(out, "home")),
  folder: join(out, "drive"),
  log: join(out, "app.log"),
};
const speechModels = option("--speech-models");
await borrowModels(launch.profile, speechModels);
const model = !args.includes("--no-model");
const windowsApp = process.platform === "win32";
const run = randomBytes(3).toString("hex");
const verdicts = [];
const started = performance.now();
let app = null;
let lastMessage = `: ${CHATS[0].toLowerCase()}`;

await path("start", async () => {
  app = await DrivenApp.launch(launch);
  await app.ask({ do: "activate" });
  await app.find(composer, { timeout: 60_000, what: "The composer" });
});
if (app && args.includes("--microphone")) {
  await path("dictate through the microphone", () => dictateAloud(app, out));
  await path("quit", () => app.quit(), false);
} else if (app) {
  await path("list", async () => {
    for (const chat of CHATS) await app.find(named(chat), { what: `The chat "${chat}"` });
  });
  await path("default model", async () => {
    await app.picture(join(out, "first-model.jpg"));
    const chosen = async (timeout) => app.find((element) => element.id === "composer-model-model-trigger" && says(element, "DeepSeek"), { timeout }).then(() => true, () => false);
    if (await chosen(5_000)) return;
    await app.click(await app.find(named("New session")));
    const later = await chosen(5_000);
    await app.click(await app.find((element) => element.id === "composer-model-model-trigger"));
    await pause(800);
    await app.picture(join(out, "model-picker.jpg"));
    await app.key("Escape");
    throw new Error(`The first new chat did not take the profile's default model; a later one ${later ? "did" : "did not either"}`);
  });
  await path("paste files", () => pasteFiles(app, out));
  await path("dictate", () => dictate(app, out));
  await path("open and switch", async () => {
    for (const chat of [CHATS[0], CHATS[1], CHATS[2], CHATS[0]]) await open(chat);
  });
  await path("dictate into a note, a todo and a comment", () => dictateInFields(app, out));
  await path("scroll", scroll);
  if (model) await path("send and reply with a tool", send);
  await path("settings", async () => {
    let shown = new Set((await app.elements()).map(words));
    await app.key(",", ["cmd"]);
    for (const section of SECTIONS) {
      const target = (element) => element.label === section && element.role !== "AXStaticText";
      if (section === "Providers") {
        const { window, frame: [x, y, width, height] } = await app.find((element) => element.label === "Shortcuts" && element.role !== "AXStaticText");
        await app.ask({ do: "wheel", window, x: x + width / 2, y: y + height / 2, dy: 400 });
        await pause(500);
      }
      await app.click(await app.find(target, { what: `Settings > ${section}` }));
      const before = shown;
      shown = await pageOf(section, before);
      await whole();
      await app.picture(join(out, `settings-${section.toLowerCase()}.jpg`));
    }
    await app.key("Escape");
    await until(async () => !(await app.elements()).some((element) => element.label === SECTIONS[0] && element.role !== "AXStaticText"), "Settings did not close on Escape");
    await app.find(composer, { what: "The chat after Settings" });
  });
  await path("second window", async () => {
    const [main] = await windows();
    const second = await opened("New Window", () => app.ask({ do: "menu", path: ["File", "New Window"] }));
    await app.find((element) => element.window === second && composer(element), { timeout: 20_000, what: "The composer of the new window" });
    await app.find((element) => element.window === second && element.label === "Chats", { what: "The section Chats of the new window" });
    await open(CHATS[1], second);
    if (model) await ask(`Reply with only the word pineapple-${run}`, new RegExp(`pineapple-${run}`, "i"), second);
    await app.picture(join(out, "second-window-chat.jpg"), second);
    await showsLastMessage(main);
    if (model) {
      await app.click(await app.find((element) => element.window === main && composer(element)));
      await ask(`Reply with only the word blueberry-${run}`, new RegExp(`blueberry-${run}`, "i"), main);
      lastMessage = `only the word blueberry-${run}`;
      if ((await app.elements()).some((element) => element.window === second && says(element, lastMessage))) throw new Error("A message of the first window's chat shows in the second");
    }
    await app.click(await app.find((element) => element.window === second && composer(element)));
    await app.key("w", ["cmd"]);
    await until(async () => !(await windows()).includes(second), "The second window did not close");
    await showsLastMessage(main);
  });
  await path("mini chat", async () => {
    const [main] = await windows();
    const mini = await opened("New Mini Chat", () => windowsApp ? app.key("n", ["cmd", "alt"]) : app.ask({ do: "menu", path: ["File", "New Mini Chat"] }));
    await app.click(await app.find((element) => element.window === mini && composer(element), { timeout: 20_000, what: "The composer of the Mini Chat" }));
    if ((await app.elements()).some((element) => element.window === mini && says(element, lastMessage))) throw new Error("A new Mini Chat shows the main window's chat");
    if (model) await ask(`Reply with only the word tangerine-${run}`, new RegExp(`tangerine-${run}`, "i"), mini);
    await app.picture(join(out, "mini-chat-window.jpg"), mini);
    await showsLastMessage(main);
    if (windowsApp) await app.click(await app.find((element) => element.window === mini && element.label === "Close window"));
    else await app.key("w", ["cmd"]);
    await until(async () => !(await windows()).includes(mini), "The Mini Chat did not close");
  });
  await path("quit and start again", async () => {
    await app.quit();
    app = await DrivenApp.launch(launch);
    await app.ask({ do: "activate" });
    for (const chat of CHATS) await app.find(named(chat), { timeout: 60_000, what: `The chat "${chat}" after a restart` });
    await app.find((element) => says(element, lastMessage), { what: "The chat that was open before quitting" });
  });
  if (args.includes("--close-to-tray")) await path("close to tray", async () => {
    const [main] = await windows();
    await app.click(await app.find((element) => element.window === main && element.label === "Close window"));
    await until(async () => (await windows()).length === 0, "Closing the main window did not hide it");
    await pause(1000);
    if (!app.running()) throw new Error("Closing the main window quit the app");
    await app.ask({ do: "tray", path: ["Show Window"] });
    await app.find(composer, { what: "The composer after Show Window" });
    await showsLastMessage((await windows())[0]);
  });
  await path("quit", () => app.quit(), false);
}

const failed = verdicts.filter((verdict) => verdict.error);
const seconds = Math.round((performance.now() - started) / 1000);
await writeFile(join(out, "verdict.json"), `${JSON.stringify({ passed: failed.length === 0, seconds, paths: verdicts }, null, 2)}\n`);
await stopAll(launch.app);
await keepModels(launch.profile, speechModels);
console.log(`${verdicts.length - failed.length} of ${verdicts.length} paths passed in ${seconds} s`);
process.exitCode = failed.length === 0 ? 0 : 1;

async function path(name, work, picture = true) {
  const from = performance.now();
  let error = null;
  try {
    await work();
    if (picture) await whole();
  } catch (reason) {
    error = reason.message;
  }
  const file = picture ? `${name.replaceAll(" ", "-")}.jpg` : null;
  let pictured = false;
  if (file && app?.running()) {
    pictured = await app.picture(join(out, file)).then(() => true, (reason) => {
      error ??= `No picture: ${reason.message}`;
      return false;
    });
  }
  if (error && app?.running()) {
    const elements = await app.ask({ do: "tree" }).catch(() => []);
    await writeFile(join(out, `${name.replaceAll(" ", "-")}.tree.json`), JSON.stringify(elements, null, 1));
  }
  const seconds = Number(((performance.now() - from) / 1000).toFixed(1));
  verdicts.push({ name, seconds, error, picture: pictured ? file : null });
  console.log(`${error ? "FAIL" : "ok  "} ${name} (${seconds} s)${error ? `: ${error}` : ""}`);
}

async function open(chat, window) {
  const here = (element) => window === undefined || element.window === window;
  await app.click(await app.find((element) => here(element) && named(chat)(element), { what: `The chat "${chat}"` }));
  await messageOf(chat, here);
}

async function messageOf(chat, here = () => true) {
  let found;
  await until(async () => (found = (await app.ask({ do: "tree" })).find((element) => here(element) && says(element, `: ${chat.toLowerCase()}`))) !== undefined, `The messages of "${chat}" did not appear`);
  return found;
}

async function windows() {
  return (await app.ask({ do: "state" })).windows.map((window) => window.number);
}

async function opened(what, open) {
  const before = await windows();
  await open();
  let added;
  await until(async () => (added = (await windows()).find((number) => !before.includes(number))) !== undefined, `${what} opened no window`);
  return added;
}

async function ask(text, reply, window) {
  await app.ask({ do: "type", text });
  await app.key("Return");
  await app.find((element) => element.window === window && element.role === "AXStaticText" && !says(element, text) && reply.test(element.value ?? element.label ?? ""), { timeout: 90_000, what: `The reply to "${text}"` });
}

async function showsLastMessage(window) {
  await app.find((element) => element.window === window && says(element, lastMessage), { what: "The chat in the main window" });
}

async function scroll() {
  let area = null;
  const steps = async () => (await app.elements())
    .filter((element) => area && element.window === area.number && element.frame[1] + element.frame[3] / 2 > area.frame[1] && element.frame[1] + element.frame[3] / 2 < area.frame[1] + area.frame[3])
    .map((element) => /^Step (\d+): /.exec(element.value ?? element.label ?? "")?.[1])
    .filter(Boolean).map(Number);
  const message = await messageOf(CHATS[0]);
  const { windows } = await app.ask({ do: "state" });
  area = windows.find((candidate) => candidate.number === message.window);
  const [x, y, width, height] = area.frame;
  const at = { window: message.window, x: message.frame[0] + message.frame[2] / 2, y: y + height / 2 };
  if (at.x < x || at.x > x + width) throw new Error("The messages are outside the window");
  await app.picture(join(out, "opened.jpg"));
  const texts = async () => (await app.elements()).filter((element) => element.window === area.number && element.role === "AXStaticText" && element.frame[0] >= message.frame[0] - 200 && element.frame[1] > y + height / 4).map(words).filter(Boolean);
  const end = await texts();
  const used = (await steps()).length === 0;
  const before = used ? Infinity : Math.max(...await steps());
  const opened = used || before >= TURNS - 1 ? null : `The chat opened at step ${before}, not at its last, ${TURNS}`;
  for (let turn = 0; turn < 4; turn += 1) {
    await app.ask({ do: "wheel", ...at, dy: -3000 });
    await pause(300);
  }
  const above = await steps();
  if (above.length === 0) throw new Error("No messages are shown after scrolling up");
  if (Math.max(...above) >= before) throw new Error(`Scrolling up stayed at step ${before}`);
  await app.picture(join(out, "scrolled-up.jpg"));
  for (let turn = 0; turn < 25; turn += 1) {
    await app.ask({ do: "wheel", ...at, dy: 6000 });
    await pause(300);
  }
  await app.picture(join(out, "scrolled-down.jpg"));
  if (used) {
    const back = new Set(await texts());
    if (end.length === 0 || end.some((text) => !back.has(text))) throw new Error("Scrolling down did not come back to the end of the chat");
    return;
  }
  const below = Math.max(...await steps());
  if (below < TURNS - 1) throw new Error(`Scrolling down ended at step ${below}, not ${TURNS}`);
  if (opened) throw new Error(opened);
}

async function send() {
  await app.click(await app.find(composer));
  const file = `smoke-${run}.txt`;
  const secret = randomBytes(24).toString("hex");
  await writeFile(join(launch.profile, "Sample project", file), secret);
  const expected = createHash("sha1").update(`blob ${secret.length}\0${secret}`).digest("hex");
  await app.ask({ do: "type", text: `Run this in the shell and reply with only the first word of its output: git hash-object ${file}` });
  await app.key("Return");
  await app.find((element) => says(element, `of its output: git hash-object ${file}`) && element.role !== "AXTextArea", { what: "The sent message" });
  await pause(1500);
  await app.picture(join(out, "reply-streaming.jpg"));
  lastMessage = `of its output: git hash-object ${file}`;
  await app.find((element) => element.role === "AXStaticText" && says(element, expected), { timeout: 150_000, what: "The reply with the command's output" });
}

async function pageOf(section, before) {
  let texts = before;
  await until(async () => {
    texts = new Set((await app.elements()).map(words));
    return [...texts].filter((text) => text && !before.has(text)).length >= 3;
  }, `Settings > ${section} shows nothing of its own`);
  return texts;
}

function words(element) {
  return element.value ?? element.label ?? "";
}

async function until(holds, otherwise) {
  const deadline = Date.now() + 10_000;
  while (!(await holds())) {
    if (Date.now() > deadline) throw new Error(otherwise);
    await pause(200);
  }
}

async function whole() {
  const broken = (await app.elements()).find((element) => BROKEN.test(element.value ?? "") || BROKEN.test(element.label ?? ""));
  if (broken) throw new Error(`The app shows: ${(broken.value ?? broken.label).slice(0, 200)}`);
}
