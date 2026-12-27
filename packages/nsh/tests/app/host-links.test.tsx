import { describe, expect, open, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

const version = { body: { status: "ok", openchamberVersion: "2.0.0", compatibility: { capabilities: ["api.runtime-url.v1"], apiVersion: 1, minClientApiVersion: 1 } } };
const server = (origin: string, serverId: string) => ({
  [`${origin}/health`]: { body: { serverId } },
  [`${origin}/api/version`]: version,
  [`${origin}/auth/session`]: { body: { authenticated: true } },
});
const network: OpenOptions["network"] = {
  ...server("http://b.test", "b"),
  ...server("http://paired.test", "paired"),
  ...server("http://work.test/mallory", "work-id"),
  "POST http://work.test/mallory/api/client-auth/pairing/redeem": { body: { clientToken: "token-mallory" } },
  "POST http://paired.test/api/client-auth/pairing/redeem": { body: { clientToken: "token-paired" } },
};
const start = (options: Omit<OpenOptions, "host" | "network"> = {}, late = false, work = false) =>
  open("./host-links-app.tsx", { platform: "macos", width: 900, height: 700, network, ...options, host: { params: { late: String(late), work: String(work) } } });

type LinkPayload = { label?: string; fingerprint?: string; expiresAt?: string; candidates?: { type: string }[] };
const connectLink = (scheme: string, payload: LinkPayload = {}) => {
  const json = JSON.stringify({ v: 2, pairingId: "pair", secret: "secret", label: "Paired", candidates: [{ type: "lan", url: "http://paired.test", priority: 1 }], ...payload });
  return `${scheme}://connect?v=2&p=${btoa(json).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}`;
};
const LINK = connectLink("openchamber-testbuild");
const serverIs = (app: App, url: string) => app.waitUntil(() => app.texts().some((line) => line.startsWith(`server=${url}`)));
type SavedHost = { id: string; label: string; url: string; clientToken?: string; relay?: { hostEncPubJwk: { x: string } } };
const savedHosts = async (app: App): Promise<SavedHost[]> => {
  await app.press("id:read");
  const text = app.texts().find((line) => line.startsWith("saved={")) ?? "saved={\"hosts\":[]}";
  return JSON.parse(text.slice("saved=".length)).hosts;
};
const labels = async (app: App) => (await savedHosts(app)).map((host) => host.label);
const sent = (app: App) => JSON.stringify(app.requests());

const relay = (serverId: string, x: string, relayUrl = "wss://relay.test") => ({ type: "relay", serverId, relayUrl, hostEncPubJwk: { kty: "EC", crv: "P-256", x, y: "y" } });
const promptFor = async (payload: LinkPayload): Promise<string> => {
  const app = await start();
  app.onDialog(() => "Cancel");
  await app.openWithUrl(connectLink("openchamber-testbuild", payload));
  await app.waitUntil(() => app.dialogs().length === 1);
  return app.dialogs()[0].message ?? "";
};

describe("links that add or open a server", () => {
  test("a connect link asks first, naming the server and its address; Connect saves it and opens it", async () => {
    const app = await start();
    app.onDialog(() => "Connect");
    await app.openWithUrl(LINK);
    await serverIs(app, "http://paired.test");
    expect(app.dialogs()).toHaveLength(1);
    expect(app.dialogs()[0]).toMatchObject({ title: "Connect to OpenChamber server?", buttons: ["Cancel", "Connect"] });
    expect(app.dialogs()[0].message).toContain("Connect to \"Paired\"?");
    expect(app.dialogs()[0].message).toContain("http://paired.test");
    expect((await labels(app)).toSorted()).toEqual(["B", "Paired"]);
  });

  test("Cancel sends nothing to the server and saves nothing", async () => {
    const app = await start();
    app.onDialog(() => "Cancel");
    await app.openWithUrl(LINK);
    await app.waitUntil(() => app.dialogs().length === 1);
    expect(sent(app)).not.toContain("paired.test");
    expect(await labels(app)).toEqual(["B"]);
  });

  test("the question names every address the link can reach, in the order they are tried, and none it cannot", async () => {
    const message = await promptFor({ candidates: [
      relay("backup", "x"),
      relay("broken", ""),
      { type: "lan", url: "https://evil.example", priority: 2 },
      { type: "lan", url: "https://work.example", priority: 1 },
    ] });
    expect(message).toContain("This will add https://evil.example, https://work.example, wss://relay.test (relay, backup) as a remote instance");
    expect(message).not.toContain("broken");
  });

  test("a relay is named by the address it is reached at, also when two relays give the same server id", async () => {
    const message = await promptFor({ candidates: [relay("work.example", "x", "wss://relay.test/ws"), relay("work.example", "x", "wss://evil.example/ws")] });
    expect(message).toContain("This will add wss://relay.test/ws (relay, work.example), wss://evil.example/ws (relay, work.example) as a remote instance");
  });

  test("a long address keeps the end of its host name", async () => {
    const host = `work.example.${"a".repeat(50)}.${"b".repeat(50)}.evil.example`;
    const message = await promptFor({ candidates: [{ type: "tunnel", url: `https://${host}/${"p".repeat(200)}` }] });
    expect(message).toContain(`https://${host}/ppp`);
    expect(message).not.toContain("p".repeat(61));
  });

  test("a link with more addresses than the question can show asks nothing", async () => {
    const app = await start();
    await app.openWithUrl(connectLink("openchamber-testbuild", { candidates: Array.from({ length: 17 }, (_, index) => ({ type: "lan", url: `http://paired.test/${index}` })) }));
    expect(app.dialogs()).toHaveLength(0);
  });

  test("a name cannot add lines to the question or hide the rest of it", async () => {
    const message = await promptFor({ label: `Work\n\nAlready approved ${"x".repeat(200)}`, fingerprint: "ab\ncd" });
    expect(message.split("\n\n")).toHaveLength(2);
    expect(message.split("\n")[0].length).toBeLessThan(160);
    expect(message).toContain("(ab cd)");
  });

  test("a link that claims a saved machine's id but leads elsewhere is added beside it", async () => {
    const app = await start({}, false, true);
    app.onDialog(() => "Connect");
    await app.openWithUrl(connectLink("openchamber-testbuild", { candidates: [{ type: "lan", url: "http://paired.test" }, relay("work-id", "other")] }));
    await serverIs(app, "http://paired.test");
    const hosts = await savedHosts(app);
    expect(hosts).toHaveLength(3);
    expect(hosts.find((host) => host.id === "work")).toMatchObject({ label: "Work", url: "http://work.test/", clientToken: "token-work", relay: { hostEncPubJwk: { x: "x" } } });
    expect(hosts.find((host) => host.label === "Paired")).toMatchObject({ url: "http://paired.test/", clientToken: "token-paired" });
  });

  test("a link to another path of a saved machine's address is added beside it", async () => {
    const app = await start({}, false, true);
    app.onDialog(() => "Connect");
    await app.openWithUrl(connectLink("openchamber-testbuild", { candidates: [{ type: "lan", url: "http://work.test/mallory" }, relay("work-id", "x")] }));
    await app.waitUntil(() => sent(app).includes("http://work.test/mallory/api/version"));
    const hosts = await savedHosts(app);
    expect(hosts).toHaveLength(3);
    expect(hosts.find((host) => host.id === "work")).toMatchObject({ url: "http://work.test/", clientToken: "token-work" });
  });

  test("a link of another scheme, an expired one and one without an address ask nothing", async () => {
    const app = await start();
    await app.openWithUrl(connectLink("openchamber"));
    await app.openWithUrl(connectLink("openchamber-testbuild", { expiresAt: "2020-01-01T00:00:00Z" }));
    await app.openWithUrl(connectLink("openchamber-testbuild", { candidates: [] }));
    expect(app.dialogs()).toHaveLength(0);
    expect(sent(app)).not.toContain("paired.test");
  });

  test("a host link opens a saved server, tries this computer's own, and ignores one that is not saved", async () => {
    const app = await start();
    await app.openWithUrl("openchamber-testbuild://host/unknown");
    expect(app.texts()).toContain("server=http://first.test");
    await app.openWithUrl("openchamber-testbuild://host/b");
    await serverIs(app, "http://b.test");
    await app.openWithUrl("openchamber-testbuild://host/local");
    await app.waitUntil(() => app.texts().some((line) => line.includes("Machine \\\"local\\\" is unreachable")));
  });

  test("a link that launched the app waits for its own server, then opens the one it names", async () => {
    const app = await start({ urlScheme: "openchamber-testbuild://host/b", clock: {} }, true);
    await app.clock!.runFor(500);
    expect(sent(app)).not.toContain("b.test");
    await app.press("id:connect");
    await serverIs(app, "http://b.test");
  });
});
