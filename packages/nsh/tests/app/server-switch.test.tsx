import { describe, expect, open, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

const version = { body: { status: "ok", openchamberVersion: "2.0.0", compatibility: { capabilities: ["api.runtime-url.v1"], apiVersion: 1, minClientApiVersion: 1 } } };
const answers = (origin: string) => ({ [`${origin}/health`]: { body: { serverId: origin } }, [`${origin}/api/version`]: version, [`${origin}/auth/session`]: { body: { authenticated: true } } });
const network: OpenOptions["network"] = {
  ...answers("http://a.test"),
  ...answers("http://b.test"),
  "http://slow.test/health": { body: { serverId: "slow" } },
  "http://locked.test/health": { body: { serverId: "locked" } },
  "http://slow.test/api/version": { ...version, delay: 400 },
  "http://slow.test/auth/session": { body: { authenticated: true } },
  "http://locked.test/api/version": { status: 401 },
  "http://dead.test/api/version": { status: 503 },
  "http://dead.test/health": { body: { serverId: "dead" } },
  "http://other.test/health": { body: {} },
  "http://other.test/api/version": { body: { hello: "world" } },
};

const start = async (options: Partial<OpenOptions> = {}): Promise<App> => {
  const app = await open("./server-switch-app.tsx", { platform: "macos", network, ...options });
  await app.waitFor("id:screen");
  return app;
};
const shown = (app: App, name: string) => app.texts().find((text) => text.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
const lines = (app: App) => shown(app, "lines").split("\n");
const says = (app: App, line: string) => app.waitUntil(() => lines(app).includes(line));
const shows = (app: App, text: string) => app.waitUntil(() => app.count("id:screen") === 1 && shown(app, "screen") === text);

describe("switching servers while the app runs", () => {
  test("the old screens go down before anything belongs to the new server, and going back works", async () => {
    const app = await start();
    for (const id of ["a", "b", "a"]) {
      await app.press(`id:${id}`);
      await shows(app, `host:${id} open`);
      expect(shown(app, "server")).toBe(`http://${id}.test`);
    }
    expect(lines(app).filter((line) => /^(up|down)/.test(line))).toEqual([
      "up:local:http://first.test", "down:local:now local",
      "up:host:a:http://a.test", "down:host:a:now host:a",
      "up:host:b:http://b.test", "down:host:b:now host:b",
      "up:host:a:http://a.test",
    ]);
  });

  test("every server gets its own credentials and no other's", async () => {
    const app = await start();
    for (const id of ["a", "b", "locked"]) {
      await app.press(`id:${id}`);
      await says(app, `${id}:switched`);
    }
    const sent = (origin: string) => JSON.stringify(app.requests().filter((request) => request.url.startsWith(origin)));
    expect(sent("http://a.test")).toContain("token-a");
    expect(sent("http://a.test")).toContain("door-a");
    expect(sent("http://a.test")).not.toMatch(/token-(first|b)/);
    expect(sent("http://b.test")).toContain("token-b");
    expect(sent("http://b.test")).not.toMatch(/token-(first|a)|door-a/);
    expect(sent("http://locked.test")).toContain("/api/version");
    expect(sent("http://locked.test")).not.toMatch(/token-|door-a/);
  });

  test("files, icons and sign-ins stay with the server on screen, also right after a switch", async () => {
    const names = ["first", "a", "b"];
    const sent: { base: string; path: string; text: string }[] = [];
    const app = await start({ modules: { "openchamber-native": {
      "Routes.request": async (method: string, path: string, headers: readonly object[], body: Uint8Array | null, base: string) => {
        sent.push({ base, path, text: JSON.stringify([method, path, headers, body && new TextDecoder().decode(body)]) });
        const token = `url-${new URL(base).hostname.split(".")[0]}`;
        const minted = path === "/auth/url-token" && token !== "url-locked";
        return { status: minted ? 200 : 401, headers: [], body: minted ? [...new TextEncoder().encode(JSON.stringify({ token, expiresAt: Date.now() + 600_000 }))] : [] };
      },
    } } });
    const address = (name: string) => `http://${name}.test/api/fs/raw?path=%2Fclip.mp4`;
    const asked = (name: string, path = "") => sent.filter((request) => request.base === `http://${name}.test` && request.path.startsWith(path));
    await app.press("id:file");
    await says(app, `file:${address("first")}&oc_url_token=url-first`);
    for (const id of ["a", "locked", "b"]) {
      await app.press(`id:${id}`);
      await shows(app, `host:${id} ${id === "locked" ? "sign-in" : "open"}`);
      await app.waitUntil(() => asked(id, "/auth/url-token").length > 0);
      if (id === "locked") continue;
      await app.press("id:file");
      await says(app, `file:${address(id)}&oc_url_token=url-${id}`);
    }
    const atFirst = lines(app).filter((line) => line.startsWith("at first:"));
    expect(atFirst.length).toBe(4);
    for (const [index, name] of ["first", "a", "locked", "b"].entries()) {
      expect([address(name), `${address(name)}&oc_url_token=url-${name}`]).toContain(atFirst[index]?.slice("at first:".length));
      if (name !== "first") expect(asked(name, "/api/guests/x/icon.svg").length).toBe(1);
      const others = names.filter((other) => other !== name).map((other) => `(token|url|door)-${other}`).join("|");
      expect(JSON.stringify(asked(name))).not.toMatch(new RegExp(others));
      expect(JSON.stringify(app.requests().filter((request) => request.url.startsWith(`http://${name}.test`)))).not.toMatch(new RegExp(others));
    }
    expect(sent.every((request) => names.concat("locked").some((name) => request.base === `http://${name}.test`))).toBe(true);
    expect(JSON.stringify(asked("locked"))).not.toMatch(/authorization|cookie|oc_url_token|token-|door-/i);
  });

  test("behind SSH the engine gets the app's own port, and every other request keeps to the checked way", async () => {
    const sent: string[] = [];
    const app = await start({ modules: { "openchamber-native": {
      "Routes.request": async (method: string, path: string, _headers: readonly object[], _body: Uint8Array | null, base: string) => {
        sent.push(`${method} ${base}${path}`);
        const minted = path === "/auth/url-token";
        return { status: 200, headers: [], body: minted ? [...new TextEncoder().encode(JSON.stringify({ token: "url-far", expiresAt: Date.now() + 600_000 }))] : [] };
      },
    } } });
    await app.press("id:own-port");
    await says(app, "own-port asked");
    await app.press("id:file");
    await says(app, "file:http://own-port.test/api/fs/raw?path=%2Fclip.mp4&oc_url_token=url-far");
    expect(sent).toContain("GET http://first.test/api/own-port");
    expect(sent).toContain("GET http://first.test/api/own-port-url");
    expect(app.requests().filter((request) => request.url.includes("own-port.test"))).toEqual([]);
    await app.press("id:a");
    await shows(app, "host:a open");
    await app.press("id:file");
    await says(app, "file:http://a.test/api/fs/raw?path=%2Fclip.mp4&oc_url_token=url-far");
  });

  test("a server that cannot be used leaves the app where it was", async () => {
    const app = await start();
    for (const [id, status] of [["dead", "unreachable"], ["other", "wrong-service"], ["gone", "missing"]]) {
      await app.press(`id:${id}`);
      await says(app, `${id}:${status}`);
    }
    expect(shown(app, "screen")).toBe("local open");
    expect(shown(app, "server")).toBe("http://first.test");
    expect(lines(app).filter((line) => line.startsWith("down"))).toEqual([]);
  });

  test("a server that does not say who it is gets nothing kept for another, and one behind a proxy is asked with its headers", async () => {
    let id: string | null = null;
    let door = 200;
    const app = await start({ network: {
      ...network,
      ...answers("http://nameless.test"),
      "http://nameless.test/health": () => door === 200 ? { body: id ? { serverId: id } : {} } : { status: door },
    } });
    const visit = async () => {
      const before = lines(app).filter((line) => line === "nameless:switched").length;
      await app.press("id:nameless");
      await app.waitUntil(() => lines(app).filter((line) => line === "nameless:switched").length > before && app.count("id:screen") === 1);
      const key = shown(app, "screen");
      await app.press("id:a");
      await shows(app, "host:a open");
      return key;
    };
    const seen = [await visit(), await visit()];
    id = "named";
    seen.push(await visit());
    expect(new Set(seen).size).toBe(3);
    expect(seen[2]).toBe("host:nameless open");
    const asked = app.requests().filter((request) => request.url === "http://nameless.test/health").map((request) => JSON.stringify(request));
    expect(asked.every((request) => request.includes("door-nameless") && !request.includes("token-"))).toBe(true);

    door = 503;
    await app.press("id:nameless");
    await says(app, "nameless:unreachable");
    expect(shown(app, "screen")).toBe("host:a open");
  });

  test("the last choice wins, and a cancelled one changes nothing", async () => {
    const app = await start();
    await app.press("id:cancel");
    await says(app, "slow:superseded");
    expect(shown(app, "screen")).toBe("local open");
    await app.press("id:race");
    await shows(app, "host:b open");
    expect(lines(app)).toContain("b:switched");
    expect(lines(app)).not.toContain("slow:switched");
  });

  test("a wrong password leaves the sign-in up, and another server can be chosen from it", async () => {
    const app = await start({ network: { ...network, "POST http://locked.test/auth/session": { status: 401 } } });
    await app.press("id:locked");
    await shows(app, "host:locked sign-in");
    await app.press("id:sign-in-wrong");
    await says(app, "signed:locked");
    expect(shown(app, "screen")).toBe("host:locked sign-in");
    await app.press("id:a");
    await shows(app, "host:a open");
  });

  test("a password is not sent once the saved entry names another server", async () => {
    const app = await start({ network: { ...network, "POST http://locked.test/auth/session": { body: { clientToken: "token-new" } } } });
    await app.press("id:locked");
    await shows(app, "host:locked sign-in");
    await app.press("id:move");
    await says(app, "moved");
    await app.press("id:sign-in");
    await says(app, "signed:error");
    expect(app.requests().filter((request) => request.method === "POST" && !request.url.endsWith("/auth/url-token"))).toEqual([]);
  });

  test("the right password opens the server, and its new token stays with it", async () => {
    const app = await start({ network: {
      ...network,
      "http://locked.test/api/version": (request) => JSON.stringify(request.headers).includes("Bearer token-new") ? version : { status: 401 },
      "http://locked.test/auth/session": { body: { authenticated: true } },
      "POST http://locked.test/auth/session": (request) => request.body?.includes("right") ? { body: { clientToken: "token-new" } } : { status: 401 },
    } });
    await app.press("id:locked");
    await shows(app, "host:locked sign-in");
    await app.press("id:sign-in");
    await says(app, "signed:ok");
    await shows(app, "host:locked open");
    await app.press("id:a");
    await shows(app, "host:a open");
    await app.press("id:locked");
    await shows(app, "host:locked open");
  });

  test("an answer of the old server is refused, also when the new one has the same address", async () => {
    let opened: App | undefined;
    const app = await start({ modules: { "openchamber-native": {
      "Routes.request": async () => {
        if (opened) await shows(opened, "host:twin open");
        return { status: 200, headers: [], body: [...new TextEncoder().encode("secret of a")] };
      },
    } } });
    opened = app;
    await app.press("id:a");
    await shows(app, "host:a open");
    const pressed = app.press("id:late");
    await says(app, "read:AbortError");
    await pressed;
    expect(shown(app, "screen")).toBe("host:twin open");
    expect(shown(app, "server")).toBe("http://a.test");
    expect(shown(app, "lines")).not.toContain("secret");
  });

  test("an entry that changed while its server was asked is read again", async () => {
    const app = await start();
    await app.press("id:slow-renewed");
    await says(app, "slow:switched");
    const tokens = app.requests().filter((request) => request.url === "http://slow.test/auth/session").map((request) => JSON.stringify(request));
    expect(tokens.length).toBe(1);
    expect(tokens[0]).toContain("token-renewed");
  });

  test("an entry removed while its server was asked is not connected to", async () => {
    const app = await start();
    await app.press("id:slow-removed");
    await says(app, "slow:missing");
    expect(shown(app, "screen")).toBe("local open");
    expect(app.requests().filter((request) => request.url === "http://slow.test/auth/session")).toEqual([]);
  });

  test("a message on its way when the same server is opened again does not go on there, and leaves nothing on screen", async () => {
    const paths: string[] = [];
    let opened: App | undefined;
    const app = await start({ modules: { "openchamber-native": {
      "Routes.request": async (method: string, path: string) => {
        if (method !== "POST" || !/first|second/.test(path)) return { status: 200, headers: [], body: [] };
        paths.push(path);
        if (opened) await says(opened, "a:switched");
        return { status: 200, headers: [], body: [] };
      },
    } } });
    await app.press("id:a");
    await shows(app, "host:a open");
    await app.press("id:b");
    await shows(app, "host:b open");
    await app.press("id:a");
    await shows(app, "host:a open");
    paths.length = 0;
    opened = app;
    const pressed = app.press("id:two-steps");
    await says(app, "send:AbortError");
    await pressed;
    await app.waitUntil(() => lines(app).includes("instance:false pending:0"));
    expect(paths).toEqual(["/api/first"]);
  });

  test("sockets and preview ports of the old server close with the switch", async () => {
    const allowed: string[] = [];
    const app = await start({ modules: { "openchamber-native": {
      "BrowserNative.restrictPartition": (_partition: string, rules: string) => { allowed.push(rules); return null; },
    } } });
    await app.press("id:space-port");
    await says(app, "space-port");
    expect(allowed.at(-1)).toMatch(/openchamber-preview\.localhost:\d+/);
    await app.press("id:sockets");
    await says(app, "open:guest-surface");
    await says(app, "open:dictation");
    expect(shown(app, "lines")).not.toContain("closed:");
    await app.press("id:a");
    await says(app, "closed:guest-surface");
    await says(app, "closed:dictation");
    await app.waitUntil(() => allowed.at(-1) === "[]");
  });

  test("an entry that changed while the windows took their screens down is read again", async () => {
    const app = await start();
    await app.press("id:slow-renewed-late");
    await says(app, "slow:switched");
    const asked = app.requests().filter((request) => request.url === "http://slow.test/auth/session").map((request) => JSON.stringify(request));
    expect(asked.map((request) => /token-\w+/.exec(request)?.[0])).toEqual(["token-slow", "token-renewed"]);
    expect(shown(app, "screen")).toBe("host:slow open");
  });

  test("a choice made while another is taking the screens down replaces it", async () => {
    const app = await start();
    await app.press("id:overlap");
    await says(app, "a:superseded");
    await says(app, "b:switched");
    await shows(app, "host:b open");
    expect(lines(app).filter((line) => /^(up|down)/.test(line))).toEqual(["up:local:http://first.test", "down:local:now local", "up:host:b:http://b.test"]);
  });

  test("letters typed faster than the socket sends them all arrive in order, before it closes", async () => {
    const app = await start();
    await app.press("id:burst");
    await app.waitUntil(() => lines(app).some((line) => line.startsWith("burst:")));
    expect(lines(app).filter((line) => line.startsWith("burst:"))).toEqual([`burst:${[...Array(40).keys(), -1].join(" ")}`]);
  });

  test("a socket asked for on an earlier connection is refused", async () => {
    const app = await start();
    await app.press("id:a");
    await shows(app, "host:a open");
    await app.press("id:old-sockets");
    for (const kind of ["terminalSocket", "guestSurfaceSocket", "dictationSocket"]) {
      await app.waitUntil(() => lines(app).some((line) => line.startsWith(`${kind}:`)));
      expect(lines(app).find((line) => line.startsWith(`${kind}:`))).toContain("moved to another server");
    }
  });
});
