import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { GATE_ID } from "../../src/ui/open-code-compatibility-gate.states";
import reactDark from "../../units/open-code-compatibility-gate/react.dark.layout.json";
import reactLight from "../../units/open-code-compatibility-gate/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const openState = (state: string) => openUnit(GATE_ID, {}, { state });
const id = (part: string) => `id:${GATE_ID}-${part}`;
const recovery = `id:${GATE_ID}`;
const title = "OpenCode v2 required";

const expectBlocked = async (app: App) => {
  await app.waitFor(recovery);
  expect(app.count(id("app"))).toBe(0);
};

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`recovery and its version badge match React in ${scheme}`, async () => {
    const app = await openUnit(GATE_ID, { colorScheme: scheme });
    const ids = [GATE_ID, `${GATE_ID}-versions`];
    for (const id of ids) expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
    await expectBlocked(app);
    expectHeightsAndFills(app, reference, ids);
  });
}

test("confirmed v1 replaces the app, dismisses the startup overlay, and names its installation guide", async () => {
  const app = await openState("managed");
  await expectBlocked(app);
  expect(app.accessibility(recovery)?.label).toBe(title);
  expect(app.texts()).toContain("1.18.30");
  expect(probeCount(app, "dismiss-loading")).toBe(1);
  expect(probeCount(app, "compatibility-http")).toBe(1);
  expect(app.accessibility(id("guide"))?.role).toBe("link");
  expect(app.accessibility(id("guide"))?.label).toBe("Installation guide");
  await app.press(id("guide"));
  expect(app.openedUrls()).toEqual(["https://opencode.ai/download"]);
});

test("the bundled guide points to OpenChamber releases, and no-version has no badge", async () => {
  const bundled = await openState("bundled");
  await bundled.waitFor(id("guide"));
  await bundled.press(id("guide"));
  expect(bundled.openedUrls()).toEqual(["https://github.com/openchamber/openchamber/releases/latest"]);
  const missing = await openState("no-version");
  await expectBlocked(missing);
  expect(missing.count(id("versions"))).toBe(0);
});

test("the app stays mounted while the compatibility read runs and after a v2 answer", async () => {
  const app = await openState("pending");
  expect(app.count(id("app"))).toBe(1);
  await app.press(id("complete-check"));
  expect(app.count(id("app"))).toBe(1);
  expect(probeCount(app, "app-mounted")).toBe(1);
});

for (const state of ["prefetched", "prefetch-failed"]) {
  test(`${state} applies its confirmed verdict without a redundant gate request`, async () => {
    const app = await openState(state);
    await expectBlocked(app);
    expect(probeCount(app, "compatibility-http")).toBe(state === "prefetched" ? 0 : 1);
    expect(probeCount(app, state === "prefetched" ? "prefetched-http-consumed" : "prefetch-http-401")).toBe(1);
    expect(app.texts()).toContain("1.18.30");
  });
}

test("turning the gate on rechecks without remounting a compatible application", async () => {
  const app = await openState("disabled");
  expect(probeCount(app, "compatibility-http")).toBe(0);
  await app.press(id("enable"));
  expect(probeCount(app, "compatibility-http")).toBe(1);
  await app.press(id("disable"));
  await app.press(id("enable"));
  expect(probeCount(app, "compatibility-http")).toBe(2);
  expect(probeCount(app, "app-mounted")).toBe(1);
  expect(app.count(id("app"))).toBe(1);
});

for (const state of ["read-failed", "unavailable"]) {
  test(`${state} keeps connection recovery until a new connection provides a verdict`, async () => {
    const app = await openState(state);
    expect(app.count(id("app"))).toBe(1);
    await app.press(id("connect-v1"));
    await expectBlocked(app);
    expect(app.texts()).toContain("1.18.32");
    await app.press(id("connect-v2"));
    await app.waitFor(id("app"));
    expect(app.count(recovery)).toBe(0);
  });
}

test("a stale compatible result cannot dismiss recovery after a runtime switch", async () => {
  const app = await openState("pending");
  await app.press(id("switch-runtime"));
  await expectBlocked(app);
  await app.press(id("complete-check"));
  expect(app.texts()).toContain("1.18.32");
  expect(app.count(id("app"))).toBe(0);
});

test("install holds both actions disabled and reloads only after the host succeeds", async () => {
  const app = await openState("installable");
  await app.waitFor(id("install"));
  expect(app.accessibility(id("install"))?.label).toBe("Update to OpenCode v2");
  await app.press(id("install"));
  expect(app.enabled(id("install"))).toBe(false);
  expect(app.enabled(id("check"))).toBe(false);
  expect(app.accessibility(id("install"))?.label).toBe("Installing OpenCode v2…");
  expect(probeCount(app, "recovery:install-v2")).toBe(1);
  expect(probeCount(app, "reload")).toBe(0);
  await app.press(id("complete-recovery"));
  expect(probeCount(app, "reload")).toBe(1);
});

