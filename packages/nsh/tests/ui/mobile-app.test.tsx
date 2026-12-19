import { expect, test } from "nsh/test";
import { PROBE_KEY } from "../../harness/probe";

import { MOBILE_APP_ID, MOBILE_FIXTURE_MACHINE } from "../../src/ui/mobile-app.states";
import dark from "../../units/mobile-app/react.dark.layout.json";
import light from "../../units/mobile-app/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const part = (name: string) => `id:${MOBILE_APP_ID}-${name}`;
const state = (name: string) => openUnit(MOBILE_APP_ID, { width: 1280, height: 1100 }, { state: name });

for (const [scheme, reference] of [["light", light], ["dark", dark]] as const) {
  test(`the font wait has the same splash frame as React in ${scheme}`, async () => {
    const app = await openUnit(MOBILE_APP_ID, { colorScheme: scheme, height: 1100 });
    const ids = [MOBILE_APP_ID, `${MOBILE_APP_ID}-frame`];
    for (const id of ids) {
      expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
      await app.waitFor(`id:${id}`);
    }
    expectHeightsAndFills(app, reference, ids);
  });
}

test("hosted mobile waits before showing an unreachable-server message", async () => {
  const waiting = await state("web-waiting");
  expect(waiting.texts()).not.toContain("Unable to reach server");
  expect(waiting.count(part("shell"))).toBe(0);
  const recovery = await state("web-recovery");
  expect(recovery.texts()).toContain("Unable to reach server");
  expect(recovery.count(part("cancel"))).toBe(0);
});

test("native recovery offers cancellation and returns to connection selection", async () => {
  const app = await state("native-recovery");
  expect(app.texts()).toContain("Could not connect to the saved server. Check that it is running, or pick another machine.");
  expect(app.accessibility(part("cancel"))?.role).toBe("button");
  await app.press(part("cancel"));
  expect(probeCount(app, "cancel")).toBe(1);
  expect(app.count(part("cancel"))).toBe(0);
  expect(app.count(part("shell"))).toBe(0);
});

test("a pending automatic connection names its saved machine without opening chat", async () => {
  const app = await state("auto-connect");
  expect(app.texts()).toContain(MOBILE_FIXTURE_MACHINE);
  expect(app.count(part("shell"))).toBe(0);
  expect(app.count(part("cancel"))).toBe(0);
});

test("reconnecting retains the chat shell and does not return to the splash", async () => {
  const app = await state("reconnecting");
  expect(app.count(part("shell"))).toBe(1);
  expect(app.count(part("chat"))).toBe(1);
  expect(app.texts()).not.toContain("Unable to reach server");
});

test("one-panel layout closes the sidebar for the workspace and Back restores it", async () => {
  const app = await openUnit(MOBILE_APP_ID, { width: 1280, height: 1100, clock: {} }, { state: "one-panel" });
  const lastInsets = () => app.storage()[PROBE_KEY]?.split("\n").filter(call => call.startsWith("insets:")).at(-1);
  expect(app.layout(part("sidebar"))?.width).toBe(320);
  await app.press(part("open-workspace"));
  await app.clock?.runFor(200);
  expect(lastInsets()).toBe("insets:0:380");
  expect(app.shows(part("sidebar"))).toBe(false);
  expect(app.layout(part("workspace"))?.width).toBe(380);
  expect(probeCount(app, "panel:left:false")).toBe(1);
  expect(probeCount(app, "panel:right:true")).toBe(1);
  await app.keyboard.press("f6");
  await app.clock?.runFor(200);
  expect(lastInsets()).toBe("insets:320:0");
  expect(app.shows(part("workspace"))).toBe(false);
  expect(app.layout(part("sidebar"))?.width).toBe(320);
});

test("roomy tablets can keep both panels visible", async () => {
  const app = await state("two-panels");
  await app.press(part("open-workspace"));
  expect(app.layout(part("sidebar"))?.width).toBe(320);
  expect(app.layout(part("workspace"))?.width).toBe(380);
  expect(probeCount(app, "insets:320:380")).toBe(1);
  expect(probeCount(app, "panel:left:false")).toBe(0);
});
