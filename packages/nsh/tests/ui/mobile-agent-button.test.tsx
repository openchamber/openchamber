import { describe, expect, test } from "nsh/test";

import { mobileAgentButtonAuto, mobileAgentButtonEmpty, mobileAgentButtonStates } from "../../src/ui/mobile-agent-button.states";
import reactDark from "../../units/mobile-agent-button/react.dark.layout.json";
import reactLight from "../../units/mobile-agent-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "mobile-agent-button";
const base = "mobile-agent-button-base";
const unavailable = "mobile-agent-button-unavailable";
const rtl = "mobile-agent-button-rtl";

describe("MobileAgentButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      expectHeightsAndFills(app, react);
      for (const { id } of mobileAgentButtonStates) {
        expect(app.shows(`id:${id}`)).toBe(true);
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
      }
    });

    test(`draws every label in React's color, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of mobileAgentButtonStates) {
        const node = react.nodes.find((entry: { testID: string | null }) => entry.testID === id);
        expect({ id, color: app.spanStyle(`id:${id} >> text:${node?.text}`).color }).toEqual({ id, color: node?.color });
      }
    });

    test(`takes React's hover fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await expectHoverFill(app, react, base);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names each control, including the translated unavailable state", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.accessibility(`id:${rtl}`)?.name.startsWith("الوكيل ") === true);
    for (const { id, sessionAgentName, catalog, noSession } of mobileAgentButtonStates) {
      const name = catalog === "missing"
        ? `الوكيل "⁨${sessionAgentName}⁩" غير متاح في مجلد هذه الجلسة. اختر وكيلًا آخر.`
        : sessionAgentName === "audit" && !noSession ? "Audit" : "Build";
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name, disabled: false });
      expect(app.shows(`id:${id}-warning`)).toBe(catalog === "missing");
    }
    const empty = await openUnit(mobileAgentButtonEmpty.id);
    expect(empty.accessibility(`id:${mobileAgentButtonEmpty.id}`)).toMatchObject({
      role: "button", name: "Select agent", disabled: false,
    });
  });

  test("a tap cycles once and clears the warning when the next agent is available", async () => {
    const app = await openUnit(unit);
    await app.press(`id:${unavailable}`);
    expect(probeCount(app, `${unavailable}:onCycleAgent`)).toBe(1);
    expect(probeCount(app, `${unavailable}:onOpenAgentPanel`)).toBe(0);
    expect(app.accessibility(`id:${unavailable}`)?.name).toBe("Build");
    expect(app.shows(`id:${unavailable}-warning`)).toBe(false);
  });

  test("a selected custom agent cycles to Build while a draft already uses the default label", async () => {
    const app = await openUnit(unit);
    const custom = "mobile-agent-button-custom";
    const draft = "mobile-agent-button-new-draft";
    expect(app.accessibility(`id:${custom}`)?.name).toBe("Audit");
    expect(app.accessibility(`id:${draft}`)?.name).toBe("Build");
    await app.press(`id:${custom}`);
    expect(probeCount(app, `${custom}:onCycleAgent`)).toBe(1);
    expect(app.accessibility(`id:${custom}`)?.name).toBe("Build");
  });

  test("a long press opens the picker once without also cycling", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.longPress(`id:${base}`);
    expect(probeCount(app, `${base}:onOpenAgentPanel`)).toBe(1);
    expect(probeCount(app, `${base}:onCycleAgent`)).toBe(0);
    await app.press(`id:${base}`);
    expect(probeCount(app, `${base}:onOpenAgentPanel`)).toBe(1);
    expect(probeCount(app, `${base}:onCycleAgent`)).toBe(1);
  });

  test("moving off the button before the hold ends cancels the gesture", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.drag(`id:${base}`, { x: 120, y: 0 }, { hold: 100 });
    await app.wait(500);
    expect(probeCount(app, `${base}:onOpenAgentPanel`)).toBe(0);
    expect(probeCount(app, `${base}:onCycleAgent`)).toBe(0);
  });

  test("hovering an unavailable agent shows its full warning in the desktop hint", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.waitUntil(() => app.accessibility(`id:${unavailable}`)?.name.startsWith("الوكيل ") === true);
    const title = app.accessibility(`id:${unavailable}`)?.name;
    expect(app.texts()).not.toContain(title);
    await app.hover(`id:${unavailable}`);
    await app.waitUntil(() => app.texts().some((text) => text === title));
  });

  test("Tab reaches the control, and Enter and Space preserve the pointer-only actions", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    await app.keyboard.press("tab");
    expect(probeCount(app, `${base}:focus`)).toBe(1);
    await app.keyboard.press("enter");
    await app.keyboard.press("space");
    expect(probeCount(app, `${base}:onOpenAgentPanel`)).toBe(0);
    expect(probeCount(app, `${base}:onCycleAgent`)).toBe(0);
  });

  test("Auto takes the button out of the layout and prevents interaction", async () => {
    const app = await openUnit(mobileAgentButtonAuto.id);
    expect(app.count(`id:${mobileAgentButtonAuto.id}`)).toBe(0);
    await expect(app.press(`id:${mobileAgentButtonAuto.id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, `${mobileAgentButtonAuto.id}:onCycleAgent`)).toBe(0);
    expect(probeCount(app, `${mobileAgentButtonAuto.id}:onOpenAgentPanel`)).toBe(0);
  });
});
