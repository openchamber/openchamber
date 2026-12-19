import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { commandOutputStates } from "../../src/ui/command-output.states";
import interactions from "../../units/command-output/interactions.json";
import reactDark from "../../units/command-output/react.dark.layout.json";
import reactLight from "../../units/command-output/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "command-output";
const baseID = "command-output-base";
const copyLabel = "Copy output";
const copiedLabel = "Copied output";
const button = (id: string) => `id:${id}-copy`;
const hint = `id:${baseID}-copy-tooltip`;

async function play(app: App, steps: typeof interactions[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover !== undefined) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("CommandOutput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all rows, including empty output, match React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of commandOutputStates) {
        for (const testID of [id, `${id}-frame`, `${id}-copy`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect({ testID, referenceExists: expected !== undefined }).toEqual({ testID, referenceExists: true });
          expectReactBox({
            testID,
            count: app.count(`id:${testID}`),
            height: app.layout(`id:${testID}`)?.height,
            fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { testID, count: 1, height: expected?.bounds.height, fill: expected?.background });
        }
      }
    });
  }

  test("draws the complete output in each row, and keeps copy enabled for empty output", async () => {
    const app = await openUnit(unit);
    for (const { id, props } of commandOutputStates) {
      const node = reactLight.nodes.find((candidate: { testID: string | null }) => candidate.testID === id);
      expect({ id, text: node?.text?.trim() ?? "" }).toEqual({ id, text: props.output.trim() });
      if (props.output) {
        expect(app.texts().map((text) => text.trim())).toContain(props.output.trim());
      } else {
        expect(app.layout(`id:${id}`)?.height).toBe(28);
      }
      expect(app.accessibility(button(id))).toMatchObject({ role: "button", name: copyLabel, disabled: false });
    }
  });

  test("anchors copy to the logical end in both directions", async () => {
    const app = await openUnit(unit);
    for (const { id, direction } of commandOutputStates) {
      const row = app.layout(`id:${id}`)!;
      const copy = app.layout(button(id))!;
      expect(copy.y - row.y).toBe(4);
      expect(direction === "rtl" ? copy.x - row.x : row.x + row.width - copy.x - copy.width).toBe(4);
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} }, { probeParent: "true" });
      const copy = button(interaction.from);
      expect(app.accessibility(copy)?.name).toBe(copyLabel);
      expect(app.shows(hint)).toBe(false);

      await play(app, interaction.steps);

      if (interaction.id === "copy-hint-leave") {
        await app.waitUntil(() => !app.shows(hint));
      } else if (interaction.id.startsWith("copy-hint-")) {
        expect(app.texts()).toContain(copyLabel);
        expect(app.accessibility(copy)?.name).toBe(copyLabel);
      } else {
        const state = commandOutputStates.find(({ id }) => id === interaction.from)!;
        await app.waitUntil(() => app.accessibility(copy)?.name === copiedLabel);
        expect(app.clipboard()).toBe(state.props.output);

        await app.wait(1200);
        expect(app.accessibility(copy)?.name).toBe(copyLabel);
      }

      expect(probeCount(app, `${interaction.from}:parent`)).toBe(0);
      expect(probeCount(app, `${interaction.from}:parent-down`)).toBe(0);
    });
  }

  test("pressing outside copy reaches the surrounding tool row once", async () => {
    const app = await openUnit(unit, { platform: "linux" }, { probeParent: "true" });
    await app.press(`id:${baseID}-frame`);
    expect(probeCount(app, `${baseID}:parent`)).toBe(1);
    expect(app.accessibility(button(baseID))?.name).toBe(copyLabel);
  });
});
