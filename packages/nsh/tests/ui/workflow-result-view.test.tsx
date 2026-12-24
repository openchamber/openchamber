import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { copyFailureID, copySuccessID, copyValueStates, workflowResultColumns } from "../../src/ui/workflow-result-view.states";
import interactions from "../../units/workflow-result-view/interactions.json";
import reactDark from "../../units/workflow-result-view/react.dark.layout.json";
import reactLight from "../../units/workflow-result-view/react.light.layout.json";
import { heightAroundTexts } from "../helpers/wrapped-text";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "workflow-result-view";
const states = [...copyValueStates, ...workflowResultColumns.flat()];
const reference = { light: reactLight, dark: reactDark };
type ReferenceNode = { testID: string | null; bounds: { height: number }; background: string | null; text?: string | null };
type Step = { hover?: string; press?: string; key?: string; waitFor?: string };
const copyProbe = (state: (typeof copyValueStates)[number]) => `copy:${state.id}:${state.value}`;

async function play(app: App, steps: readonly Step[]) {
  for (const step of steps) {
    if (step.hover) await app.hover(`id:${step.hover}`);
    if (step.press) await app.press(`id:${step.press}`);
    if (step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("WorkflowResultView", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`draws all React states with the same height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const nodes: ReferenceNode[] = reference[scheme].nodes;
      for (const { id } of states) {
        expect(nodes.filter((node) => node.testID === id).length).toBe(1);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      const texts = app.texts().join("").replace(/\s+/g, "");
      for (const { testID, bounds, background, text } of nodes) {
        if (testID?.startsWith(`${unit}-`)) {
          // Only this body is one paragraph that fits React's line and wraps in the test host's wider letters.
          const wrapped = `${unit}-stopped-with-result-rtl-body`;
          const around = (height: number | undefined, body: number | undefined) =>
            testID.startsWith(`${unit}-stopped-with-result-rtl`) && !testID.endsWith("-error") ? heightAroundTexts(height, [{ height: (body ?? 0) - 24, line: 23 }]) : height;
          expectReactBox({ id: testID, height: around(app.layout(`id:${testID}`)?.height, app.layout(`id:${wrapped}`)?.height), fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, { id: testID, height: around(bounds.height, nodes.find((node) => node.testID === wrapped)?.bounds.height) ?? 0, fill: background });
        }
        if (text?.trim()) expect(texts).toContain(text.replace(/\s+/g, ""));
      }
    });
  }

  test("shows the run state before request state and keeps an error beside loading, failure or available output", async () => {
    const app = await openUnit(unit, { clock: {} });
    for (const state of ["awaiting-approval", "running", "waiting", "declined", "loading", "load-failed", "no-result", "null-result"]) {
      expect(app.count(`id:${unit}-${state}-note`)).toBe(1);
      expect(app.count(`id:${unit}-${state}-error`)).toBe(0);
      expect(app.count(`id:${unit}-${state}-body`)).toBe(0);
    }
    for (const state of ["failed-loading", "failed-load-failed"]) {
      expect(app.count(`id:${unit}-${state}-error`)).toBe(1);
      expect(app.count(`id:${unit}-${state}-note`)).toBe(1);
    }
    for (const state of ["failed-without-result", "stopped-without-result"]) {
      expect(app.count(`id:${unit}-${state}-error`)).toBe(1);
      expect(app.count(`id:${unit}-${state}-note`)).toBe(0);
    }
    for (const state of ["stopped-with-result-rtl", "failed-with-result-long"]) {
      expect(app.count(`id:${unit}-${state}-error`)).toBe(1);
      expect(app.count(`id:${unit}-${state}-body`)).toBe(1);
      expect(app.count(`id:${unit}-${state}-note`)).toBe(0);
    }
    expect(app.texts().join("")).toContain("Loading\u00a0...");
    expect(app.texts()).toContain("2048");
    expect(app.texts()).toContain("Verified the release manifest.");
    expect(app.texts()).not.toContain("A completed run does not show its error.");
  });
});

describe("CopyValueButton", () => {
  test("uses the native clipboard when no copy function is supplied", async () => {
    const app = await openUnit(unit, { clipboard: "Previous clipboard contents" }, { nativeClipboard: "true" });
    if (!headless(app)) return;
    const state = copyValueStates[0];
    await app.press(`id:${state.id}`);
    await app.waitFor(`id:${copySuccessID}`);
    expect(app.clipboard()).toBe(state.value);
  });

  test("has a named, enabled button in every frame", async () => {
    const app = await openUnit(unit);
    for (const state of copyValueStates) {
      const control = app.accessibility(`id:${state.id}`);
      expect({ role: control?.role, name: control?.name, disabled: control?.disabled }).toEqual({
        role: "button", name: "label" in state ? state.label : "Copy the script", disabled: false,
      });
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      await play(app, interaction.steps);
      const state = copyValueStates.find(({ id }) => id === interaction.from)!;
      const tooltip = `id:${state.id}-tooltip`;
      const activatesCopy = interaction.steps.some(({ press, key }: Step) => press || key === "Enter" || key === "Space");
      const hintShown = !activatesCopy && !interaction.steps.some(({ key }: Step) => key === "Escape");
      if (hintShown) {
        expect(app.shows(tooltip)).toBe(true);
        expect(app.texts()).toContain("label" in state ? state.label : "Copy the script");
      } else {
        await app.waitUntil(() => !app.shows(tooltip));
      }
      expect(probeCount(app, copyProbe(state))).toBe(activatesCopy ? 1 : 0);
      expect(app.shows(`id:${copySuccessID}`)).toBe(activatesCopy && !state.failed);
      expect(app.shows(`id:${copyFailureID}`)).toBe(activatesCopy && state.failed);
      if (activatesCopy) expect(app.texts()).toContain(state.failed ? "Could not copy to the clipboard" : "Copied");
    });
  }

  test("a touch hold shows the label without copying and then closes", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    const state = copyValueStates[0];
    const tooltip = `id:${state.id}-tooltip`;
    await app.dragAndHold(`id:${state.id}`, { x: 0 }, { hold: 650 });
    expect(app.shows(tooltip)).toBe(true);
    await app.drop();
    expect(probeCount(app, copyProbe(state))).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(tooltip)).toBe(false);
  });
});
