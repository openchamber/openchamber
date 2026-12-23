import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { mobileSidebarFocusChipStates } from "../../src/ui/mobile-sidebar-focus-chip.states";
import reactDark from "../../units/mobile-sidebar-focus-chip/react.dark.layout.json";
import reactLight from "../../units/mobile-sidebar-focus-chip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-sidebar-focus-chip";
const base = `${unit}-base`;
const live = `id:${unit}-live`;
const frenchLabel = "Afficher toutes les sessions";

describe("MobileSidebarFocusChip", () => {
  test("a list opened without focus has no chip or clear action", async () => {
    const app = await openUnit(unit, {}, { interactive: "true" });
    expect(app.count(live)).toBe(0);
    expect(probeCount(app, "interactive-clear")).toBe(0);
  });

  test("focusing the list shows its section and pressing the chip returns to all sessions", async () => {
    const app = await openUnit(unit, {}, { interactive: "true" });
    await app.press("id:focus-list");
    expect(app.accessibility(live)).toMatchObject({ role: "button", name: "Show all sessions", disabled: false });
    expect(app.count(`${live} >> text:Waiting on me`)).toBe(1);
    await app.press(live);
    expect(app.count(live)).toBe(0);
    expect(probeCount(app, "interactive-clear")).toBe(1);
  });

  test("clearing focus when the list closes removes the chip without invoking its action", async () => {
    const app = await openUnit(unit, {}, { interactive: "true" });
    await app.press("id:focus-list");
    await app.waitFor(live);
    await app.press("id:reset-list");
    expect(app.count(live)).toBe(0);
    expect(probeCount(app, "interactive-clear")).toBe(0);
  });

  test("the phone chip keeps the 36-point touch target and clears focus on a tap", async () => {
    const app = await openUnit(unit, { platform: "ios", width: 390, height: 844 }, { interactive: "true" });
    await app.press("id:focus-list");
    expect(app.layout(live)?.height).toBe(36);
    await app.press(live);
    expect(app.count(live)).toBe(0);
    expect(probeCount(app, "interactive-clear")).toBe(1);
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      for (const { id } of mobileSidebarFocusChipStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (id.endsWith("-empty")) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
        expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: frenchLabel, disabled: false });
      }
    });
  }

  test("shows React's translated text", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    const labels = reactLight.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text] : []);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(app.texts()).toContain(label);
  });

  for (const action of ["hover", "focus", "press", "enter", "space"]) {
    test(`the chip responds to ${action}`, async () => {
      const app = await openUnit(unit);
      const selector = `id:${base}`;
      await app.waitFor(selector);
      if (action === "press") await app.press(selector);
      else if (action === "hover") await app.hover(selector);
      else {
        await app.keyboard.press("tab");
        expect(probeCount(app, `focus:${base}`)).toBe(1);
        if (action !== "focus") await app.keyboard.press(action);
      }

      const cleared = action !== "focus" && action !== "hover";
      for (const state of mobileSidebarFocusChipStates) {
        expect(probeCount(app, `clear:${state.id}`)).toBe(cleared && state.id === base ? 1 : 0);
        expect(app.count(`id:${state.id}`)).toBe(!cleared && state.props.focus ? 1 : 0);
      }
      if (action === "hover") {
        const node = reactLight.nodes.find((entry: { testID: string | null }) => entry.testID === base);
        expect(node?.states.hover.background).toBeDefined();
        expectReactBox({ id: base, hover: app.viewStyle(selector)?.backgroundColor ?? null }, { id: base, hover: node?.states.hover.background });
      }
    });
  }
});
