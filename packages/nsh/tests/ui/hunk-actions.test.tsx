import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { hunkActionsStates } from "../../src/ui/hunk-actions.states";
import interactions from "../../units/hunk-actions/interactions.json";
import reactDark from "../../units/hunk-actions/react.dark.layout.json";
import reactLight from "../../units/hunk-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const labels = {
  discard: (number: number) => `Stück ${number} verwerfen`,
  stage: (number: number) => `Stück ${number} zu Staging hinzufügen`,
  unstage: (number: number) => `Stück ${number} aus Staging entfernen`,
};

const tooltipText = new Map([
  ["hunk-actions-open-stage-tooltip", "Diese Änderung zu Staging hinzufügen"],
  ["hunk-actions-open-narrow-tooltip", "Diese Änderung zu Staging hinzufügen"],
  ["hunk-actions-open-unstage-tooltip", "Diese Änderung aus Staging entfernen"],
  ["hunk-actions-open-disabled-discard-tooltip", "Diese Änderung verwerfen"],
]);

const presses = new Map([
  ["hunk-actions-keyboard-discard-and-stage", ["hunk-actions-base:0:discard", "hunk-actions-base:0:stage"]],
  ["hunk-actions-press-stage", ["hunk-actions-revealed:1:stage"]],
  ["hunk-actions-press-discard", ["hunk-actions-rtl:2:discard"]],
  ["hunk-actions-press-unstage", ["hunk-actions-staged:0:unstage"]],
]);

const firstButton = "id:hunk-actions-base-discard";
const firstLabel = labels.discard(1);

describe("HunkActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("hunk-actions", { colorScheme: scheme });
      for (const { id } of hunkActionsStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts with no tooltips open at rest", async () => {
    const app = await openUnit("hunk-actions");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toEqual([]);
  });

  test("each capsule exposes its own numbered actions, with no overflow menu", async () => {
    const app = await openUnit("hunk-actions");
    await app.waitUntil(() => app.accessibility(firstButton)?.name === firstLabel);
    expect(app.count("role:menu")).toBe(0);
    for (const { id, props } of hunkActionsStates) {
      const { index, staged, disabled, busyHunk } = props;
      const actions = staged ? ["unstage"] as const : ["discard", "stage"] as const;
      const absent = staged ? ["discard", "stage"] : ["unstage"];
      for (const action of absent) expect(app.count(`id:${id}-${action}`)).toBe(0);
      for (const action of actions) {
        expect(app.accessibility(`id:${id}-${action}`)).toMatchObject({
          role: "button",
          name: labels[action](index + 1),
          disabled: disabled || busyHunk !== null,
        });
      }
    }
  });

  test("the mutation lock disables every action and replaces only the running action's icon", async () => {
    const app = await openUnit("hunk-actions");
    for (const { id, props } of hunkActionsStates) {
      const { index, staged, revealed, disabled, busyHunk } = props;
      const actions = staged ? ["unstage"] as const : ["discard", "stage"] as const;
      expect(app.viewStyle(`id:${id}`)?.effectiveOpacity).toBe(revealed || busyHunk?.index === index ? 1 : 0);
      for (const action of actions) {
        const busy = busyHunk?.index === index && busyHunk.action === action;
        expect(app.count(`id:${id}-${action}-busy-trigger`)).toBe(busy ? 1 : 0);
        if (disabled || busyHunk !== null) {
          await expect(app.press(`id:${id}-${action}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          await app.press(`id:${id}-${action}-${busy ? "busy-trigger" : "hint"}`);
          expect(probeCount(app, `${id}:${index}:${action}`)).toBe(0);
          expect(probeCount(app, `${id}:parent`)).toBe(0);
        }
      }
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("hunk-actions");
      await app.waitUntil(() => app.accessibility(firstButton)?.name === firstLabel);
      const capsule = `id:${from}`;
      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("press" in step) await app.press(`id:${step.press}`);
        if ("key" in step) {
          await app.keyboard.press(step.key.toLowerCase());
          if (step.key === "Enter" || step.key === "Space") {
            expect(app.viewStyle(capsule)?.effectiveOpacity).toBe(1);
          }
        }
      }
      expect(app.viewStyle(capsule)?.effectiveOpacity).toBe(id === "hunk-actions-keyboard-discard-and-stage" ? 0 : 1);
      const text = tooltipText.get(id);
      if (text) expect(app.texts()).toContain(text);
      for (const call of presses.get(id) ?? []) expect(probeCount(app, call)).toBe(1);
      expect(probeCount(app, `${from}:parent`)).toBe(0);
    });
  }

  test("touch shows the controls without revealing or hovering the hunk", async () => {
    const app = await openUnit("hunk-actions", { platform: "ios" });
    expect(app.viewStyle("id:hunk-actions-base")?.effectiveOpacity).toBe(1);
    await app.press(firstButton);
    expect(probeCount(app, "hunk-actions-base:0:discard")).toBe(1);
  });
});
