import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { textSelectionMenuStates, textSelectionStateOf } from "../../src/ui/text-selection-menu.states";
import reactDark from "../../units/text-selection-menu/react.dark.layout.json";
import reactLight from "../../units/text-selection-menu/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = async (state: string, options: { colorScheme?: "light" | "dark" } = {}) => {
  const app = await openUnit("text-selection-menu", options, { state });
  await app.waitFor(`id:${state}`);
  return app;
};

const label = (app: Awaited<ReturnType<typeof open>>, id: string) => app.accessibility(`id:${id}`);

describe("TextSelectionMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the menu is drawn with React's height and fill, ${scheme}`, async () => {
      const state = textSelectionMenuStates[0];
      const app = await open(state.id, { colorScheme: scheme });
      const ids = [state.id, `${state.id}-pill`, `${state.id}-comment`, `${state.id}-notes`, `${state.id}-divider-notes`];
      let compared = 0;
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBeGreaterThan(0);
    });
  }

  test("shows React's texts", async () => {
    const app = await open(textSelectionMenuStates[0].id);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a selection a page frame reports opens the menu, without a session only Comment and Add to notes", async () => {
    const id = "text-selection-menu-desktop";
    const app = await open(id);
    expect(app.texts()).toContain(t("chat.textSelection.actions.comment"));
    expect(app.texts()).toContain(t("chat.textSelection.actions.addToNotes"));
    expect(app.count(`id:${id}-ask`)).toBe(0);
    expect(app.count(`id:${id}-approve`)).toBe(0);
    expect(app.count(`id:${id}-read`)).toBe(0);
    expect(app.count(`id:${id}-divider-ask`)).toBe(0);
  });

  test("with a session the menu offers Ask, approval and Read aloud, each a labelled button", async () => {
    const id = "text-selection-menu-desktop-session";
    const app = await open(id);
    expect(label(app, `${id}-comment`)).toMatchObject({ role: "button", label: t("chat.textSelection.actions.comment"), disabled: false });
    expect(label(app, `${id}-ask`)).toMatchObject({ role: "button", label: t("chat.textSelection.actions.askOpenChamber") });
    expect(label(app, `${id}-notes`)).toMatchObject({ role: "button", label: t("chat.textSelection.actions.addToNotes") });
    expect(label(app, `${id}-approve`)).toMatchObject({ role: "button", label: "Sounds good" });
    expect(label(app, `${id}-read`)).toMatchObject({ role: "button", label: t("chat.messageBody.tts.readAloud") });
    for (const divider of ["ask", "notes", "approve", "read"]) expect(app.count(`id:${id}-divider-${divider}`)).toBe(1);
  });

  test("Ask OpenChamber opens the BTW composer once, closes the menu and clears the page selection", async () => {
    const id = "text-selection-menu-desktop-session";
    const app = await open(id);
    await app.press(`id:${id}-ask`);
    expect(probeCount(app, `${id}-ask`)).toBe(1);
    expect(probeCount(app, `${id}-focus`)).toBe(1);
    expect(probeCount(app, `${id}-clear`)).toBe(1);
    expect(probeCount(app, `${id}-native-clear`)).toBe(1);
    expect(app.count(`id:${id}`)).toBe(0);
  });

  for (const [key, change] of [["f7", "the answer moves"], ["f8", "the same session is updated"]] as const) {
    test(`a comment being typed stays in the same field when ${change}`, async () => {
      const id = "text-selection-menu-desktop-session";
      const app = await open(id);
      await app.press(`id:${id}-comment`);
      const field = `id:${id}-input-text-field-input`;
      await app.type(field, "o");
      const top = app.layout(`id:${id}`)?.y;
      await app.keyboard.press("n");
      await app.keyboard.press(key);
      if (key === "f7") expect(app.layout(`id:${id}`)?.y).toBe((top ?? 0) + 5);
      await app.keyboard.press("e");
      expect(app.value(field)).toBe("one");
      expect(probeCount(app, `${id}-field-built`)).toBe(1);
    });
  }

  test("Read aloud plays the selection once and closes the menu", async () => {
    const id = "text-selection-menu-desktop-session";
    const app = await open(id);
    await app.press(`id:${id}-read`);
    expect(probeCount(app, `${id}-play`)).toBe(1);
    expect(app.count(`id:${id}`)).toBe(0);
  });

  test("while reading, the button stops the reading and keeps the menu", async () => {
    const id = "text-selection-menu-desktop-reading";
    const app = await open(id);
    expect(label(app, `${id}-read`)).toMatchObject({ label: t("chat.messageBody.tts.stopSpeaking") });
    await app.press(`id:${id}-read`);
    expect(probeCount(app, `${id}-stop`)).toBe(1);
    expect(probeCount(app, `${id}-play`)).toBe(0);
    expect(app.count(`id:${id}`)).toBe(1);
  });

  test("VS Code has no Add to notes", async () => {
    const id = "text-selection-menu-desktop-vscode";
    const app = await open(id);
    expect(app.count(`id:${id}-notes`)).toBe(0);
    expect(app.count(`id:${id}-divider-notes`)).toBe(0);
  });

  test("an extension's selection actions run once with the selection and close the menu", async () => {
    const id = "text-selection-menu-desktop-actions";
    const app = await open(id);
    expect(app.count(`id:${id}-divider-actions`)).toBe(1);
    expect(label(app, `${id}-action-fixture-guest:pin`)).toMatchObject({ role: "button", label: "Pin quote" });
    expect(app.texts()).not.toContain("Pin quote");
    expect(app.texts()).toContain("Translate");
    await app.press(`id:${id}-action-fixture-guest:summarize`);
    expect(probeCount(app, `${id}-action`)).toBe(1);
    expect(app.count(`id:${id}`)).toBe(0);
  });

  test("Comment opens the comment field over the marked selection", async () => {
    const id = "text-selection-menu-desktop-session";
    const app = await open(id);
    await app.press(`id:${id}-comment`);
    await app.waitFor(`id:${id}-input`);
    expect(app.count(`id:${id}-pill`)).toBe(0);
    expect(app.count(`id:${id}-highlight-0`)).toBe(1);
    expect(probeCount(app, `${id}-clear`)).toBe(0);
    expect(probeCount(app, `${id}-native-clear`)).toBe(1);
  });

  test("typing over a shown menu opens the comment with that text", async () => {
    const id = "text-selection-menu-desktop-session";
    const app = await open(id);
    await app.keyboard.press("a");
    await app.waitFor(`id:${id}-input`);
    expect(app.count(`id:${id}-pill`)).toBe(0);
  });

  test("cancelling the comment closes the menu and clears the page selection once", async () => {
    const id = "text-selection-menu-desktop-session";
    const app = await open(id);
    await app.press(`id:${id}-comment`);
    await app.waitFor(`id:${id}-input`);
    await app.keyboard.press("escape");
    expect(app.count(`id:${id}`)).toBe(0);
    expect(probeCount(app, `${id}-clear`)).toBe(1);
  });

  test("Add to notes shows its spinner and takes no second press while the note is distilled", async () => {
    const id = "text-selection-menu-desktop-session";
    const app = await open(id);
    await app.press(`id:${id}-notes`);
    await app.waitFor(`id:${id}-notes-loading`);
    expect(app.enabled(`id:${id}-notes`)).toBe(false);
    await expect(app.press(`id:${id}-notes`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${id}-note`)).toBe(0);
  });

  test("a selection near the top puts the menu below it", async () => {
    const state = textSelectionStateOf("text-selection-menu-desktop-below");
    const app = await open(state.id);
    const menu = app.layout(`id:${state.id}`);
    const fixture = app.layout("id:fixture");
    expect(menu && fixture ? menu.y - fixture.y : 0).toBeGreaterThanOrEqual(state.rect.top + state.rect.height);
  });

  test("a selection at the window's edge keeps the menu 8 points inside it", async () => {
    const id = "text-selection-menu-desktop-edge";
    const app = await open(id);
    expect(app.layout(`id:${id}`)?.x).toBeGreaterThanOrEqual(8);
  });

  test("on a phone the toolbar offers no Quote, and Comment opens the composer with the selected passage", async () => {
    const id = "text-selection-menu-mobile";
    const app = await open(id);
    expect(app.texts()).toContain(t("chat.textSelection.actions.read"));
    expect(label(app, `${id}-approve`)).toMatchObject({ role: "button" });
    await app.press(`id:${id}-comment`);
    expect(probeCount(app, `${id}-mobile-comment`)).toBe(1);
    expect(app.count(`id:${id}`)).toBe(0);
    expect(app.count(`id:${id}-highlight`)).toBe(1);
  });

  test("on a phone without a session there is no Ask, approval or Read", async () => {
    const id = "text-selection-menu-mobile-no-session";
    const app = await open(id);
    expect(app.count(`id:${id}-ask`)).toBe(0);
    expect(app.count(`id:${id}-approve`)).toBe(0);
    expect(app.count(`id:${id}-read`)).toBe(0);
  });
});
