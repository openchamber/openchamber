import { describe, expect, test } from "nsh/test";

import { WORKFLOW_ANSWER_BASE as BASE, workflowAnswerBlockStates } from "../../src/ui/workflow-answer-block.states";
import interactions from "../../units/workflow-answer-block/interactions.json";
import reactDark from "../../units/workflow-answer-block/react.dark.layout.json";
import reactLight from "../../units/workflow-answer-block/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactPart } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceDump, ReferenceNode } from "../helpers/reference-a";

const UNIT = "workflow-answer-block";
const TOGGLE = `id:${BASE}-toggle`;
const TOOLTIP = `id:${BASE}-tooltip`;
const RAW = `${UNIT}-raw`;
const JSON_LABEL = "JSON";
const FORMATTED_LABEL = "Форматовано";
const JSON_TOOLTIP = "Показати як сирий JSON";
const FORMATTED_TOOLTIP = "Показати як форматований текст";
const RAW_SUMMARY = '{\n  "status": "Ready",\n  "count": 3\n}';
type AnswerReference = Omit<ReferenceDump, "nodes"> & {
  nodes: (ReferenceNode & { text: string | null; color: string; states?: { hover?: { color: string; background: string | null } } })[];
};
const reference = (scheme: "light" | "dark"): AnswerReference => scheme === "light" ? reactLight : reactDark;

async function openAnswer(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(UNIT, { colorScheme, clock: {} });
  await app.waitFor(TOGGLE);
  return app;
}

