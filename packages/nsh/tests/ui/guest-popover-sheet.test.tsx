import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { guestPopoverSheetState, guestPopoverSheetStates } from "../../src/ui/guest-popover-sheet.states";
import interactions from "../../units/guest-popover-sheet/interactions.json";
import reactDark from "../../units/guest-popover-sheet/react.dark.layout.json";
import reactLight from "../../units/guest-popover-sheet/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "guest-popover-sheet";
const base = guestPopoverSheetState();
const EMPTY_SHEET_HEIGHT = reactLight.nodes.find((node: { testID: string | null }) => node.testID === "panel-sheet")!.bounds.height - base.height;

type Step = { press?: string; hover?: string; key?: string; waitFor?: string };
const scenarios: { id: string; from: string; steps: Step[] }[] = interactions;

async function play(app: App, steps: Step[]) {
  for (const step of steps) {
    if (step.press) await app.press(`id:${step.press}`);
    if (step.hover) await app.hover(`id:${step.hover}`);
    if (step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("GuestPopoverSheet", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, clock: {} });
      await app.wait(266);
      expectHeightsAndFills(app, react);
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });

    for (const { id, from, steps } of scenarios) {
      test(`${id} in ${scheme}`, async () => {
        const app = await openUnit(unit, { colorScheme: scheme, clock: {} }, { state: from });
        await app.wait(266);
        const hovered = steps.find((step) => step.hover)?.hover;
        const closed = steps.some((step) => step.waitFor === `${unit}-open`);
        if (hovered) await expectHoverFill(app, react, hovered);
        else await play(app, steps);
        expect(probeCount(app, "open")).toBe(from === `${unit}-closed` ? 1 : 0);
        expect(probeCount(app, "close")).toBe(closed ? 1 : 0);
        expect(probeCount(app, "host-dialog")).toBe(id === `${unit}-closed-by-host-dialog` ? 1 : 0);
        expect(probeCount(app, "guest-action")).toBe(id === `${unit}-stays-open-after-guest-press` ? 1 : 0);
        expect(app.shows("id:panel-close")).toBe(!closed);
      });
    }
  }

  for (const state of guestPopoverSheetStates) {
    test(`${state.id} respects the owner and fits the viewport`, async () => {
      const app = await openUnit(unit, { width: state.width, clock: {} }, { state: state.id });
      await app.wait(266);
      const visible = state.open && state.owner === "available";
      expect(probeCount(app, "close")).toBe(state.open && !visible ? 1 : 0);
      expect(app.shows("id:panel-close")).toBe(visible);
      if (!visible) return;

      const body = app.layout(`id:${state.id}`);
      const sheet = app.layout("id:panel-sheet");
      const close = app.layout("id:panel-close");
      const title = app.layout("id:panel-title");
      if (state.height === 0) {
        expect(body).toBeNull();
        expect(sheet?.height).toBe(EMPTY_SHEET_HEIGHT);
      } else {
        expect(body?.height).toBe(Math.min(state.height, 496));
      }
      expect(sheet?.width).toBe(Math.min(state.width, 512));
      if (close && title) {
        expect(close.x < title.x).toBe(state.direction === "rtl");
      }
      if (state.content) expect(app.texts()).toContain(state.content);
    });
  }

  test("the sheet and its controls have names and roles", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(`role:dialog[${base.label}]`)?.name).toBe(base.label);
    expect(app.accessibility("id:panel-title")).toMatchObject({ role: "header", name: base.label });
    expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", name: "Close" });
    expect(app.accessibility(`id:${unit}-host-action`)).toMatchObject({ role: "button", name: "Open host dialog" });
    expect(app.accessibility(`id:${unit}-guest-action`)).toMatchObject({ role: "button", name: "Keep preview open" });
    await app.press("id:panel-close");
    expect(app.accessibility(`id:${unit}-open`)).toMatchObject({ role: "button", name: "Open preview" });
  });
});
