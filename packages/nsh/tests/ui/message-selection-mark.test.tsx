import { matchesReactColor } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { messageSelectionMarkStates } from "../../src/ui/message-selection-mark.states";
import interactions from "../../units/message-selection-mark/interactions.json";
import reactDark from "../../units/message-selection-mark/react.dark.layout.json";
import reactLight from "../../units/message-selection-mark/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceDump, ReferenceNode } from "../helpers/reference-a";

const unit = "message-selection-mark";
const states = messageSelectionMarkStates;
const reference = { light: reactLight, dark: reactDark } satisfies Record<"light" | "dark", ReferenceDump>;
const prompt = `${unit}-prompt-unselected`;
const isVisible = (state: (typeof states)[number]) => state.selected !== null && state.props.showCheckbox !== false;
const checkbox = (id: string) => `id:${id}-checkbox`;
const probeName = ({ id, props }: (typeof states)[number]) => `${id}:${props.sessionId}:${props.unitKey}`;
const labels = { prompt: "تحديد الطلب", answer: "تحديد الرد" };
const keys = new Map([["Tab", "tab"], ["Enter", "return"], ["Space", "space"]]);

describe("MessageSelectionMark", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`frames and visible marks have React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const ids = states.flatMap((state) => isVisible(state)
        ? [`${state.id}-frame`, state.id, `${state.id}-checkbox`]
        : [`${state.id}-frame`]);
      for (const id of ids) {
        expect(reference[scheme].nodes.some((node: ReferenceNode) => node.testID === id)).toBe(true);
      }
      expectHeightsAndFills(app, reference[scheme], ids);
      for (const { id } of states.filter(isVisible)) {
        const node = reference[scheme].nodes.find((entry: ReferenceNode) => entry.testID === `${id}-checkbox`);
        const bounds = app.layout(checkbox(id));
        expect({ id, x: bounds?.x, y: bounds?.y }).toEqual({ id, x: node?.bounds.x, y: node?.bounds.y });
      }
      for (const state of states.filter((entry) => !isVisible(entry))) {
        expect(app.count(`id:${state.id}`)).toBe(0);
        expect(reference[scheme].nodes.some((node: ReferenceNode) => node.testID === `${state.id}-checkbox`)).toBe(false);
      }
    });
  }

  test("paints no text and exposes the translated name and checked state of each checkbox", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.accessibility(checkbox(prompt))?.name === labels.prompt);
    for (const node of reactLight.nodes) {
      if (node.text) expect(app.texts()).toContain(node.text);
    }
    expect(app.texts()).toEqual([]);
    for (const state of states) {
      const selector = checkbox(state.id);
      if (isVisible(state)) {
        expect(app.accessibility(selector)).toMatchObject({
          role: "checkbox",
          name: labels[state.props.kind],
          disabled: false,
          checked: String(state.selected),
        });
        expect(app.shows(`${selector}-mark`)).toBe(state.selected);
      } else {
        expect(app.count(selector)).toBe(0);
      }
    }
  });

  test("each visible checkbox toggles once and sends its session and unit key", async () => {
    const app = await openUnit(unit);
    for (const state of states.filter(isVisible)) {
      const selector = checkbox(state.id);
      const previous = app.accessibility(selector)?.checked;
      await app.press(selector);
      expect(probeCount(app, probeName(state))).toBe(1);
      expect(app.accessibility(selector)?.checked).toBe(previous === "true" ? "false" : "true");
    }
    for (const state of states.filter((entry) => !isVisible(entry))) {
      expect(app.count(checkbox(state.id))).toBe(0);
      expect(probeCount(app, probeName(state))).toBe(0);
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit);
      const state = states.find(({ id }) => id === interaction.from);
      if (!state) throw new Error(`Unknown starting state: ${interaction.from}`);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
      }

      const toggled = interaction.steps.some((step) => "press" in step && step.press || "key" in step && step.key === "Space");
      const selector = checkbox(state.id);
      expect(probeCount(app, probeName(state))).toBe(toggled ? 1 : 0);
      expect(app.accessibility(selector)?.checked).toBe(String(toggled ? !state.selected : state.selected));
      if (interaction.steps.some((step) => "hover" in step || "key" in step && step.key === "Tab")) {
        const node: ReferenceNode | undefined = reference.light.nodes.find((entry: ReferenceNode) => entry.testID === `${state.id}-checkbox`);
        expect(node?.states?.hover?.background).toBeTruthy();
        await app.waitUntil(() => matchesReactColor(app.viewStyle(selector)?.backgroundColor, node?.states?.hover?.background));
      }
    });
  }
});