describe("WorkflowAnswerBlock", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`each frame and tagged part has React's height and fill (${scheme})`, async () => {
      const app = await openAnswer(scheme);
      const react = reference(scheme);
      for (const { id, answer, raw } of workflowAnswerBlockStates) {
        for (const required of [
          `${id}-frame`,
          ...(answer.kind === "json" ? [id, `${id}-toggle`, `${id}-${raw ? "raw" : "tree"}`] : []),
        ]) {
          const [node, ...others] = react.nodes.filter((candidate) => candidate.testID === required);
          expect({ required, drawn: Boolean(node), others }).toEqual({ required, drawn: true, others: [] });
          expectReactPart(app, node);
        }
      }
      expectHeightsAndFills(app, react);
    });

    test(`the toggle takes React's hover text color (${scheme})`, async () => {
      const app = await openAnswer(scheme);
      const node = reference(scheme).nodes.find((item) => item.testID === `${BASE}-toggle`);
      expect(app.spanStyle(`${TOGGLE} >> text:${JSON_LABEL}`).color).toBe(node?.color);
      await app.hover(TOGGLE);
      expect(app.spanStyle(`${TOGGLE} >> text:${JSON_LABEL}`).color).toBe(node?.states?.hover?.color);
    });
  }

  test("shows React's text, including a pretty-printed answer and both repeated finding rows", async () => {
    const app = await openAnswer();
    const texts = app.texts();
    for (const node of reference("light").nodes) {
      if (node.text && !node.testID.endsWith("-text-frame")) expect(texts).toContain(node.text);
    }
    const text = texts.join(" ");
    expect(text).toContain("Found 2");
    expect(text).toContain("both files");
    expect(text).toContain("~draft~");
    expect(texts).toContain(RAW_SUMMARY);
    for (const [index, file] of ["a.ts", "b.ts"].entries()) {
      const row = `id:${UNIT}-findings-field-0-item-${index}`;
      expect(app.shows(`${row} >> text:${file}`)).toBe(true);
      expect(app.shows(`${row} >> text:3`)).toBe(true);
    }
    expect(app.shows(`id:${UNIT}-empty-array-tree >> text:[]`)).toBe(true);
    // React draws the empty tree 0 px high; NSH lays out no box for it.
    expect(app.shows(`id:${UNIT}-empty-record-toggle`)).toBe(true);
    expect(app.layout(`id:${UNIT}-empty-record-tree`)?.height ?? 0).toBe(0);
    expect(app.shows(`id:${UNIT}-scalar-tree >> text:false`)).toBe(true);
    expect(app.shows(`id:${UNIT}-text-toggle`)).toBe(false);
    expect(app.shows(`id:${UNIT}-empty-text-toggle`)).toBe(false);
  });

  test("names each JSON toggle and exposes its current pressed state", async () => {
    const app = await openAnswer();
    for (const { id, answer, raw } of workflowAnswerBlockStates) {
      if (answer.kind !== "json") continue;
      expect(app.accessibility(`id:${id}-toggle`)).toMatchObject({
        role: "button", name: raw ? FORMATTED_LABEL : JSON_LABEL, pressed: String(raw === true), disabled: false,
      });
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openAnswer();
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) {
          await app.hover(`id:${step.hover}`);
          await app.clock?.runFor(200);
          expect(app.shows(TOOLTIP)).toBe(false);
        }
        const key = "key" in step ? step.key : undefined;
        if (key) await app.keyboard.press(key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const toggle = `id:${interaction.from}-toggle`;
      const last = interaction.steps.at(-1);
      const isRaw = last?.waitFor === `${interaction.from}-raw`;
      const toggles = interaction.steps.filter((step) =>
        ("press" in step && step.press) || ("key" in step && (step.key === "Enter" || step.key === "Space")));
      expect(app.accessibility(toggle)).toMatchObject({
        role: "button", name: isRaw ? FORMATTED_LABEL : JSON_LABEL, pressed: String(isRaw),
      });
      expect(probeCount(app, `${interaction.from}:raw`)).toBe(toggles.length > 0 && interaction.from !== RAW ? 1 : 0);
      expect(probeCount(app, `${interaction.from}:formatted`)).toBe(toggles.length === 2 || interaction.from === RAW ? 1 : 0);
      if (isRaw) {
        expect(app.shows(`id:${interaction.from}-raw >> text:${RAW_SUMMARY}`)).toBe(true);
        expect(app.shows(`id:${interaction.from}-tree`)).toBe(false);
      } else {
        expect(app.shows(`id:${interaction.from}-tree >> text:Ready`)).toBe(true);
        expect(app.shows(`id:${interaction.from}-raw`)).toBe(false);
      }
      if (last?.waitFor === `${BASE}-tooltip`) {
        expect(app.accessibility(TOGGLE)?.description).toBe(JSON_TOOLTIP);
        expect(app.shows(`${TOOLTIP} >> text:${JSON_TOOLTIP}`)).toBe(true);
      } else {
        await app.waitFor(TOOLTIP, { state: "gone" });
      }
    });
  }

  test("the raw toggle's tooltip describes switching back to formatted text", async () => {
    const app = await openAnswer();
    await app.hover(`id:${RAW}-toggle`);
    await app.waitFor(`id:${RAW}-tooltip`);
    expect(app.accessibility(`id:${RAW}-toggle`)?.description).toBe(FORMATTED_TOOLTIP);
    await app.hover(`id:${UNIT}-empty-record-frame`);
    await app.waitFor(`id:${RAW}-tooltip`, { state: "gone" });
  });

  test("holding the toggle on touch shows its hint without switching formats", async () => {
    const app = await openUnit(UNIT, { clock: {}, platform: "ios" });
    if (!headless(app)) return;
    await app.waitFor(TOGGLE);
    await app.touch([{ id: 1, actions: [{ type: "down", target: TOGGLE }] }]);
    await app.clock?.runFor(400);
    expect(app.shows(TOOLTIP)).toBe(false);
    await app.waitFor(TOOLTIP);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    expect(probeCount(app, `${BASE}:raw`)).toBe(0);
    await app.waitFor(TOOLTIP, { state: "gone" });
    await app.press(TOGGLE);
    expect(probeCount(app, `${BASE}:raw`)).toBe(1);
  });
});
