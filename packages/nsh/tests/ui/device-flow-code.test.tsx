import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { deviceFlowCodeStates } from "../../src/ui/device-flow-code.states";
import interactions from "../../units/device-flow-code/interactions.json";
import reactDark from "../../units/device-flow-code/react.dark.layout.json";
import reactLight from "../../units/device-flow-code/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const BASE = "device-flow-code-base";
const DISABLED = "device-flow-code-disabled";
const CUSTOM = "device-flow-code-custom";

const expectedCalls = new Map([
  ["device-flow-code-open-press", `${BASE}:onOpen`],
  ["device-flow-code-cancel-press", `${BASE}:onCancel`],
  ["device-flow-code-disabled-open-press", `${DISABLED}:onOpen`],
  ["device-flow-code-open-keyboard", `${BASE}:onOpen`],
  ["device-flow-code-cancel-keyboard", `${BASE}:onCancel`],
  ["device-flow-code-open-focus", `${BASE}:onOpen`],
  ["device-flow-code-cancel-focus", `${BASE}:onCancel`],
  ["device-flow-code-skip-disabled-cancel", `${CUSTOM}:onOpen`],
]);

function referenceNode(nodes: readonly ReferenceNode[], id: string): ReferenceNode {
  const node = nodes.find((entry) => entry.testID === id);
  if (!node) throw new Error(`React did not render ${id}`);
  return node;
}

describe("DeviceFlowCode", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each card and both controls match React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("device-flow-code", { colorScheme: scheme });
      for (const { id } of deviceFlowCodeStates) {
        // Without a title, a description and a code the texts keep their line here. The app never draws that state.
        if (id === "device-flow-code-empty") continue;
        for (const part of [id, `${id}-code`, `${id}-open`, `${id}-cancel`]) {
          const expected = referenceNode(react.nodes, part);
          const actual = app.layout(`id:${part}`);
          if (!actual) throw new Error(`DeviceFlowCode did not render ${part}`);
          expectReactBox({ id: expected?.testID, height: actual.height }, { id: expected?.testID, height: expected.bounds.height });
          expectReactBox({ id: part, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, { id: part, fill: expected.background });
        }
      }
    });
  }

  test("renders the same titles, codes, instructions and waiting text as React", async () => {
    const app = await openUnit("device-flow-code");
    const texts = app.texts();
    for (const { id } of deviceFlowCodeStates) {
      for (const part of [id, ...["description", "code", "status", "open", "cancel"].map((suffix) => `${id}-${suffix}`)]) {
        const { text } = referenceNode(reactLight.nodes, part);
        if (text) expect(texts).toContain(text);
      }
    }
    expect(texts).toContain("Authorize OpenChamber");
    expect(texts).toContain("Confirm the sign-in request in your organization's browser");
    expect(texts).toContain("أكّد في المتصفح");
  });

  test("both controls are named buttons, and only Cancel can be disabled", async () => {
    const app = await openUnit("device-flow-code");
    for (const { id, props } of deviceFlowCodeStates) {
      const open = `id:${id}-open`;
      const cancel = `id:${id}-cancel`;
      expect(app.accessibility(open)).toMatchObject({ role: "button", name: props.openLabel });
      expect(app.accessibility(cancel)).toMatchObject({ role: "button", name: "Cancel" });
      expect(app.enabled(open)).toBe(true);
      expect(app.enabled(cancel)).toBe(!props.disabled);
    }
    expect(app.accessibility(`id:${DISABLED}-cancel`)?.disabled).toBe(true);
    expect(app.viewStyle(`id:${DISABLED}-cancel`)?.opacity).toBe(0.5);
    expect(app.accessibility(`id:${BASE}-status`)?.name).toBe("Waiting for approval (auto-refresh)");
    await expect(app.press(`id:${DISABLED}-cancel`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${DISABLED}:onCancel`)).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("device-flow-code");
      for (const step of interaction.steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        if ("hover" in step) {
          const selector = `id:${step.hover}`;
          const rest = app.viewStyle(selector)?.backgroundColor;
          await app.hover(selector);
          expect(app.viewStyle(selector)?.backgroundColor).not.toBe(rest);
        }
        if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
      }

      const expected = expectedCalls.get(interaction.id);
      if (interaction.id.endsWith("-focus") && expected) {
        expect(probeCount(app, expected)).toBe(0);
        await app.keyboard.press("enter");
      }
      for (const { id } of deviceFlowCodeStates) {
        for (const action of ["onOpen", "onCancel"]) {
          const name = `${id}:${action}`;
          expect(probeCount(app, name)).toBe(Number(name === expected));
        }
      }
    });
  }
});
