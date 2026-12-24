import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { zonePaneStates } from "../../src/ui/zone-pane.states";
import interactions from "../../units/zone-pane/interactions.json";
import reactDark from "../../units/zone-pane/react.dark.layout.json";
import reactLight from "../../units/zone-pane/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const retained = "zone-pane-guest-hidden";
const shown = "zone-pane-guest-shown";
const toggle = "zone-pane-toggle";
const button = (id: string) => `id:${id}-action`;

describe("ZonePane", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every pane has React's height and fill (${scheme})`, async () => {
      const app = await openUnit("zone-pane", { colorScheme: scheme });
      for (const { id } of zonePaneStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React did not render ${id}`);
        expectReactBox({
          id,
          height: app.layout(`id:${id}`)?.height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, { id, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("draws React's text, including the narrow and RTL panes", async () => {
    const app = await openUnit("zone-pane");
    for (const id of ["zone-pane-narrow-label", "zone-pane-rtl-label"]) {
      expect(reactLight.nodes.find((node: { testID: string | null }) => node.testID === id)?.text).toBeTruthy();
    }
    await app.waitFor("id:zone-pane-rtl-label");
    expectReactTexts(app, reactLight.nodes);
  });

  test("descendants read the docked surface, exposure, closing state and paused clock independently", async () => {
    const app = await openUnit("zone-pane");
    const markers = [
      "open-docked-interactive-settled-running",
      "opening-docked-noninteractive-settled-running",
      "closing-docked-interactive-closing-paused",
      "inactive-docked-interactive-settled-paused",
      "closed-docked-noninteractive-settled-paused",
      "hidden-docked-interactive-settled-paused",
      "parent-paused-docked-interactive-settled-paused",
    ];
    for (const marker of markers) expect(app.count(`id:zone-pane-${marker}`)).toBe(1);
  });

  test("the hidden guest keeps its layout, stays out of accessibility, and cannot be pressed", async () => {
    const app = await openUnit("zone-pane");
    expect(app.layout(`id:${retained}`)?.height).toBe(40);
    expect(app.layout(button(retained))?.height).toBe(32);
    expect(app.viewStyle(`id:${retained}`)?.effectiveOpacity).toBe(0);
    expect(app.accessibility(button(retained))).toBeNull();
    expect(app.accessibility(button(shown))).toMatchObject({ role: "button", name: "Refresh" });
    expect(app.accessibility(`id:${toggle}`)).toMatchObject({ role: "button", name: "Open" });
    try {
      await app.press(button(retained));
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      expect(["ERR_NSH_TEST_DISABLED", "ERR_NSH_TEST_COVERED", "ERR_NSH_TEST_NOT_FOUND"]).toContain(code);
    }
    expect(probeCount(app, `${retained}-action`)).toBe(0);
    expect(probeCount(app, `${retained}-mount`)).toBe(1);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("zone-pane");
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const revealed = id.startsWith("zone-pane-guest-revealed");
      expect(probeCount(app, toggle)).toBe(revealed ? 1 : 0);
      expect(probeCount(app, `${retained}-action`)).toBe(revealed ? 1 : 0);
      expect(probeCount(app, `${shown}-action`)).toBe(revealed ? 0 : 1);
      expect(probeCount(app, `${retained}-mount`)).toBe(1);
      expect(probeCount(app, `${retained}-unmount`)).toBe(0);
      expect(app.viewStyle(`id:${retained}`)?.effectiveOpacity).toBe(revealed ? 1 : 0);
      if (revealed) {
        expect(app.accessibility(button(retained))).toMatchObject({ role: "button", name: "Refresh" });
        expect(app.accessibility(button(shown))).toBeNull();
        expect(app.accessibility(`id:${toggle}`)).toMatchObject({ role: "button", name: "Close" });
      }
    });
  }
});
