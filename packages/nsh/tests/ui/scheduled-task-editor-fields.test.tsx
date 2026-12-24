import { describe, expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { scheduledTaskCheckFieldStates, scheduledTaskFieldLabelStates } from "../../src/ui/scheduled-task-editor-fields.states";
import interactions from "../../units/scheduled-task-editor-fields/interactions.json";
import reactDark from "../../units/scheduled-task-editor-fields/react.dark.layout.json";
import reactLight from "../../units/scheduled-task-editor-fields/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";
import { expectReactTexts } from "../helpers/react-text";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const UNIT = "scheduled-task-editor-fields";
const EMPTY = scheduledTaskCheckFieldStates[0].id;

type Reference = { nodes: (ReferenceDump["nodes"][number] & { text: string | null })[] };

const reference = {
  light: reactLight,
  dark: reactDark,
} satisfies { light: Reference; dark: Reference };

const LINE = 18;
const WRAPPED_LABEL = `${UNIT}-label-rtl`;
const NARROW = `${UNIT}-narrow`;
const WRAPPED = [WRAPPED_LABEL, `${WRAPPED_LABEL}-frame`, `${NARROW}-hint`, NARROW, `${NARROW}-frame`];

const expectedIDs = [
  ...scheduledTaskFieldLabelStates.flatMap(({ id }) => [id, `${id}-frame`]),
  ...scheduledTaskCheckFieldStates.flatMap(({ id }) => [
    id, `${id}-frame`, `${id}-label`, `${id}-check`, `${id}-check-field`, `${id}-check-resize`, `${id}-hint`,
  ]),
];

describe("Scheduled task editor fields", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`each state has the React height and fill in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const dump: Reference = reference[scheme];
      const ids = dump.nodes.map((node) => node.testID);
      for (const id of expectedIDs) expect(ids).toContain(id);
      expectReferenceBoxes(app, dump, WRAPPED);
      const label = expectReactHeightAroundLines(app, dump.nodes, WRAPPED_LABEL, { lines: [LINE] });
      expectReactHeightAroundLines(app, dump.nodes, `${WRAPPED_LABEL}-frame`, { inside: [label] });
      const hint = expectReactHeightAroundLines(app, dump.nodes, `${NARROW}-hint`, { lines: [LINE] });
      expectReactHeightAroundLines(app, dump.nodes, NARROW, { inside: [hint] });
      expectReactHeightAroundLines(app, dump.nodes, `${NARROW}-frame`, { inside: [hint] });
      for (const id of WRAPPED) {
        const node = dump.nodes.find(({ testID }) => testID === id);
        const style = app.viewStyle(`id:${id}`);
        expectReactBox({ id, fill: style?.backgroundColor ?? null }, { id, fill: node?.background });
        expect({ id, opacity: style?.effectiveOpacity }).toEqual({ id, opacity: node?.effectiveOpacity });
      }
    });

    for (const scenario of interactions) {
      test(`${scenario.id} in ${scheme}`, async () => {
        const app = await openUnit(UNIT, { colorScheme: scheme });
        const field = `id:${scenario.from}-check-field`;
        expect(app.value(field)).toBe("");
        for (const step of scenario.steps) {
          if ("hover" in step) {
            await app.hover(`id:${step.hover}`);
            const hoveredFill = referenceState(reference[scheme], step.hover, "hover");
            expect(hoveredFill).not.toBeNull();
            expectReactBox({ id: step.hover, hover: app.viewStyle(`id:${step.hover}`)?.backgroundColor ?? null }, {
              id: step.hover, hover: hoveredFill,
            });
          } else if ("type" in step) {
            await app.type(`id:${step.type}`, step.text);
            expect(app.value(field)).toBe(step.text);
            expect(probeCount(app, `${scenario.from}:onChange:${JSON.stringify(step.text)}`)).toBe(1);
          } else {
            await app.keyboard.press(step.key.toLowerCase());
            if (step.key === "Enter") {
              expect(app.value(field)).toBe("\n");
              expect(probeCount(app, `${scenario.from}:onChange:"\\n"`)).toBe(1);
            }
          }
        }
      });
    }
  }

  test("shows the labels, required mark and hints from React", async () => {
    const app = await openUnit(UNIT);
    const { nodes }: Reference = reference.light;
    expect(nodes.map(({ text }) => text)).toContain("Run only if*");
    expectReactTexts(app, nodes, [], { fields: scheduledTaskCheckFieldStates.map(({ id }) => `${id}-check-field`) });
  });

  test("announces the check field and resize handle", async () => {
    const app = await openUnit(UNIT);
    for (const { id, value } of scheduledTaskCheckFieldStates) {
      const field = `id:${id}-check-field`;
      const input = app.accessibility(field);
      expect(input).toMatchObject({ name: "Run only if", disabled: false });
      if (!headless(app)) expect(input?.role).toBe("textbox");
      expect(app.value(field)).toBe(value);
      expect(app.accessibility(`id:${id}-check-resize`)).toMatchObject({
        role: "adjustable", name: "Resize textarea", disabled: false,
      });
    }
  });

  test("caps a pasted command without splitting a character", async () => {
    const app = await openUnit(UNIT);
    const field = `id:${EMPTY}-check-field`;
    const value = "a".repeat(3999);
    await app.paste(field, { text: `${value}😀b` });
    expect(app.value(field)).toBe(value);
    expect(probeCount(app, `${EMPTY}:onChange:${JSON.stringify(value)}`)).toBe(1);
  });

  test("an overflowing paste does not send a partial edit of an existing command", async () => {
    const app = await openUnit(UNIT);
    const field = `id:${EMPTY}-check-field`;
    const value = `# ${"a".repeat(3997)}`;
    await app.paste(field, { text: value });
    const recorded = app.storage()[PROBE_KEY];
    expect(probeCount(app, `${EMPTY}:onChange:${JSON.stringify(value)}`)).toBe(1);
    await app.paste(field, { text: "#\n" });
    expect(app.storage()[PROBE_KEY]).toBe(recorded);
  });

  test("a drag grows the check field without changing its command", async () => {
    const app = await openUnit(UNIT);
    const box = `id:${EMPTY}-check`;
    const before = app.layout(box)?.height ?? 0;
    expect(before).toBeGreaterThan(0);
    await app.drag(`id:${EMPTY}-check-resize`, { y: 60 });
    expect(app.layout(box)?.height).toBe(before + 60);
    expect(app.value(`id:${EMPTY}-check-field`)).toBe("");
  });
});
