import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { MESSAGE_SELECTION_RECORDING_ID, messageSelectionBarStates } from "../../src/ui/message-selection-bar.states";
import reactDark from "../../units/message-selection-bar/react.dark.layout.json";
import reactLight from "../../units/message-selection-bar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { MESSAGE_SELECTION_SURFACE } from "../../src/ui/message-selection-bar";

const SELECTED = "message-selection-bar-selected";
const EMPTY = "message-selection-bar-empty";
const LIT = "#181514ff";
const PLAIN = "#161312ff";

describe("MessageSelectionBar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("message-selection-bar", { colorScheme: scheme });
      const ids = messageSelectionBarStates.flatMap(({ id }) => [id, `${id}-cancel`, `${id}-count`, `${id}-markdown`, `${id}-image`]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background === LIT ? PLAIN : expected.background,
        });
      }
    });
  }

  test("the dark bar carries React's sheen over its upper half, which the test host does not report as a fill", () => {
    expect(reactDark.nodes.find((node: { testID: string | null }) => node.testID === SELECTED)?.background).toBe(LIT);
    const classes = MESSAGE_SELECTION_SURFACE.split(" ");
    for (const name of ["dark:bg-linear-to-b", "from-foreground/1", "to-transparent", "to-50%"]) expect(classes).toContain(name);
  });

  test("shows React's texts", async () => {
    const app = await openUnit("message-selection-bar");
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("counts the selection, or says nothing is selected and disables both exports", async () => {
    const app = await openUnit("message-selection-bar");
    expect(app.texts()).toContain("3 selected");
    expect(app.texts()).toContain("Nothing selected");
    expect(app.accessibility(`id:${EMPTY}-markdown`)?.disabled).toBe(true);
    await expect(app.press(`id:${EMPTY}-image`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `export:${EMPTY}:image`)).toBe(0);
  });

  for (const [kind, other] of [["markdown", "image"], ["image", "markdown"]]) {
    test(`${kind} starts once and both export buttons stay disabled while it is pending`, async () => {
      const app = await openUnit("message-selection-bar");
      await app.press(`id:${SELECTED}-${kind}`);
      expect(probeCount(app, `export:${SELECTED}:${kind}`)).toBe(1);
      expect(app.accessibility(`id:${SELECTED}-${kind}`)?.disabled).toBe(true);
      await expect(app.press(`id:${SELECTED}-${other}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `export:${SELECTED}:${other}`)).toBe(0);
      await app.press(`id:${SELECTED}-cancel`);
      expect(probeCount(app, `end:${SELECTED}`)).toBe(1);
      expect(app.texts()).not.toContain("3 selected");
    });
  }

  test("Escape ends the selection", async () => {
    const app = await openUnit("message-selection-bar", {}, { case: SELECTED });
    expect(app.accessibility(`id:${SELECTED}-cancel`)).toMatchObject({ name: "Cancel", role: "button", disabled: false });
    await app.keyboard.press("escape");
    expect(probeCount(app, `end:${SELECTED}`)).toBe(1);
    expect(app.texts()).toContain("Nothing selected");
  });

  test("Escape ends the selection while the pointer shows the Cancel hint", async () => {
    const app = await openUnit("message-selection-bar", {}, { case: SELECTED });
    const shown = app.texts().filter((text) => text === "Cancel").length;
    await app.hover(`id:${SELECTED}-cancel`);
    await app.waitUntil(() => app.texts().filter((text) => text === "Cancel").length === shown + 1);
    await app.keyboard.press("escape");
    expect(probeCount(app, `end:${SELECTED}`)).toBe(1);
    await app.waitUntil(() => app.texts().filter((text) => text === "Cancel").length === shown);
  });

  test("Tab and Enter activate Cancel once", async () => {
    const app = await openUnit("message-selection-bar", {}, { case: SELECTED });
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `end:${SELECTED}`)).toBe(1);
    expect(app.texts()).toContain("Nothing selected");
  });

  test("the phone recording state keeps named export controls without text labels", async () => {
    const app = await openUnit("message-selection-bar", {}, { case: MESSAGE_SELECTION_RECORDING_ID });
    expect(app.accessibility(`id:${MESSAGE_SELECTION_RECORDING_ID}-markdown`)).toMatchObject({ name: "Copy Markdown", role: "button", disabled: false });
    expect(app.accessibility(`id:${MESSAGE_SELECTION_RECORDING_ID}-image`)).toMatchObject({ name: "Save image", role: "button", disabled: false });
    expect(app.texts()).not.toContain("Markdown");
    expect(app.texts()).not.toContain("Image");
  });

  test("the phone bar shows the bare count and short labels", async () => {
    const app = await openUnit("message-selection-bar");
    expect(app.texts()).toContain("3");
    expect(app.texts()).toContain("Markdown");
  });
});
