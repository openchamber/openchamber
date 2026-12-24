import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { joinChipPunctuation, withAttachmentChips } from "../../src/ui/attachment-citation-chips";
import { attachmentCitationChipsStates, attachmentCitationChipsUnit } from "../../src/ui/attachment-citation-chips.states";
import interactions from "../../units/attachment-citation-chips/interactions.json";
import reactDark from "../../units/attachment-citation-chips/react.dark.layout.json";
import reactLight from "../../units/attachment-citation-chips/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { referenceState } from "../helpers/react-reference";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const normalize = (text: string) => text.replace(/\uFFFC/g, "").replace(/\s+/g, " ").trim();
const unit = attachmentCitationChipsUnit;

function pressChip(app: App, id: string, openable: boolean) {
  if (!openable) return expect(app.press(`id:${id}`)).rejects.toThrow("no pressable view matches");
  return app.press(`id:${id}`, { position: { x: 8, y: 9 } });
}

describe("withAttachmentChips", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights, fills and text in every ${scheme} state`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const texts = app.texts().map(normalize);
      for (const { id, citations } of attachmentCitationChipsStates) {
        for (const part of [id, ...citations.map(({ start }) => `${id}-${start}`)]) {
          const expected = react.nodes.find((node: ReferenceNode) => node.testID === part);
          const actual = app.layout(`id:${part}`);
          expect({ id: part, reference: Boolean(expected), native: Boolean(actual) }).toEqual({
            id: part, reference: true, native: true,
          });
          if (!expected || !actual) throw new Error(`Missing layout node: ${part}`);
          expectReactBox({ id: expected?.testID, height: actual.height }, { id: expected?.testID, height: expected.bounds.height });
          expectReactBox({ id: part, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, { id: part, fill: expected.background });
          if (expected.text?.trim()) expect(texts).toContain(normalize(expected.text));
        }
      }
    });
  }

  test("keeps unknown brackets, Markdown links and text without recognized citations verbatim", async () => {
    const app = await openUnit(unit);
    const texts = app.texts().map(normalize);
    expect(texts).toContain("see and [notes]");
    expect(texts).toContain("[shot.png](/tmp/shot.png) [notes]");
    expect(app.count(`id:${unit}-label-4`)).toBe(1);
    expect(app.count(`id:${unit}-no-match-0`)).toBe(0);
    expect(withAttachmentChips("see [shot.png]", [], "test")).toEqual(["see [shot.png]"]);
    expect(withAttachmentChips("see [shot.png]", ["shot.png"], "test")).toEqual(["see [shot.png]"]);
    expect(withAttachmentChips("", ["shot.png"], "test")).toEqual([""]);
  });

  test("only openable citations are named buttons", async () => {
    const app = await openUnit(unit);
    for (const { id, citations } of attachmentCitationChipsStates) {
      for (const { start, filename, openable } of citations) {
        const node = app.accessibility(`id:${id}-${start}`);
        if (openable) {
          expect(node).toMatchObject({ role: "button", name: filename, disabled: false });
        } else {
          expect(node?.role).not.toBe("button");
        }
      }
    }
    expect(app.count("role:button[spec.pdf]")).toBe(0);
  });

  const openedByInteraction = new Map([
    [`${unit}-click`, "shot.png"],
    [`${unit}-enter`, "shot.png"],
    [`${unit}-space`, "note.txt"],
    [`${unit}-rtl-click`, "shot.png"],
  ]);
  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, {}, { case: from });
      for (const step of steps) {
        if ("press" in step && step.press) await pressChip(app, step.press, openedByInteraction.has(id));
        if ("hover" in step) {
          const selector = `id:${step.hover}`;
          await app.hover(selector);
          expectReactBox({ id: step.hover, hover: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: step.hover, hover: referenceState(reactLight, step.hover, "hover"),
          });
        }
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const opened = openedByInteraction.get(id);
      expect(app.count(`id:${from}-opened`)).toBe(opened ? 1 : 0);
      const state = attachmentCitationChipsStates.find(({ id: stateId }) => stateId === from);
      if (!state) throw new Error(`Unknown interaction state: ${from}`);
      for (const { filename } of state.citations) {
        expect(probeCount(app, `${from}:open:${filename}`)).toBe(filename === opened ? 1 : 0);
      }
      if (id === `${unit}-keyboard-focus`) {
        await app.keyboard.press("enter");
        expect(probeCount(app, `${from}:open:shot.png`)).toBe(1);
        expect(probeCount(app, `${from}:open:note.txt`)).toBe(0);
      }
    });
  }
});

test("glues only immediately trailing punctuation to each chip", () => {
  type Chip = { label: string };
  const first: Chip = { label: "shot.png" };
  const second: Chip = { label: "spec.pdf" };
  const last: Chip = { label: "note.txt" };
  const isChip = (node: string | Chip): node is Chip => node === first || node === second || node === last;

  expect(joinChipPunctuation(
    ["see ", first, second, "?! and ", last, " .", first, "…»"],
    isChip,
    (chip, punctuation, index) => ({ label: `${index}:${chip.label}${punctuation}` }),
  )).toEqual(["see ", first, { label: "2:spec.pdf?!" }, " and ", last, " .", { label: "6:shot.png…»" }]);
});
