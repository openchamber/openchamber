import { expectReactBox } from "../helpers/react-box";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";
import { describe, expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { spaceStatusStates } from "../../src/ui/space-status.states";
import interactions from "../../units/space-status/interactions.json";
import reactDark from "../../units/space-status/react.dark.layout.json";
import reactLight from "../../units/space-status/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "space-status";
const stopped = "space-status-stopped";
const start = `${stopped}-row-0-action`;
const reference = { light: reactLight, dark: reactDark };
type ReferenceNode = {
  testID: string | null;
  text?: string | null;
  bounds: { height: number };
  background: string | null;
  states: { hover: { background: string | null } };
};
const node = (react: { nodes: ReferenceNode[] }, id: string): ReferenceNode => {
  const found = react.nodes.find((entry) => entry.testID === id);
  if (!found) throw new Error(`Missing React node: ${id}`);
  return found;
};

describe("Space status", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`the expected states and controls match React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const react = reference[scheme];
      const texts = app.texts();
      const match = (id: string) => {
        const expected = node(react, id);
        // The error fits its line by one pixel, and the test host has no kerning.
        if (id.startsWith("space-status-failed-start")) {
          expectReactHeightAroundLines(app, react.nodes, id, { lines: [18], most: 1 });
        } else expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
        if (expected.text) expect(texts).toContain(expected.text);
        return expected;
      };
      const absent = (id: string) => {
        expect(react.nodes.some((entry: ReferenceNode) => entry.testID === id)).toBe(false);
        expect(app.count(`id:${id}`)).toBe(0);
      };
      for (const { id, expected } of spaceStatusStates) {
        match(`${id}-frame`);
        if (expected.rows.length) match(id);
        else absent(id);
        for (const [index, action] of expected.rows.entries()) {
          const row = `${id}-row-${index}`;
          expect(match(row).text).toBeTruthy();
          const button = `${row}-action`;
          if (action) {
            const label = match(button).text;
            expect(label).toBeTruthy();
            expect(app.accessibility(`id:${button}`)?.role).toBe("button");
            expect(app.accessibility(`id:${button}`)?.name).toBe(label);
            expect(app.enabled(`id:${button}`)).toBe(true);
          } else {
            absent(button);
          }
        }
        absent(`${id}-row-${expected.rows.length}`);
        if (!expected.mark) absent(`${id}-mark`);
        else {
          match(`${id}-mark`);
          if (expected.mark === "stopped") expect(node(react, `${id}-mark`).text).toBe("Stopped");
          else {
            expect(app.accessibility(`id:${id}-mark`)?.role).toBe("image");
            expect(app.accessibility(`id:${id}-mark`)?.name).toBe(node(react, `${id}-row-0`).text);
          }
        }
      }
    });
  }

  for (const { id, expected } of spaceStatusStates) {
    for (const [index, action] of expected.rows.entries()) {
      if (!action) continue;
      test(`${id} row ${index} calls ${action} once, after onAction`, async () => {
        const app = await openUnit(unit, {}, { state: id });
        await app.press(`id:${id}-row-${index}-action`);
        const expectedCall = action === "settings" ? "settings:isolated-spaces" : `${id}:${action}`;
        expect(probeCount(app, `${id}:onAction`)).toBe(1);
        expect(probeCount(app, expectedCall)).toBe(1);
        expect(probeCount(app, `${id}:parent`)).toBe(0);
        expect(app.storage()[PROBE_KEY]?.split("\n")).toEqual([`${id}:onAction`, expectedCall]);
      });
    }
  }

  for (const interaction of interactions) {
    test(`${interaction.id} follows the reference steps`, async () => {
      const app = await openUnit(unit, {}, { state: interaction.from });
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const activated = interaction.steps.some((step) => "waitFor" in step && step.waitFor);
      expect(probeCount(app, `${interaction.from}:onAction`)).toBe(activated ? 1 : 0);
      expect(probeCount(app, `${interaction.from}:parent`)).toBe(0);
      if (interaction.id === "start-hover" || interaction.id === "start-keyboard-focus") {
        expectReactBox({ id: start, hover: app.viewStyle(`id:${start}`)?.backgroundColor }, {
          id: start, hover: node(reactLight, start).states.hover.background,
        });
      } else if (interaction.id.startsWith("start-")) {
        expect(probeCount(app, `${stopped}:run:start`)).toBe(1);
        expect(app.texts()).toContain("Starting…");
        expect(app.count(`id:${start}`)).toBe(0);
      }
    });
  }

  test("a running action leaves no button to invoke again", async () => {
    const id = "space-status-busy-start";
    const app = await openUnit(unit, {}, { state: id });
    expect(app.texts()).toContain("Starting…");
    await expect(app.press(`id:${id}-row-0-action`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, `${id}:onAction`)).toBe(0);
  });

  test("setup shows its numbered first line and cuts a long command at 80 characters", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).toContain("Setup 2 of 3: pnpm install…");
    expect(app.texts()).toContain(`Setup command failed: ${`pnpm ${"very-long-target-".repeat(6)}`.slice(0, 80)}…`);
  });

  test("Arabic status, compact mark and action are translated and mirror the action inset", async () => {
    const id = "space-status-rtl-action";
    const app = await openUnit(unit, {}, { state: id, locale: "ar" });
    const button = `id:${id}-row-0-action`;
    await app.waitFor(button);
    expect(app.texts()).toContain("متوقفة. ملفاتها محفوظة.");
    expect(app.accessibility(button)?.name).toBe("تشغيل");
    const row = app.layout(`id:${id}-row-0`)!;
    const action = app.layout(button)!;
    expect(row.x + row.width - action.x - action.width).toBe(18);
  });
});
