import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { classifierTestButtonDirectory, classifierTestButtonStates } from "../../src/ui/classifier-test-button.states";
import interactions from "../../units/classifier-test-button/interactions.json";
import reactDark from "../../units/classifier-test-button/react.dark.layout.json";
import reactLight from "../../units/classifier-test-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  text: string | null;
  color: string;
  background: string | null;
  opacity: number;
  states: { hover: { background: string | null } };
};

const unit = "classifier-test-button";
const base = `${unit}-base`;
const pending = `${unit}-pending`;
const disabled = `${unit}-disabled`;
const invalidDraft = `${unit}-null-draft`;
const button = (id: string) => `id:${id}-button`;
const report = (id: string) => `id:${id}-report`;
const readyLabel = "Tester";
const busyLabel = "Test en cours…";
const nativeKeys = new Map([["Tab", "tab"], ["Enter", "return"], ["Space", "space"]]);

async function openClassifier(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme, height: 1400 });
  await app.waitFor(button(base));
  return app;
}

function referenceNode(nodes: readonly ReferenceNode[], id: string): ReferenceNode {
  const node = nodes.find((entry) => entry.testID === id);
  if (!node) throw new Error(`React layout is missing ${id}`);
  return node;
}

describe("ClassifierTestButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state matches React's height, fill, opacity, and report text in ${scheme}`, async () => {
      const app = await openClassifier(scheme);
      for (const state of classifierTestButtonStates) {
        const { id } = state;
        const hasReport = state.started === true && state.outcome.kind !== "running";
        const ids = [`${id}-frame`, id, `${id}-button`, ...(hasReport ? [`${id}-report`] : [])];
        if (hasReport) await app.waitFor(report(id));
        // The report's box is its text, which wraps by the test host's own letter widths.
        const reportHeight = hasReport ? app.layout(report(id))?.height : 0;
        const reactReportHeight = hasReport ? referenceNode(react.nodes, `${id}-report`).bounds.height : 0;
        const around = (height: number | undefined, text: number | undefined) =>
          hasReport ? heightAroundTexts(height, [{ height: text, line: 18 }]) : height;
        for (const testID of ids) {
          const expected = referenceNode(react.nodes, testID);
          const layout = app.layout(`id:${testID}`);
          const style = app.viewStyle(`id:${testID}`);
          const wraps = !testID.endsWith("-button");
          expectReactBox({ testID, height: wraps ? around(layout?.height, reportHeight) : layout?.height, fill: style?.backgroundColor ?? null }, {
            testID, height: wraps ? around(expected.bounds.height, reactReportHeight) : expected.bounds.height, fill: expected.background,
          });
          if (testID.endsWith("-button")) expect(style?.opacity).toBe(expected.opacity);
          if (expected.text) expect(app.texts()).toContain(expected.text);
        }
        if (hasReport) {
          const expected = referenceNode(react.nodes, `${id}-report`);
          expect(app.accessibility(report(id))?.name).toBe(expected.text);
          expect(app.spanStyle(`${report(id)} >> text:${expected.text}`).color).toBe(expected.color);
        } else {
          expect(app.count(report(id))).toBe(0);
        }
      }
    });
  }

  test("every Test control has its translated button name and announces disabled and running states", async () => {
    const app = await openClassifier();
    for (const state of classifierTestButtonStates) {
      const running = state.started === true && state.outcome.kind === "running";
      expect(app.accessibility(button(state.id))).toMatchObject({
        role: "button", name: running ? busyLabel : readyLabel, disabled: running || state.disabled === true,
      });
    }
    await expect(app.press(button(disabled))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${disabled}:draft`)).toBe(0);
    expect(probeCount(app, `${disabled}:test`)).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openClassifier();
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) {
          const key = nativeKeys.get(step.key);
          if (!key) throw new Error(`Unknown interaction key: ${step.key}`);
          await app.keyboard.press(key);
        }
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      switch (interaction.id) {
        case "classifier-test-button-hovered":
        case "classifier-test-button-keyboard-focus": {
          const expected = referenceNode(reactLight.nodes, `${base}-button`);
          expectReactBox({ id: button(base), hover: app.viewStyle(button(base))?.backgroundColor ?? null }, {
            id: button(base), hover: expected.states.hover.background,
          });
          expect(probeCount(app, `${base}:test`)).toBe(0);
          break;
        }
        case "classifier-test-button-keyboard-skip-disabled":
          expect(app.accessibility(button(pending))).toMatchObject({ role: "button", name: busyLabel, disabled: true });
          expect(app.count(report(pending))).toBe(0);
          await expect(app.press(button(pending))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `${pending}:test`)).toBe(1);
          expect(probeCount(app, `${base}:test`)).toBe(0);
          expect(probeCount(app, `${disabled}:test`)).toBe(0);
          break;
        case "classifier-test-button-invalid-draft":
          expect(probeCount(app, `${invalidDraft}:draft`)).toBe(1);
          expect(probeCount(app, `${invalidDraft}:test`)).toBe(0);
          expect(app.accessibility(button(invalidDraft))).toMatchObject({ role: "button", name: readyLabel, disabled: false });
          expect(app.count(report(invalidDraft))).toBe(0);
          break;
        case "classifier-test-button-press-error": {
          const id = interaction.from;
          const error = referenceNode(reactLight.nodes, `${unit}-failed-report`);
          expect(app.accessibility(report(id))?.name).toBe(error.text);
          expect(app.accessibility(button(id))).toMatchObject({ role: "button", name: readyLabel, disabled: false });
          expect(probeCount(app, `${id}:test`)).toBe(1);
          break;
        }
        default: {
          const success = referenceNode(reactLight.nodes, `${unit}-success-report`);
          expect(app.accessibility(report(base))?.name).toBe(success.text);
          expect(app.accessibility(button(base))).toMatchObject({ role: "button", name: readyLabel, disabled: false });
          expect(probeCount(app, `${base}:test`)).toBe(1);
          expect(probeCount(app, `${base}:args:{}`)).toBe(1);
        }
      }
    });
  }

  test("forwards the Decisions format, omits the System One format, and tests the saved endpoint without a draft", async () => {
    const app = await openClassifier();
    const decisions = `${unit}-decisions`;
    const systemOne = `${unit}-system-one`;
    const savedCustom = `${unit}-saved-custom`;
    for (const id of [decisions, systemOne, savedCustom]) {
      await app.press(button(id));
      await app.waitFor(report(id));
      expect(probeCount(app, `${id}:test`)).toBe(1);
      expect(probeCount(app, `${id}:draft`)).toBe(id === savedCustom ? 0 : 1);
    }
    expect(probeCount(app, `${decisions}:args:${JSON.stringify({
      custom: { url: "https://gateway.example.com/v1/decisions", model: "openai/gpt-5-mini", format: "decisions" },
      directory: classifierTestButtonDirectory(decisions),
    })}`)).toBe(1);
    expect(probeCount(app, `${systemOne}:args:${JSON.stringify({
      custom: { url: "https://jev.example.com/v1/systemone", model: "openai/gpt-5-mini" },
      directory: classifierTestButtonDirectory(systemOne),
    })}`)).toBe(1);
    expect(probeCount(app, `${savedCustom}:args:${JSON.stringify({
      directory: classifierTestButtonDirectory(savedCustom), saved: true,
    })}`)).toBe(1);
  });
});
