import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  applyButtonHint,
  applyButtonLabel,
  spaceApplyButtonOff,
  spaceApplyButtonStates,
  spaceApplyButtonVSCode,
} from "../../src/ui/space-apply-button.states";
import interactions from "../../units/space-apply-button/interactions.json";
import reactDark from "../../units/space-apply-button/react.dark.layout.json";
import reactLight from "../../units/space-apply-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type LayoutNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string;
  states?: { hover?: { background: string | null } };
};

const unit = "space-apply-button";
const base = `${unit}-base`;
const busy = `${unit}-busy`;
const narrow = `${unit}-narrow`;
const tooltip = `id:${base}-tooltip`;
const byId = (id: string) => `id:${id}`;
const visibleStates = spaceApplyButtonStates.filter(({ props }) => props.isSpaceApplicable === true);

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Missing interaction: ${name}`);
  for (const step of interaction.steps) {
    if (step.hover) await app.hover(byId(step.hover));
    else if ("press" in step && step.press) await app.press(byId(step.press));
    else if (step.waitFor) await app.waitFor(byId(step.waitFor));
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    else throw new Error(`Unsupported step for ${name}`);
  }
}

function expectRequest(app: App, id: string, count: number) {
  const state = spaceApplyButtonStates.find((state) => state.id === id);
  if (!state?.props.spaceId) throw new Error(`Missing space ID: ${id}`);
  expect(probeCount(app, `apply:${id}:${state.props.spaceId}`)).toBe(count);
}

describe("SpaceApplyButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's button height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(byId(base));
      const nodes: LayoutNode[] = react.nodes;
      for (const state of spaceApplyButtonStates) {
        const { id, props } = state;
        const expected = nodes.find((node) => node.testID === id);
        expect(Boolean(expected)).toBe(props.isSpaceApplicable === true);
        expect(app.count(byId(id))).toBe(expected ? 1 : 0);
        if (!expected) continue;
        expectReactBox({ id: expected?.testID, height: app.layout(byId(id))?.height }, { id: expected?.testID, height: expected.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(byId(id))?.backgroundColor ?? null }, { id, fill: expected.background });
      }
      expect(app.texts()).toContain(applyButtonLabel);
      for (const node of nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });

    for (const action of ["keyboard-focus", "tooltip-open"]) {
      test(`${action} uses React's hover fill in ${scheme}`, async () => {
        const app = await openUnit(unit, { colorScheme: scheme });
        await app.waitFor(byId(base));
        const nodes: LayoutNode[] = react.nodes;
        const hover = nodes.find((node) => node.testID === base)?.states?.hover;
        expect(hover?.background).toBeDefined();
        await play(app, action);
        expectReactBox({ id: base, hover: app.viewStyle(byId(base))?.backgroundColor ?? null }, { id: base, hover: hover?.background });
        expectRequest(app, base, 0);
      });
    }
  }

  test("names each visible button even when the compact header hides its text", async () => {
    const app = await openUnit(unit);
    await app.waitFor(byId(base));
    for (const { id, props } of visibleStates) {
      expect(app.accessibility(byId(id))).toMatchObject({
        role: "button",
        name: applyButtonLabel,
        disabled: props.busy === true,
      });
    }
    expect(app.layout(byId(narrow))?.width).toBe(30);
    expect(app.viewStyle(byId(busy))?.effectiveOpacity).toBe(0.5);
    await expect(app.press(byId(busy))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expectRequest(app, busy, 0);
  });

  for (const { id } of [spaceApplyButtonOff, spaceApplyButtonVSCode]) {
    test(`hides a normally applicable space in ${id}`, async () => {
      const app = await openUnit(id);
      await app.waitFor(byId(`${id}-frame`));
      expect(app.count(byId(id))).toBe(0);
    });
  }

  test("hover opens the translated hint after its delay", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.waitFor(byId(base));
    expect(app.shows(tooltip)).toBe(false);
    await app.hover(byId(base));
    await app.clock?.runFor(200);
    expect(app.shows(tooltip)).toBe(false);
    await app.waitFor(tooltip);
    expect(app.texts()).toContain(applyButtonHint);
    expect(app.layout(tooltip)?.y).toBe((app.layout(byId(base))?.y ?? 0) + 34);
  });

  test("Escape closes the hovered hint without requesting an apply", async () => {
    const app = await openUnit(unit);
    await app.waitFor(byId(base));
    await play(app, "tooltip-dismissed");
    await app.waitUntil(() => !app.shows(tooltip));
    expectRequest(app, base, 0);
  });

  for (const [action, id] of [
    ["pointer-request", base],
    ["enter-request", base],
    ["space-request", narrow],
  ] as const) {
    test(`${action} requests the focused or pressed space exactly once`, async () => {
      const app = await openUnit(unit);
      await app.waitFor(byId(base));
      await play(app, action);
      expectRequest(app, id, 1);
      expectRequest(app, busy, 0);
      expectRequest(app, id === base ? narrow : base, 0);
      if (action === "pointer-request") await app.waitUntil(() => !app.shows(tooltip));
    });
  }

  test("other enabled states pass their own space ID", async () => {
    const app = await openUnit(unit);
    await app.waitFor(byId(base));
    for (const { id } of visibleStates.filter(({ id }) => id !== base && id !== busy && id !== narrow)) {
      await app.press(byId(id));
      await app.waitFor(byId(`${id}-requested`));
      expectRequest(app, id, 1);
    }
  });
});
