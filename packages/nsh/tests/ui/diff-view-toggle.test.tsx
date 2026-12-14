import { describe, expect, test } from "nsh/test";

import { diffViewToggleStates } from "../../src/ui/diff-view-toggle.states";
import interactions from "../../units/diff-view-toggle/interactions.json";
import reactDark from "../../units/diff-view-toggle/react.dark.layout.json";
import reactLight from "../../units/diff-view-toggle/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "diff-view-toggle";
const label = "Visualização lado a lado";
const narrowTooltip = "id:diff-view-toggle-narrow-tooltip";
const mobileTrigger = "id:diff-view-toggle-narrow-trigger";

describe("DiffViewToggle", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const ids = diffViewToggleStates.flatMap(({ id }) => [id, `${id}-frame`, `${id}-trigger`]);
      for (const id of ids) {
        expect(react.nodes.filter((node: { testID: string | null }) => node.testID === id)).toHaveLength(1);
      }
      expectHeightsAndFills(app, react, ids);
      await expectHoverFill(app, react, "diff-view-toggle-unified");
      await expectHoverFill(app, react, "diff-view-toggle-base");
    });
  }

  test("each mode is an enabled toggle button with the same translated name", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.accessibility("id:diff-view-toggle-base")?.name === label);
    for (const { id, props } of diffViewToggleStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "button", name: label, pressed: String(props.mode === "side-by-side"), disabled: false,
      });
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { clock: {} });
      const source = diffViewToggleStates.find((state) => state.id === from);
      if (!source) throw new Error(`Unknown starting state: ${from}`);
      const target = `id:${from}`;
      const start = source.props.mode;
      const next = start === "side-by-side" ? "unified" : "side-by-side";
      await app.waitUntil(() => app.accessibility(target)?.name === label);
      expect(app.shows(`id:${from}-tooltip`)).toBe(false);

      for (const step of steps) {
        if ("hover" in step && step.hover) {
          await app.hover(`id:${step.hover}`);
          await app.clock?.runFor(200);
          expect(app.shows(`id:${from}-tooltip`)).toBe(false);
        }
        if ("waitFor" in step && step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          expect(app.texts()).toContain(label);
        }
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
      }

      const activated = steps.some((step) => "key" in step ? step.key === "Enter" || step.key === "Space" : !!step.press);
      if (steps.some((step) => "key" in step && step.key === "Tab")) {
        expect(probeCount(app, `${from}:focus`)).toBe(1);
      }
      expect(probeCount(app, `${from}:${next}`)).toBe(Number(activated));
      expect(probeCount(app, `${from}:${start}`)).toBe(0);
      expect(probeCount(app, `${from}:parent`)).toBe(0);
      expect(app.accessibility(target)?.pressed).toBe(String((activated ? next : start) === "side-by-side"));

      if (id === "diff-view-toggle-translated-tooltip") {
        const texts = app.texts();
        for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
        const button = app.layout(target);
        expect(button).not.toBeNull();
        expect(app.layout(narrowTooltip)?.y).toBe((button?.y ?? 0) + (button?.height ?? 0) + 6);
      }
      if (id === "diff-view-toggle-click-dismisses-tooltip") {
        await app.waitFor(narrowTooltip, { state: "gone" });
      }
    });
  }

  test("a long press shows the translation without requesting a mode change", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.waitUntil(() => app.accessibility("id:diff-view-toggle-narrow")?.name === label);
    await app.longPress(mobileTrigger);
    await app.waitFor(narrowTooltip);
    expect(app.texts()).toContain(label);
    expect(probeCount(app, "diff-view-toggle-narrow:side-by-side")).toBe(0);
    expect(probeCount(app, "diff-view-toggle-narrow:parent")).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(narrowTooltip)).toBe(false);
  });
});