for (const [state, action] of [["install-failed", "install"], ["check-unavailable", "check"]] as const) {
  test(`${state} preserves known v1 and leaves retry available`, async () => {
    const app = await openState(state);
    await app.waitFor(id(action));
    await app.press(id(action));
    await app.waitFor(id("error"));
    expect(app.accessibility(id("error"))?.role).toBe("alert");
    expect(app.enabled(id(action))).toBe(true);
    expect(app.texts()).toContain("1.18.30");
    expect(app.count(id("app"))).toBe(0);
    expect(probeCount(app, "reload")).toBe(0);
    await app.press(id("retry-ready"));
    await app.press(id("check"));
    expect(app.count(id("error"))).toBe(0);
    expect(app.texts()).toContain("1.18.31");
  });
}

test("Check again refreshes v1 and offers install without restart or application bootstrap", async () => {
  const app = await openState("managed");
  await app.waitFor(id("check"));
  await app.press(id("check"));
  expect(app.texts()).toContain("1.18.31");
  expect(app.count(id("error"))).toBe(0);
  expect(app.count(id("app"))).toBe(0);
  expect(app.accessibility(id("install"))?.label).toBe("Update to OpenCode v2");
  expect(probeCount(app, "restart-requested")).toBe(0);
  expect(probeCount(app, "reload")).toBe(0);
});

test("restarting after a v2 result holds the gate and blocks rechecks until restart settles", async () => {
  const app = await openState("restart-pending");
  await app.waitFor(id("check"));
  await app.press(id("check"));
  expect(app.accessibility(id("check"))?.label).toBe("Reconnecting…");
  expect(probeCount(app, "restart-requested")).toBe(1);
  expect(probeCount(app, "reload")).toBe(0);
  await app.press(id("connect-v2"));
  expect(app.count(id("app"))).toBe(0);
  await app.press(id("complete-recovery"));
  expect(probeCount(app, "reload")).toBe(1);
});

test("the previous runtime's Check again result cannot replace the current version", async () => {
  const app = await openState("reconnect-pending");
  await app.waitFor(id("check"));
  await app.press(id("check"));
  expect(app.enabled(id("check"))).toBe(false);
  await app.press(id("switch-runtime"));
  await app.waitFor("text:1.18.32");
  await app.press(id("complete-stale-recovery"));
  expect(app.texts()).toContain("1.18.32");
  expect(app.texts()).not.toContain("1.18.31");
  expect(app.enabled(id("check"))).toBe(true);
});

test("only desktop recovery offers the machine switcher", async () => {
  const browser = await openState("managed");
  await expectBlocked(browser);
  expect(browser.count(id("switch-machine"))).toBe(0);
  const desktop = await openState("desktop-incompatible");
  await expectBlocked(desktop);
  expect(desktop.accessibility(id("switch-machine"))?.label).toBe("Switch machine");
  expect(desktop.enabled(id("switch-machine"))).toBe(true);
});

test("an outdated v2 shows a v2 minimum and the matching binary", async () => {
  const app = await openState("outdated");
  await expectBlocked(app);
  expect(app.accessibility(recovery)?.label).toBe("Update OpenCode");
  expect(app.texts().join(" ")).toContain("requires OpenCode 2.0.15 or newer");
  expect(app.texts()).toContain("2.0.15+");
  expect(app.texts()).toContain("/work/bin/opencode");
  expect(app.texts()).not.toContain(title);
});

for (const state of ["desktop-ready", "desktop-incompatible", "desktop-old-bridge"]) {
  test(`${state} uses the host's final compatibility verdict`, async () => {
    const app = await openState(state);
    expect(probeCount(app, "native-readiness")).toBe(1);
    expect(probeCount(app, "compatibility-http")).toBe(state === "desktop-ready" ? 0 : 1);
    if (state === "desktop-ready") expect(app.count(id("app"))).toBe(1);
    else await expectBlocked(app);
  });
}

test("switching remote cannot reuse an in-flight local readiness verdict", async () => {
  const app = await openState("desktop-switch-pending");
  expect(app.count(id("app"))).toBe(1);
  await app.press(id("switch-runtime"));
  await expectBlocked(app);
  await app.press(id("complete-check"));
  expect(app.texts()).toContain("1.18.32");
  expect(probeCount(app, "compatibility-http")).toBe(1);
});
