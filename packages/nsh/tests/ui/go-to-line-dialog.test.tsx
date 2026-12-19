import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { goToLineDialogStates } from "../../src/ui/go-to-line-dialog.states";
import reactDark from "../../units/go-to-line-dialog/react.dark.layout.json";
import reactLight from "../../units/go-to-line-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const OVERLAY = "go-to-line-dialog-overlay";
const INLINE = "go-to-line-dialog-inline";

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
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text && node.testID?.startsWith("go-to-line-dialog")) expect(texts).toContain(node.text);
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

  test("Enter in the field submits", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    await app.type(`id:${INLINE}-input`, "7");
    await app.waitUntil(() => app.accessibility(`id:${INLINE}-go`)?.disabled === false, { timeout: 1000 });
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, `open-change:${INLINE}:false`) === 1, { timeout: 1000 });
  });

  test("Escape closes every open dialog", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, `open-change:${OVERLAY}:false`) === 1, { timeout: 1000 });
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
    expect(app.accessibility(`id:${OVERLAY}-input`)?.name ?? app.texts().find((text) => text === "Line number")).toBe("Line number");
  });

  test("hovering Go shows its hint", async () => {
    const app = await openUnit("go-to-line-dialog");
    await ready(app);
    await app.hover(`id:${INLINE}-go`);
    await app.waitUntil(() => app.shows(`id:${INLINE}-tooltip`), { timeout: 2000 });
    expect(app.texts()).toContain("Go to line");
  });
});
