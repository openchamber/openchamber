import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { draftKindToggleStates } from "../../src/ui/draft-kind-toggle.states";
import interactions from "../../units/draft-kind-toggle/interactions.json";
import reactDark from "../../units/draft-kind-toggle/react.dark.layout.json";
import reactLight from "../../units/draft-kind-toggle/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "draft-kind-toggle";
const base = `${unit}-base`;
const session = `id:${base}-session`;
const lead = `id:${base}-lead`;
const tooltip = `id:${base}-tooltip`;
const description = "A lead runs a whole direction of work: it hands tasks to its own sessions, checks what comes back and keeps a summary for you.";

function expectSelection(app: App, selectedLead: boolean) {
  expect(app.accessibility(session)?.pressed).toBe(String(!selectedLead));
  expect(app.accessibility(lead)?.pressed).toBe(String(selectedLead));
}

describe("DraftKindToggle", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const state of draftKindToggleStates) {
        if (state.fixture) continue;
        for (const id of [state.id, `${state.id}-session`, `${state.id}-lead`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
          expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
            id, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names the group and both buttons, and describes Lead before opening its hint", async () => {
    const app = await openUnit(unit);
    for (const state of draftKindToggleStates) {
      if (state.fixture) continue;
      expect(app.accessibility(`id:${state.id}`)).toMatchObject({ role: "group", name: "Session type" });
      expect(app.accessibility(`id:${state.id}-session`)).toMatchObject({ role: "button", name: "Session", pressed: "true" });
      expect(app.accessibility(`id:${state.id}-lead`)).toMatchObject({ role: "button", name: "Lead", pressed: "false", description });
    }
    expect(app.shows(tooltip)).toBe(false);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      await app.waitFor(`id:${interaction.from}`);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      switch (interaction.id) {
        case "draft-kind-toggle-hover":
        case "draft-kind-toggle-keyboard-focus":
          expect(app.shows(tooltip)).toBe(true);
          expect(app.texts()).toContain(description);
          expect(app.texts()).toContain("Ctrl + Shift + Alt + L");
          expectSelection(app, false);
          expect(probeCount(app, "select-lead")).toBe(0);
          break;
        case "draft-kind-toggle-keyboard-dismiss":
          await app.waitFor(tooltip, { state: "gone" });
          expectSelection(app, false);
          expect(probeCount(app, "select-lead")).toBe(0);
          break;
        case "draft-kind-toggle-press-lead":
          expectSelection(app, true);
          expect(probeCount(app, "select-lead")).toBe(1);
          expect(probeCount(app, "select-session")).toBe(0);
          break;
        case "draft-kind-toggle-press-session":
        case "draft-kind-toggle-keyboard-select":
          expectSelection(app, false);
          expect(probeCount(app, "select-lead")).toBe(1);
          expect(probeCount(app, "select-session")).toBe(1);
          break;
      }
    });
  }

  test("shows the translated controls and long hint without an unassigned shortcut", async () => {
    const app = await openUnit(`${unit}-translated`, { platform: "linux", clock: {} });
    const arabic = `id:${unit}-arabic`;
    await app.waitFor(arabic);
    expect(app.accessibility(arabic)).toMatchObject({ role: "group", name: "نوع الجلسة" });
    expect(app.accessibility(`${arabic}-session`)).toMatchObject({ role: "button", name: "جلسة", pressed: "false" });
    expect(app.accessibility(`${arabic}-lead`)).toMatchObject({ role: "button", name: "قائد", pressed: "true" });
    await app.hover(`${arabic}-lead`);
    await app.waitFor(`${arabic}-tooltip`);
    expect(app.texts()).toContain("القائد يدير اتجاه عمل كاملاً: يوزّع المهام على جلساته، ويراجع ما يعود، ويحتفظ لك بملخص.");
    expect(app.texts()).not.toContain("Ctrl + Shift + Alt + L");
  });

  test("pointer hover waits to open and a press closes the hint", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await app.hover(lead);
    await app.clock?.runFor(200);
    expect(app.shows(tooltip)).toBe(false);
    await app.waitFor(tooltip);
    await app.press(lead);
    await app.waitFor(tooltip, { state: "gone" });
    expectSelection(app, true);
    expect(probeCount(app, "select-lead")).toBe(1);
  });

  test("touch holds show and dismiss the hint without changing the draft kind", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.longPress(lead);
    await app.waitFor(tooltip);
    expectSelection(app, false);
    expect(probeCount(app, "select-lead")).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(tooltip)).toBe(false);
    await app.press(lead);
    expectSelection(app, true);
    expect(probeCount(app, "select-lead")).toBe(1);
  });

  test("offers no action or keyboard stop in VS Code", async () => {
    const app = await openUnit(`${unit}-vscode`);
    const hidden = `id:${unit}-hidden`;
    expect(app.count("id:fixture")).toBe(1);
    expect(app.texts()).toEqual([]);
    expect(app.count(hidden)).toBe(0);
    expect(app.count(`${hidden}-session`)).toBe(0);
    expect(app.count(`${hidden}-lead`)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, "select-session")).toBe(0);
    expect(probeCount(app, "select-lead")).toBe(0);
  });
});
