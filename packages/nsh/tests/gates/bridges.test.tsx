import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { RUNS_KEY } from "./bridges-keys";

type Record = { runs: { [name: string]: number }; requests: string[] };

type OpenOptions = NonNullable<Parameters<typeof open>[1]>;

const openApp = async (modules?: OpenOptions["modules"], platform: OpenOptions["platform"] = "macos") => {
  const app = await open("./bridges-app.tsx", { platform, width: 1280, height: 2000, clock: {}, modules });
  await app.clock?.runFor(300);
  return app;
};

const read = (app: App): Record => JSON.parse(app.storage()[RUNS_KEY] ?? '{"runs":{},"requests":[]}');

const text = (app: App, id: string) => app.accessibility(`id:${id}`)?.name ?? null;

const HOSTS = ["i18n-t", "i18n-status", "sync-list", "sync-status", "sync-session", "projects", "git", "runtime", "theme"];

async function step(app: App, button: string, settle = 300) {
  const before = read(app).runs;
  await app.press(`id:${button}`);
  await app.clock?.runFor(settle);
  const after = read(app).runs;
  return HOSTS.filter((name) => (after[name] ?? 0) !== (before[name] ?? 0)).sort();
}

describe("packages/ui hooks behind the i18n, sync, projects and runtime API gates", () => {
  test("a hook reads packages/web's runtime APIs, and the git store fills through packages/ui's own status read", async () => {
    const app = await openApp();
    await app.waitUntil(() => text(app, "branch") === "main");
    expect(text(app, "vscode")).toBe("false");
    expect(read(app).requests.some((path) => path.startsWith("/api/git/status"))).toBe(true);
  });

  test("the files API leaves out downloads, which NSH has no place to save, and keeps the rest", async () => {
    const app = await openApp();
    expect(text(app, "files-download")).toBe("absent");
    expect(text(app, "files-read")).toBe("offered");
  });

  test("every host renders from the bridged contexts and stores", async () => {
    const app = await openApp();
    expect(text(app, "title")).toBe("English");
    expect(text(app, "title")).toBe(text(app, "native-title"));
    expect(text(app, "status")).toBe("Thinking");
    expect(text(app, "count")).toBe("2");
    expect(text(app, "busy")).toBe("idle");
    expect(text(app, "second")).toBe("Second");
    expect(read(app).requests.some((path) => path.startsWith("/api/config/settings"))).toBe(true);
    expect(text(app, "zones")).toBe("false");
  });

  test("a language switch reruns only the hooks that read useI18n, and t() matches NSH's", async () => {
    const app = await openApp();
    expect(await step(app, "locale-uk", 1000)).toEqual(["i18n-status", "i18n-t"]);
    expect(text(app, "title")).not.toBe("English");
    expect(text(app, "title")).toBe(text(app, "native-title"));
    expect(text(app, "status")).not.toBe("Thinking");
  });

  test("a session going busy reruns only its status reader", async () => {
    const app = await openApp();
    expect(await step(app, "busy-s1")).toEqual(["sync-status"]);
    expect(text(app, "busy")).toBe("busy");
  });

  test("a renamed session reruns the readers of the list and of that session, not the status reader", async () => {
    const app = await openApp();
    expect(await step(app, "rename-s2")).toEqual(["sync-list", "sync-session"]);
    expect(text(app, "second")).toBe("Renamed");
    expect(text(app, "count")).toBe("2");
  });

  test("an added session reruns the list reader alone", async () => {
    const app = await openApp();
    expect(await step(app, "add-s3")).toEqual(["sync-list"]);
    expect(text(app, "count")).toBe("3");
  });

  test("a turn starting in the live list reruns only the status reader, though the workspace list did not change", async () => {
    const app = await openApp();
    expect(await step(app, "live-busy-s1")).toEqual(["sync-status"]);
    expect(text(app, "busy")).toBe("busy");
  });

  test("rows in another order rerun nothing: the store keeps sessions sorted by id, as packages/ui's bootstrap does", async () => {
    const app = await openApp();
    expect(await step(app, "reversed")).toEqual([]);
  });

  test("a session record packages/ui fetched keeps its fields when the native list changes around it", async () => {
    const app = await openApp();
    await step(app, "enrich-s2");
    expect(text(app, "tokens")).toBe("42");
    await step(app, "add-s3");
    expect(text(app, "tokens")).toBe("42");
    await step(app, "rename-s2");
    expect(text(app, "tokens")).toBe("42");
    expect(text(app, "second")).toBe("Renamed");
  });

  test("a session the native list unarchives loses its archived time", async () => {
    const app = await openApp();
    await step(app, "archive-s2");
    expect(text(app, "archived")).toBe("1700000500000");
    await step(app, "rename-s2");
    expect(text(app, "archived")).toBe("none");
  });

  test("a session packages/ui fetched outside the native page stays when the list changes", async () => {
    const app = await openApp();
    await step(app, "open-older");
    expect(text(app, "older")).toBe("Older");
    await step(app, "rename-s2");
    expect(text(app, "older")).toBe("Older");
  });

  test("the theme follows the system appearance, and a scheme change or a chosen mode reruns only the theme reader", async () => {
    const app = await openApp();
    expect(text(app, "theme")).toBe("system:openchamber-light");
    const before = read(app).runs;
    await app.setColorScheme("dark");
    await app.clock?.runFor(300);
    expect(HOSTS.filter((name) => (read(app).runs[name] ?? 0) !== (before[name] ?? 0))).toEqual(["theme"]);
    expect(text(app, "theme")).toBe("system:openchamber-dark");
    await app.setColorScheme("light");
    expect(await step(app, "theme-dark")).toEqual(["theme"]);
    expect(text(app, "theme")).toBe("dark:openchamber-dark");
  });

  test("a scoped session read goes through packages/ui's SessionMessageLoader and SDK as a same-origin request with the session's directory", async () => {
    const directories: string[] = [];
    const app = await openApp({ "openchamber-native": {
      "Routes.request": (method: string, path: string, headers: { name: string; value: string }[]) => {
        if (method !== "GET" || !path.startsWith("/api/session/s1/message?")) {
          return { status: 404, headers: [], body: [] };
        }
        directories.push(decodeURIComponent(headers.find(({ name }) => name === "x-opencode-directory")?.value ?? ""));
        return {
          status: 200,
          headers: [{ name: "content-type", value: "application/json" }],
          body: [...new TextEncoder().encode('{"data":[],"cursor":{}}')],
        };
      },
    } });
    await app.press("id:load-s1");
    await app.waitUntil(() => (text(app, "message-read") ?? "") !== "");
    expect(text(app, "message-read")).toBe("complete");
    expect(directories).toEqual(["/work/app"]);
  });

  test("a switch between base paths on one origin cannot send either form of a request to the old native connection", async () => {
    const requests: string[] = [];
    const app = await openApp({ "openchamber-native": {
      "Routes.connectedBase": () => "https://host.example/old/",
      "Routes.request": (method: string, path: string, _headers: readonly object[], _body: Uint8Array | null, base: string) => {
        requests.push(`${method} ${base}${path}`);
        return { status: 200, headers: [], body: [] };
      },
    } });
    requests.length = 0;
    await app.press("id:probe-route");
    await app.waitUntil(() => Boolean(text(app, "route-probe")));
    expect(text(app, "route-probe")).toBe("rejected,rejected");
    expect(requests.filter((request) => !request.endsWith("/auth/url-token"))).toEqual(["GET https://host.example/old//api/route-probe"]);
    expect(requests.filter((request) => request.endsWith("/auth/url-token"))).toEqual(["POST https://host.example/old//auth/url-token"]);
  });

  test("an abort while preparing the body does not send it to the server", async () => {
    const requests: string[] = [];
    const app = await openApp({ "openchamber-native": {
      "Routes.request": (_method: string, path: string) => {
        requests.push(path);
        return { status: 200, headers: [], body: [] };
      },
    } });
    requests.length = 0;
    await app.press("id:probe-abort");
    await app.waitUntil(() => Boolean(text(app, "route-probe")));
    expect(text(app, "route-probe")).toBe("AbortError");
    expect(requests).toEqual([]);
  });

  test("switching to a runtime with its own saved theme adopts that runtime's preferences", async () => {
    const app = await openApp();
    expect(text(app, "theme")).toBe("system:openchamber-light");
    await step(app, "switch-runtime");
    expect(text(app, "theme")).toBe("dark:openchamber-dark");
  });

  test("switching to a runtime with its own saved theme adopts that runtime's preferences", async () => {
    const app = await openApp();
    expect(text(app, "theme")).toBe("system:openchamber-light");
    await step(app, "switch-runtime");
    expect(text(app, "theme")).toBe("dark:openchamber-dark");
  });

  test("the same rows again rerun nothing", async () => {
    const app = await openApp();
    expect(await step(app, "same")).toEqual([]);
  });

  test("a settings change reads the settings again through packages/ui and reruns only the projects reader", async () => {
    const app = await openApp();
    const before = read(app).requests.length;
    expect(await step(app, "settings-changed")).toEqual(["projects"]);
    expect(read(app).requests.length).toBe(before + 1);
    expect(text(app, "zones")).toBe("true");
  });

  test("this app's own settings write is not read back", async () => {
    const app = await openApp();
    const before = read(app).requests.length;
    expect(await step(app, "own-settings-changed")).toEqual([]);
    expect(read(app).requests.length).toBe(before);
  });

  test("a preference another client changed reaches the store the screen reads", async () => {
    const app = await openApp(undefined, "windows");
    expect(text(app, "diff-layout")).not.toBe("side-by-side");
    await step(app, "remote-diff-layout");
    expect(text(app, "diff-layout")).toBe("side-by-side");
  });

  test("a theme another client chose waits for its file, then is kept for a start without the server's list", async () => {
    const app = await openApp(undefined, "windows");
    await step(app, "remote-custom-theme");
    expect(text(app, "theme")).toBe("system:openchamber-light");
    await step(app, "theme-file");
    expect(text(app, "theme")).toBe("dark:orchid-dark");
    await app.waitUntil(() => app.storage().selectedThemeId === "orchid-dark");
    const next = await open("./bridges-app.tsx", { platform: "windows", width: 1280, height: 2000, clock: {}, storage: app.storage() });
    await next.waitUntil(() => text(next, "theme") !== null);
    expect(text(next, "theme")).toBe("dark:orchid-dark");
  });
});
