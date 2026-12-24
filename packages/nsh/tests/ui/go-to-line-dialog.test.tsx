import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { goToLineDialogStates, goToLineDocument } from "../../src/ui/go-to-line-dialog.states";
import reactDark from "../../units/go-to-line-dialog/react.dark.layout.json";
import reactLight from "../../units/go-to-line-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const OVERLAY = "go-to-line-dialog-overlay";
const INLINE = "go-to-line-dialog-inline";

const LINE = 20;
const HELPER_PADDING = 12;

/** The panel's height without the lines of its helper, which wraps at the panel's width. */
const aroundHelper = (panel: number | undefined, helper: number | undefined) =>
  heightAroundTexts(panel, [{ height: helper === undefined ? undefined : helper - HELPER_PADDING, line: LINE }]);

const ready = (app: App) =>
  app.waitUntil(() => app.texts().includes("Current Line: 1. Type a line number between 1 and 120 to navigate to."), { timeout: 2000 });

describe("GoToLineDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("go-to-line-dialog", { colorScheme: scheme });
      await ready(app);
      for (const { id } of goToLineDialogStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        const helper = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-helper`);
        const height = app.layout(`id:${id}`)?.height;
        expectReactBox({
          id,
          height: helper ? aroundHelper(height, app.layout(`id:${id}-helper`)?.height) : height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, {
          id,
          height: helper ? aroundHelper(expected.bounds.height, helper.bounds.height) : expected.bounds.height,
          fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    const texts = app.texts();
    const lines = goToLineDocument.split("\n");
    for (const node of reactLight.nodes) {
      if (!node.text || !node.testID?.startsWith("go-to-line-dialog")) continue;
      if (!node.testID.endsWith("-editor")) {
        expect(texts).toContain(node.text);
        continue;
      }
      // React joins the numbers and the lines its editor keeps in the page; how many it keeps is its own choice.
      const drawn = lines.filter((line) => node.text.includes(line));
      const numbers = drawn.map((_, index) => String(index + 1));
      expect(node.text).toBe([...numbers, ...drawn].join(""));
      for (const text of [...numbers, ...drawn]) expect(texts).toContain(text);
    }
  });

  test("the helper names the current line and the range, then the line a number goes to", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    await app.type(`id:${OVERLAY}-input`, "42");
    await app.waitUntil(() => app.texts().includes("Go to line 42"), { timeout: 1000 });
  });

  test("a number past the end goes to the last line", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    await app.type(`id:${OVERLAY}-input`, "999");
    await app.waitUntil(() => app.texts().includes("Go to line 120"), { timeout: 1000 });
  });

  test("without an editor the helper says the editor is unavailable and Go is disabled", async () => {
    const app = await openUnit("go-to-line-dialog");
    expect(app.texts()).toContain("Editor unavailable.");
    expect(app.accessibility(`id:${INLINE}-unavailable-go`)?.disabled).toBe(true);
    await expect(app.press(`id:${INLINE}-unavailable-go`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `open-change:${INLINE}-unavailable:false`)).toBe(0);
  });

  test("Go is disabled until a line number is typed, then goes there and closes once", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    expect(app.accessibility(`id:${INLINE}-go`)?.role).toBe("button");
    expect(app.accessibility(`id:${INLINE}-go`)?.name).toBe("Go");
    expect(app.accessibility(`id:${INLINE}-go`)?.disabled).toBe(true);
    await app.type(`id:${INLINE}-input`, "7");
    await app.waitUntil(() => app.accessibility(`id:${INLINE}-go`)?.disabled === false, { timeout: 1000 });
    await app.press(`id:${INLINE}-go`);
    expect(probeCount(app, `open-change:${INLINE}:false`)).toBe(1);
    await app.waitUntil(() => app.count(`id:${INLINE}`) === 0, { timeout: 1000 });
  });

  test("an open field takes the focus once, although each focus hands it the same props again", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    await app.type(`id:${INLINE}-input`, "7");
    await app.waitUntil(() => app.accessibility(`id:${INLINE}-go`)?.disabled === false, { timeout: 1000 });
    const focuses = goToLineDialogStates.reduce((sum, { id }) => sum + probeCount(app, `focus:${id}`), 0);
    const opened = goToLineDialogStates.filter(({ props }) => props.open).length;
    expect(focuses).toBeGreaterThan(0);
    // Its autoFocus and its own focus call, for each open dialog.
    expect(focuses).toBeLessThanOrEqual(opened * 2);
  });

  test("Enter in the field submits", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    await app.type(`id:${INLINE}-input`, "7");
    await app.waitUntil(() => app.accessibility(`id:${INLINE}-go`)?.disabled === false, { timeout: 1000 });
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, `open-change:${INLINE}:false`) === 1, { timeout: 1000 });
  });

  test("Escape closes the open dialog, one press for each that the fixture has open", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    const opened = goToLineDialogStates.filter(({ props }) => props.open);
    const closed = () => opened.filter(({ id }) => probeCount(app, `open-change:${id}:false`) === 1).length;
    for (let count = 1; count <= opened.length; count++) {
      await app.keyboard.press("escape");
      await app.waitUntil(() => closed() === count, { timeout: 1000 });
    }
    expect(probeCount(app, `open-change:${OVERLAY}:false`)).toBe(1);
    expect(probeCount(app, `open-change:${INLINE}:false`)).toBe(1);
    await app.waitUntil(() => app.count(`id:${INLINE}`) === 0, { timeout: 1000 });
  });

  test("a closed overlay stays mounted but is hidden; a closed inline dialog is not drawn", async () => {
    const app = await openUnit("go-to-line-dialog");
    expect(app.viewStyle(`id:${OVERLAY}-closed`)?.opacity).toBe(0);
    expect(app.count(`id:${INLINE}-closed`)).toBe(0);
  });

  test("the field is labelled by its placeholder", async () => {
    const app = await openUnit("go-to-line-dialog");
    expect(app.count(`id:${OVERLAY}-input >> label:Line number`)).toBe(1);
    expect(app.count(`id:${INLINE}-input >> label:Line`)).toBe(1);
  });

  test("a press outside closes the dialog, a press in its field does not", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    const inlineClosed = () => probeCount(app, `open-change:${INLINE}:false`);
    const pressDown = (selector: string) => app.dragAndHold(selector, { x: 0 }, { hold: 0 });
    await pressDown(`id:${INLINE}-input`);
    await app.waitUntil(() => probeCount(app, `open-change:${OVERLAY}:false`) === 1, { timeout: 1000 });
    expect(inlineClosed()).toBe(0);
    await pressDown(`id:${INLINE}-toolbar`);
    await app.waitUntil(() => inlineClosed() === 1, { timeout: 1000 });
    await app.waitUntil(() => app.count(`id:${INLINE}`) === 0, { timeout: 1000 });
  });

  test("hovering Go shows its hint", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    await app.hover(`id:${INLINE}-go`);
    await app.waitUntil(() => app.shows(`id:${INLINE}-tooltip`), { timeout: 2000 });
    expect(app.texts()).toContain("Go to line");
  });
});
