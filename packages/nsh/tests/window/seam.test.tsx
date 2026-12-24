import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { nativeError } from "../support/native-error";
import { RUNS_KEY } from "./seam-keys";

type Record = { runs: { [name: string]: number }; log: string[] };

const HOSTS = ["attention", "debounce", "device", "returns", "tablet"];

// The native secret store is stubbed as a platform without one, so no seam test reaches the
// machine's keychain.
const noKeychain = {
  "SecureStore.get": () => {
    throw nativeError("ERR_FEATURE_UNAVAILABLE_ON_PLATFORM");
  },
};

const openApp = async (platform: "macos" | "ios" = "macos") => {
  const app = await open("./seam-app.tsx", { platform, width: 1280, height: 800, clock: {}, modules: { "openchamber-native": noKeychain } });
  await app.clock?.runFor(300);
  return app;
};

const read = (app: App): Record => JSON.parse(app.storage()[RUNS_KEY] ?? '{"runs":{},"log":[]}');

const text = (app: App, id: string) => app.accessibility(`id:${id}`)?.name ?? null;

async function changed(app: App, act: () => Promise<void>, settle = 300) {
  const before = read(app).runs;
  await act();
  await app.clock?.runFor(settle);
  const after = read(app).runs;
  return HOSTS.filter((name) => (after[name] ?? 0) !== (before[name] ?? 0));
}

describe("packages/ui code on NSH's window seam", () => {
  test("device info reads the real window size and pointer, and a resize reruns only the viewport readers", async () => {
    const app = await openApp();
    expect(text(app, "device")).toBe("desktop:1280:pointer");
    expect(await changed(app, () => app.setViewport(700, 900))).toEqual(["device", "tablet"]);
    expect(text(app, "device")).toBe("desktop:700:pointer");
  });

  test("a phone reads as a touch device with the Capacitor identity", async () => {
    const app = await openApp("ios");
    expect(text(app, "capacitor")).toBe("true");
    expect(text(app, "device")).toMatch(/^mobile:\d+:touch$/);
  });

  test("phone account opt-in is mobile-only and a platform without a secret store rejects", async () => {
    const phone = await openApp("ios");
    await phone.press("id:probe-phone-account");
    await phone.waitUntil(() => read(phone).log.includes("keychain:UNAVAILABLE"));
    expect(read(phone).log).toContain("accounts:false:true");

    const desktop = await openApp("macos");
    await desktop.press("id:probe-phone-account");
    expect(read(desktop).log).toContain("accounts:false:false");
  });

  test("timers called on window run, and the debounced value follows after its delay alone", async () => {
    const app = await openApp();
    expect(await changed(app, () => app.press("id:type"), 50)).toEqual(["debounce"]);
    expect(text(app, "debounced")).toBe("a");
    await app.clock?.runFor(250);
    expect(text(app, "debounced")).toBe("ab");
  });

  test("going to the background and back reaches visibilitychange, blur and focus listeners, and nothing else reruns", async () => {
    const app = await openApp();
    expect(await changed(app, () => app.setLifecycle("background"))).toEqual(["attention"]);
    expect(text(app, "attention")).toBe("away");
    expect(await changed(app, () => app.setLifecycle("active"))).toEqual(["attention", "returns"]);
    expect(text(app, "attention")).toBe("attended");
    expect(text(app, "refreshes")).toBe("1");
  });

  test("coming back online reaches the online listeners", async () => {
    const app = await openApp();
    await app.setNetworkState({ kind: "none" });
    await app.clock?.runFor(100);
    expect(await changed(app, () => app.setNetworkState({ kind: "wifi" }))).toEqual(["returns"]);
  });

  test("navigation stays in the app for its own paths, leaves it alone for other origins (handed to openUrl), and back pops", async () => {
    const app = await openApp();
    await app.press("id:navigate");
    expect(read(app).log).toContain("popstate:/session/42");
    const before = read(app).log.length;
    await app.press("id:external");
    expect(read(app).log.length).toBe(before);
    expect(text(app, "origin")).not.toBe("https://example.com");
    await app.press("id:back");
    expect(read(app).log).toContain("popstate:/");
  });

  test("document.activeElement is the port's focused text field, the same node while it keeps the focus, and nothing otherwise", async () => {
    const app = await openApp("ios");
    const probe = async () => {
      await app.press("id:probe-active");
      return read(app).log.at(-1);
    };
    expect(await probe()).toBe("active:none");
    await app.press("id:focus-draft");
    expect(await probe()).toBe("active:TEXTAREA:hello:2-4:new");
    expect(await probe()).toBe("active:TEXTAREA:hello:2-4:same");
    await app.press("id:focus-search");
    await app.press("id:stale-clear-draft");
    expect(await probe()).toBe("active:INPUT::0-0:new");
    await app.press("id:focus-draft");
    await app.press("id:blur-active");
    expect(read(app).log).toContain("blur:draft");
    expect(await probe()).toBe("active:none");
  });

  test("Capacitor's App plugin hears the app state and the links that open the app", async () => {
    const app = await openApp("ios");
    await app.setLifecycle("background");
    await app.setLifecycle("active");
    await app.openWithUrl("openchamber-testbuild://session/7");
    await app.clock?.runFor(100);
    const { log } = read(app);
    for (const entry of ["state:false", "state:true", "url:openchamber-testbuild://session/7"]) expect(log).toContain(entry);
  });
});
