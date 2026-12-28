import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const windows = process.platform === "win32" ? await import("./drive-windows.mjs") : null;
const KEYS = { Return: ["\r", 36], Escape: ["\u001b", 53], Tab: ["\t", 48], Backspace: ["\u007f", 51] };
export const pause = (ms) => new Promise((done) => setTimeout(done, ms));

export function processesOf(app) {
  if (windows) return windows.processesOf(app);
  const contents = join(app, "Contents");
  const files = [join(contents, "Resources/openchamber-server/node"), ...readdirSync(join(contents, "MacOS")).map((name) => join(contents, "MacOS", name))];
  const listed = spawnSync("/usr/sbin/lsof", ["-a", "-d", "txt", "-t", "--", ...files], { encoding: "utf8" });
  if (listed.error) throw listed.error;
  return [...new Set(listed.stdout.split("\n").filter(Boolean).map(Number))];
}

export async function stopAll(app) {
  for (const signal of ["SIGTERM", "SIGTERM", "SIGKILL"]) {
    for (const pid of processesOf(app)) {
      try {
        process.kill(pid, signal);
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    if (await gone(app, 10_000)) return;
  }
  throw new Error(`Processes of the app are still running: ${processesOf(app).join(", ")}`);
}

export async function gone(app, timeout) {
  const until = Date.now() + timeout;
  while (processesOf(app).length > 0) {
    if (Date.now() > until) return false;
    await pause(300);
  }
  return true;
}

export class DrivenApp {
  constructor(folder) {
    this.folder = folder;
    this.next = 1;
  }

  static async launch({ app, home, profile, folder, log }) {
    await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    for (const path of [folder, join(home, "tmp")]) await mkdir(path, { recursive: true, mode: 0o700 });
    const environment = {
      HOME: home, CFFIXED_USER_HOME: home, TMPDIR: `${join(home, "tmp")}/`,
      OPENCHAMBER_DATA_DIR: profile, OPENCHAMBER_NSH_DRIVE: folder,
    };
    const driven = new DrivenApp(folder);
    driven.app = app;
    if (windows) {
      await windows.open({ app, home, folder, log, environment });
      driven.pid = (await driven.ask({ do: "state" }, 60_000)).pid;
      windows.forget();
      return driven;
    }
    const words = ["-n", "-a", app, "--stdout", log, "--stderr", log];
    for (const [name, value] of Object.entries(environment)) words.push("--env", `${name}=${value}`);
    const opened = spawnSync("/usr/bin/open", [...words, "--args", "-ApplePersistenceIgnoreState", "YES"], { encoding: "utf8" });
    if (opened.status !== 0) throw new Error(`The app did not open: ${opened.stderr.trim()}`);
    driven.pid = (await driven.ask({ do: "state" }, 60_000)).pid;
    return driven;
  }

  async ask(request, timeout = 20_000) {
    const number = this.next;
    this.next += 1;
    const partial = join(this.folder, `${number}.request`);
    await writeFile(partial, JSON.stringify(request));
    await rename(partial, join(this.folder, `${number}.json`));
    const answered = join(this.folder, `${number}.out.json`);
    const until = Date.now() + timeout;
    while (!existsSync(answered)) {
      if (this.pid && !this.running()) throw new Error("The app is gone");
      if (Date.now() > until) throw new Error(`The app did not answer "${request.do}" within ${timeout / 1000} s`);
      await pause(25);
    }
    const answer = JSON.parse(await readFile(answered, "utf8"));
    if (!answer.ok) throw new Error(answer.error);
    return answer.value;
  }

  running() {
    try {
      process.kill(this.pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  async elements() {
    const [state, tree] = [await this.ask({ do: "state" }), await this.ask({ do: "tree" })];
    const frames = new Map(state.windows.map((window) => [window.number, window.frame]));
    return tree.filter((element) => {
      const frame = frames.get(element.window);
      if (!frame) return element.frame[2] > 0 && element.frame[3] > 0;
      const [x, y] = middle(element.frame);
      return element.frame[2] > 0 && element.frame[3] > 0
        && x >= frame[0] && x <= frame[0] + frame[2] && y >= frame[1] && y <= frame[1] + frame[3];
    });
  }

  async find(matches, { timeout = 15_000, what = "the element" } = {}) {
    const until = Date.now() + timeout;
    for (;;) {
      const found = (await this.elements()).find(matches);
      if (found) return found;
      if (Date.now() > until) throw new Error(`${what} did not appear within ${timeout / 1000} s`);
      await pause(200);
    }
  }

  async click(element, extra = {}) {
    const [x, y] = middle(element.frame);
    await this.ask({ do: "click", window: element.window, x, y, ...extra });
    await pause(150);
  }

  async key(name, modifiers = []) {
    const [characters, code] = KEYS[name] ?? [name, 0];
    await this.ask({ do: "key", characters, code, modifiers });
    await pause(150);
  }

  async picture(file, window) {
    const { base64 } = await this.ask({ do: "picture", window });
    await writeFile(file, Buffer.from(base64, "base64"));
  }

  async quit() {
    if (!this.running()) return;
    const menu = await this.ask({ do: "menu" });
    const quit = menu[0].items.findLast((item) => /^Quit/.test(item.title));
    if (!quit) throw new Error("The app menu has no Quit");
    await this.ask({ do: "menu", path: [menu[0].title, quit.title] }).catch((error) => {
      if (this.running()) throw error;
    });
    const until = Date.now() + 20_000;
    while (this.running()) {
      if (Date.now() > until) throw new Error("The app did not quit within 20 s");
      await pause(100);
    }
    if (!(await gone(this.app, 30_000))) throw new Error("The app's server kept running after Quit");
  }
}

const middle = ([x, y, width, height]) => [x + width / 2, y + height / 2];
export const says = (element, text) => [element.label, element.value].some((value) => value?.includes(text));
export const named = (label) => (element) => element.label === label && element.role === "AXButton";
export const withId = (id) => (element) => element.id === id;
