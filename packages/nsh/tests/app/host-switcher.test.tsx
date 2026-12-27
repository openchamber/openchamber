import { describe, expect, open, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

const version = { body: { status: "ok", openchamberVersion: "2.0.0", compatibility: { capabilities: ["api.runtime-url.v1"], apiVersion: 1, minClientApiVersion: 1 } } };
const network: OpenOptions["network"] = {
  "http://a.test/api/version": version,
  "http://a.test/auth/session": { body: { authenticated: true } },
  "http://b.test/health": { body: { serverId: "b" } },
  "http://b.test/api/version": version,
  "http://b.test/auth/session": { body: { authenticated: true } },
  "http://paired.test/health": { body: { serverId: "paired" } },
  "http://paired.test/api/version": version,
  "http://paired.test/auth/session": { body: { authenticated: true } },
  "POST http://paired.test/api/client-auth/pairing/redeem": { body: { clientToken: "token-paired" }, delay: 300 },
};
const start = () => open("./host-switcher-app.tsx", { platform: "macos", width: 900, height: 900, network });
const saved = async (app: App) => {
  await app.press("id:read");
  const text = app.texts().find((line) => line.startsWith("saved={")) ?? "saved={}";
  return JSON.parse(text.slice("saved=".length));
};
const tokens = (config: { hosts: { id: string; label: string; clientToken: string }[] }) =>
  Object.fromEntries(config.hosts.map((host) => [host.label, host.clientToken]));
const sent = (app: App) => JSON.stringify(app.requests());

describe("the server list", () => {
  test("choosing the default server leaves what others saved meanwhile", async () => {
    const app = await start();
    await app.press("id:open");
    await app.waitUntil(() => app.count("id:hosts-default-b") === 1 && app.enabled("id:hosts-default-b"));
    await app.press("id:renew");
    await app.press("id:hosts-default-b");
    const config = await saved(app);
    expect(config.defaultHostId).toBe("b");
    expect(tokens(config)).toEqual({ A: "token-renewed", B: "token-b", Box: "token-box" });
  });

  test("pairing a server leaves what others saved meanwhile", async () => {
    const app = await start();
    const pressed = app.press("id:pair");
    await app.press("id:renew");
    await pressed;
    await app.waitUntil(() => sent(app).includes("http://paired.test/auth/session"));
    expect(tokens(await saved(app))).toEqual({ Paired: "token-paired", A: "token-renewed", B: "token-b", Box: "token-box" });
  });

  const pairDoor = async (step: string) => {
    const app = await start();
    await app.press(step);
    await app.waitUntil(() => sent(app).includes("http://paired.test/auth/session"));
    const { hosts } = await saved(app);
    const paired = hosts.filter((host: { clientToken: string }) => host.clientToken === "token-paired");
    expect(paired).toHaveLength(1);
    expect(paired[0].url).toBe("http://paired.test/");
    return { door: hosts.find((host: { id: string }) => host.id === "door"), paired: paired[0], requests: sent(app) };
  };

  for (const [difference, step] of [["address", "id:pair-elsewhere"], ["relay", "id:pair-other-relay"], ["relay key", "id:pair-other-key"]] as const) {
    test(`a connect link that names a saved server but leads to another ${difference} is saved beside it, without its secret headers`, async () => {
      const { door, paired, requests } = await pairDoor(step);
      expect(requests).not.toContain("secret-door");
      expect(requests).not.toContain("token-door");
      expect(paired.id).not.toBe("door");
      expect(paired.requestHeaders).toBeUndefined();
      expect(door).toMatchObject({ clientToken: "token-door", requestHeaders: { "X-Door": "secret-door" } });
    });
  }

  test("a connect link to a saved server at the same place renews it and keeps its secret headers", async () => {
    const { door, paired, requests } = await pairDoor("id:pair-same");
    expect(paired).toEqual(door);
    expect(door.requestHeaders).toEqual({ "X-Door": "secret-door" });
    expect(requests).toContain("secret-door");
  });

  test("an SSH machine's token goes nowhere from the list, also when the list of SSH machines cannot be read", async () => {
    const readable = await start();
    await readable.press("id:open");
    await readable.waitUntil(() => sent(readable).includes("http://a.test"));
    expect(sent(readable)).not.toContain("4100");

    const app = await start();
    await app.press("id:ssh-unreadable");
    await app.press("id:open");
    await app.waitFor("text:The SSH machines could not be read");
    expect(sent(app)).not.toMatch(/token-(a|b|box)/);
  });

  test("a new window opens only on a server that answers, and this one stays where it is", async () => {
    const app = await start();
    await app.press("id:window-dead");
    await app.waitUntil(() => app.texts().some((line) => line.startsWith("toasts={\"") || line.includes("Dead")));
    expect(app.texts()).toContain("windows= on http://first.test");
    await app.press("id:window-b");
    await app.waitUntil(() => app.texts().includes("windows=b on http://first.test"));
  });

  test("a login in an address does not reach the screen", async () => {
    const app = await start();
    await app.press("id:dead");
    await app.waitUntil(() => app.texts().some((line) => line.startsWith("toasts={\"")));
    expect(app.texts().join("\n")).toContain("dead.test");
    expect(app.texts().join("\n")).not.toContain("hunter2");
    expect(JSON.stringify(await saved(app))).not.toContain("hunter2");
  });
});
