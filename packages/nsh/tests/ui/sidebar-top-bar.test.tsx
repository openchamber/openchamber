import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sidebarTopBarStates } from "../../src/ui/sidebar-top-bar.states";
import interactions from "../../units/sidebar-top-bar/interactions.json";
import reactDark from "../../units/sidebar-top-bar/react.dark.layout.json";
import reactLight from "../../units/sidebar-top-bar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const enabled = "sidebar-top-bar-base-action";
const disabled = "sidebar-top-bar-no-drag-action";
const rtl = "sidebar-top-bar-rtl";

describe("SidebarTopBar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sidebar-top-bar", { colorScheme: scheme });
      await app.waitFor(`id:${rtl}`);
      for (const { id, action } of sidebarTopBarStates) {
        const parts = [id, `${id}-start-inset`, `${id}-controls-inset`, `${id}-trailing`, `${id}-actions`];
        if (action === "enabled" || action === "disabled") parts.push(`${id}-action`);
        for (const part of parts) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          const actual = app.layout(`id:${part}`);
          expect(expected).toBeDefined();
          // React lists the slot without actions as a 0 by 0 box. NSH keeps no layout for a box without an area.
          if (expected?.bounds.width === 0 && expected.bounds.height === 0) {
            expect({ part, drawn: actual }).toEqual({ part, drawn: null });
            continue;
          }
          expect({ part, drawn: actual !== null }).toEqual({ part, drawn: true });
          // Around a label the slot is as wide as the text, whose width depends on the font of each app.
          const label = part === `${id}-actions` && action === "long-label";
          if (label) expect(expected?.textBounds?.width).toBeGreaterThan(0);
          const reactText = label ? expected?.textBounds?.width ?? NaN : 0;
          const text = label ? app.layout(`text:${expected?.text}`)?.width ?? NaN : 0;
          expectReactBox({
            id: expected?.testID, part, height: actual?.height, width: (actual?.width ?? NaN) - text,
            fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null,
          }, {
            id: expected?.testID, part, height: expected?.bounds.height, width: (expected?.bounds.width ?? NaN) - reactText, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("sidebar-top-bar");
    await app.waitFor(`id:${rtl}`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("reserves room for the controls and attaches the actions slot on the logical end", async () => {
    const app = await openUnit("sidebar-top-bar");
    await app.waitFor(`id:${rtl}`);
    for (const { id } of sidebarTopBarStates) {
      await app.waitUntil(() => probeCount(app, `slot:${id}`) > 0);
      expect(probeCount(app, `slot:${id}`)).toBe(1);
    }
    expect(app.layout("id:sidebar-top-bar-narrow-controls-inset")?.width).toBe(96);
    expect(app.layout("id:sidebar-top-bar-narrow-trailing")?.width).toBe(4);
    expect(app.layout("id:sidebar-top-bar-no-drag-controls-inset")?.width).toBe(52);
    expect(app.layout(`id:${rtl}-controls-inset`)?.width).toBe(32);
    expect(app.layout(`id:${rtl}-actions`)?.x).toBe(app.layout(`id:${rtl}`)?.x);
  });

  test("leaves the caller's action names and disabled state available to assistive technology", async () => {
    const app = await openUnit("sidebar-top-bar");
    await app.waitFor(`id:${disabled}`);
    expect(app.accessibility(`id:${enabled}`)).toMatchObject({ role: "button", label: "Пошук сесій" });
    expect(app.accessibility(`id:${disabled}`)).toMatchObject({ role: "button", label: "Пошук сесій", disabled: true });
    await expect(app.press(`id:${disabled}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `press:${disabled}`)).toBe(0);
  });

  test("scales the fallback insets and the gap after measured controls with the root font", async () => {
    const app = await openUnit("sidebar-top-bar", {}, { state: "sidebar-top-bar-scaled" });
    await app.waitFor(`id:${rtl}`);
    expect(app.layout("id:sidebar-top-bar-base-start-inset")?.width).toBe(18);
    expect(app.layout("id:sidebar-top-bar-base-controls-inset")?.width).toBe(144);
    expect(app.layout("id:sidebar-top-bar-no-drag-controls-inset")?.width).toBe(56);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("sidebar-top-bar");
      const action = `${from}-action`;
      const selector = `id:${action}`;
      await app.waitFor(selector);
      const idleFill = app.viewStyle(selector)?.backgroundColor;
      let hovered = false;
      for (const step of steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
        if ("hover" in step) {
          hovered = true;
          await app.hover(`id:${step.hover}`);
        }
      }
      if (hovered) {
        expect(app.viewStyle(selector)?.backgroundColor).not.toBe(idleFill);
        expect(probeCount(app, `press:${action}`)).toBe(0);
      } else {
        expect(probeCount(app, `press:${action}`)).toBe(1);
        expect(app.accessibility(selector)?.pressed).toBe("true");
      }
      expect(probeCount(app, `press:${disabled}`)).toBe(0);
    });
  }
});
