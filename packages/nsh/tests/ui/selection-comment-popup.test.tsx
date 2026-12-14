import { describe, expect, test } from "nsh/test";

import {
  mobileCommentPopupState,
  mobilePopupState,
  narrowPopupState,
  selectionCommentPopupStates,
} from "../../src/ui/selection-comment-popup.states";
import reactDark from "../../units/selection-comment-popup/react.dark.layout.json";
import reactLight from "../../units/selection-comment-popup/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import type { ReferenceDump } from "../helpers/reference-a";

const unit = "selection-comment-popup";
const base = `${unit}-base`;
const baseButton = `id:${base}-button`;
type PopupReference = { nodes: (ReferenceDump["nodes"][number] & { text: string | null })[] };
type FixtureReferences = { light: PopupReference; dark: PopupReference };
const referenceByScheme: FixtureReferences = { light: reactLight, dark: reactDark };

describe("SelectionCommentPopup", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every desktop state and part has React's height and fill, ${scheme}`, async () => {
      const reference = referenceByScheme[scheme];
      const app = await openUnit(unit, { colorScheme: scheme });
      const ids = selectionCommentPopupStates.flatMap(({ id, commentMode, highlight }) => [
        id,
        ...(commentMode ? [`${id}-input`] : [`${id}-pill`, `${id}-button`]),
        ...(highlight ? [`${id}-highlight`] : []),
      ]);
      expect(reference.nodes.map(({ testID }) => testID).sort()).toEqual(ids.sort());
      await app.waitUntil(() => app.layout(`id:${unit}-clamped`)?.y === 8);
      expectHeightsAndFills(app, reference, ids);
      const texts = reference.nodes.flatMap(({ text }) => text ? [text] : []);
      expect(texts).toContain("Comment");
      for (const text of texts) expect(app.texts()).toContain(text);
      await expectHoverFill(app, reference, `${base}-button`);
      expect(probeCount(app, `comment:${base}:[]`)).toBe(0);
    });
  }

  test("the default pill is centered above the selection and has the translated button name and description", async () => {
    const app = await openUnit(unit, {}, { state: base });
    expect(app.accessibility(baseButton)).toMatchObject({
      role: "button", name: "Comment", description: "Comment on selection", disabled: false,
    });
    await app.waitUntil(() => {
      const box = app.layout(`id:${base}`);
      return !!box && Math.abs(box.x + box.width / 2 - 200) <= 1 && Math.abs(box.y + box.height - 120) <= 1;
    });
    expect(app.shows(`id:${base}-input`)).toBe(false);
    expect(app.texts()).toContain("Comment");
    expect(app.count(`id:${base}-icon`)).toBe(0);
  });

  for (const activation of ["press", "enter", "space"] as const) {
    test(`${activation} opens the supplied comment field with one callback`, async () => {
      const app = await openUnit(unit, {}, { state: base });
      if (activation === "press") {
        await app.press(baseButton);
      } else {
        await app.keyboard.press(activation);
        expect(app.shows(baseButton)).toBe(true);
        expect(probeCount(app, `comment:${base}:[]`)).toBe(0);
        await app.keyboard.press("tab");
        if (activation === "enter") {
          await app.keyboard.press("escape");
          expect(app.shows(baseButton)).toBe(true);
        }
        await app.keyboard.press(activation);
      }
      await app.waitFor(`id:${base}-input`);
      expect(app.texts()).toContain("Explain this line");
      expect(app.count(baseButton)).toBe(0);
      expect(probeCount(app, `comment:${base}:[]`)).toBe(1);
    });
  }

  test("desktop comment mode clamps to both window edges without flipping below the selection", async () => {
    const app = await openUnit(unit);
    const clamped = `id:${unit}-clamped`;
    const empty = `id:${unit}-empty`;
    await app.waitUntil(() => app.layout(clamped)?.x === 852 && app.layout(empty)?.x === 8);
    expect(app.layout(clamped)).toMatchObject({ x: 852, y: 8, width: 420 });
    const emptyBox = app.layout(empty);
    expect((emptyBox?.y ?? 0) + (emptyBox?.height ?? 0)).toBe(792);
    expect(app.count(`${empty}-button`)).toBe(0);
    expect(app.shows(`${empty}-input`)).toBe(true);
    expect(app.texts()).toContain(selectionCommentPopupStates.find(({ id }) => id === `${unit}-comment`)?.commentText);
  });

  test("the open field stays in view and keeps its content when the viewport narrows", async () => {
    const app = await openUnit(narrowPopupState.id);
    await app.waitUntil(() => app.layout(`id:${narrowPopupState.id}`)?.width === 420);
    await app.setViewport(390, 600);
    await app.waitUntil(() => app.layout(`id:${narrowPopupState.id}`)?.x === 70);
    expect(app.layout(`id:${narrowPopupState.id}`)).toMatchObject({ x: 70, y: 8, width: 312 });
    expect(app.texts()).toContain(narrowPopupState.commentText);
    expect(app.count(`id:${narrowPopupState.id}-button`)).toBe(0);
  });

  test("the highlight stays in viewport coordinates when the desktop pill opens", async () => {
    const id = `${unit}-highlight`;
    const app = await openUnit(unit, {}, { state: id });
    const highlight = { x: 940, y: 124, width: 120, height: 20 };
    expect(app.layout(`id:${id}-highlight`)).toMatchObject(highlight);
    await app.press(`id:${id}-button`);
    await app.waitFor(`id:${id}-input`);
    expect(app.layout(`id:${id}-highlight`)).toMatchObject(highlight);
    expect(app.texts()).toContain("Selected text");
    expect(probeCount(app, `comment:${id}:[]`)).toBe(1);
  });

  test("the RTL phone pill docks above the safe area, names Comment in Arabic, and opens on tap", async () => {
    const { id, commentText } = mobilePopupState;
    const app = await openUnit(id, { platform: "ios", width: 390, height: 600, safeArea: { bottom: 20 } });
    const buttonID = `id:${id}-button`;
    await app.waitUntil(() => app.accessibility(buttonID)?.name === "تعليق");
    expect(app.accessibility(buttonID)).toMatchObject({
      role: "button", name: "تعليق", description: "التعليق على التحديد", disabled: false,
    });
    const pill = app.layout(`id:${id}-pill`);
    const icon = app.layout(`id:${id}-icon`);
    expect(icon).toMatchObject({ width: 16, height: 16 });
    expect(Math.abs((icon?.x ?? 0) + 36 - ((pill?.x ?? 0) + (pill?.width ?? 0)))).toBeLessThanOrEqual(1);
    expect(Math.abs((pill?.y ?? 0) + (pill?.height ?? 0) - 572)).toBeLessThanOrEqual(1);
    const highlight = { x: 100, y: 304, width: 120, height: 20 };
    expect(app.layout(`id:${id}-highlight`)).toMatchObject(highlight);
    await app.press(buttonID);
    await app.waitFor(`id:${id}-input`);
    expect(app.count(buttonID)).toBe(0);
    expect(app.texts()).toContain(commentText);
    expect(app.layout(`id:${id}-highlight`)).toMatchObject(highlight);
    expect(probeCount(app, `comment:${id}:[]`)).toBe(1);
  });

  test("a pointer over the phone layout does not add hover fill", async () => {
    const { id } = mobilePopupState;
    const app = await openUnit(id, { clock: {} });
    const buttonID = `id:${id}-button`;
    await app.waitUntil(() => app.accessibility(buttonID)?.name === "تعليق");
    await app.hover(buttonID);
    expect(app.viewStyle(buttonID)?.backgroundColor ?? null).toBeNull();
    expect(probeCount(app, `comment:${id}:[]`)).toBe(0);
  });

  for (const key of ["enter", "space"] as const) {
    test(`Tab reaches the phone pill and ${key} activates it`, async () => {
      const { id, commentText } = mobilePopupState;
      const app = await openUnit(id);
      const buttonID = `id:${id}-button`;
      await app.waitUntil(() => app.accessibility(buttonID)?.name === "تعليق");
      await app.keyboard.press("tab");
      expect(app.shows(buttonID)).toBe(true);
      expect(probeCount(app, `comment:${id}:[]`)).toBe(0);
      await app.keyboard.press(key);
      await app.waitFor(`id:${id}-input`);
      expect(app.texts()).toContain(commentText);
      expect(probeCount(app, `comment:${id}:[]`)).toBe(1);
    });
  }

  test("the phone can start with the supplied comment already open", async () => {
    const { id, commentText } = mobileCommentPopupState;
    const app = await openUnit(id);
    expect(app.texts()).toContain(commentText);
    expect(app.shows(`id:${id}-input`)).toBe(true);
    expect(app.count(`id:${id}-button`)).toBe(0);
    expect(app.layout(`id:${id}`)).toMatchObject({ x: 430, width: 420 });
    expect(probeCount(app, `comment:${id}:[]`)).toBe(0);
  });
});
