import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/choice-field/react.dark.layout.json";
import reactLight from "../../units/choice-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const P = "choice-field";

describe("Choice", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(P, { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith(`${P}-`)) continue;
        // React tags the note's textarea, NSH the card around it.
        const id = node.testID === `${P}-with-note-note` ? `${node.testID}-field` : node.testID;
        expectReactBox({ id: node.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
        if (id.endsWith("-note-toggle")) expect(app.layout(`id:${id}`)?.width).toBe(node.bounds.width);
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(P);
    // React's reading includes what is typed in the note, which NSH keeps as the field's value.
    const texts = [...app.texts(), app.value(`id:${P}-with-note-note-field`)];
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a single choice is a group named by its question, and pressing an option picks it once", async () => {
    const app = await openUnit(P);
    const group = app.accessibility(`id:${P}-single-options`);
    expect({ role: group?.role, name: group?.label }).toEqual({ role: "group", name: "Which approach should I take?" });
    expect(app.accessibility(`id:${P}-single-option-1-control`)?.pressed).toBe("false");
    await app.press(`id:${P}-single-option-1`);
    expect(probeCount(app, `${P}-single:set:Rewrite the sync layer`)).toBe(1);
    await app.waitUntil(() => app.accessibility(`id:${P}-single-option-1-control`)?.pressed === "true");
  });

  test("pressing the circle of a picked option clears it", async () => {
    const app = await openUnit(P);
    await app.press(`id:${P}-single-option-1-control`);
    expect(probeCount(app, `${P}-single:set:Rewrite the sync layer`)).toBe(1);
    await app.press(`id:${P}-single-option-1-control`);
    expect(probeCount(app, `${P}-single:set:`)).toBe(1);
  });

  test("a multiple choice is a group of checkboxes that toggle on and off", async () => {
    const app = await openUnit(P);
    expect(app.accessibility(`id:${P}-multiple-options`)?.role).toBe("group");
    expect(app.accessibility(`id:${P}-multiple-option-0-control`)?.checked).toBe("true");
    await app.press(`id:${P}-multiple-option-0`);
    expect(probeCount(app, `${P}-multiple:set:Mobile`)).toBe(1);
    await app.press(`id:${P}-multiple-option-1`);
    expect(probeCount(app, `${P}-multiple:set:Mobile|Web`)).toBe(1);
  });

  test("a disabled form takes no presses and offers no note", async () => {
    const app = await openUnit(P);
    await app.press(`id:${P}-disabled-option-0`);
    expect(probeCount(app, `${P}-disabled:set:Web|Desktop`)).toBe(0);
    expect(app.count(`id:${P}-disabled-note-toggle`)).toBe(0);
  });

  test("the note button opens a note field for this question", async () => {
    const app = await openUnit(P);
    const toggle = app.accessibility(`id:${P}-single-note-toggle`);
    expect({ role: toggle?.role, name: toggle?.name }).toEqual({
      role: "button", name: t("chat.uiBlock.note.addTo", { question: "Which approach should I take?" }),
    });
    expect(app.count(`id:${P}-single-note`)).toBe(0);
    await app.press(`id:${P}-single-note-toggle`);
    await app.waitFor(`id:${P}-single-note`);
    expect(app.count(`id:${P}-single-note-toggle`)).toBe(0);
  });

  test("a stored note shows its field without the button", async () => {
    const app = await openUnit(P);
    expect(app.count(`id:${P}-with-note-note`)).toBe(1);
    expect(app.count(`id:${P}-with-note-note-toggle`)).toBe(0);
  });

  test("a choice without a label is named by its field", async () => {
    const app = await openUnit(P);
    expect(app.accessibility(`id:${P}-no-label-options`)?.label).toBe("size");
  });
});
