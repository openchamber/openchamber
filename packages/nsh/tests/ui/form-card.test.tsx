import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { formCardStates } from "../../src/ui/form-card.states";
import reactDark from "../../units/form-card/react.dark.layout.json";
import reactLight from "../../units/form-card/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const open = (state: string) => openUnit("form-card", {}, { state });

describe("FormCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the card matches the React geometry, fill, and texts in ${scheme}`, async () => {
      const app = await openUnit("form-card", { colorScheme: scheme });
      for (const id of ["card-in-chat", "card-in-chat-header", "card-in-chat-footer", "card-in-chat-submit", "card-in-chat-cancel"]) {
        const node = react.nodes.find((candidate: { testID: string | null }) => candidate.testID === id);
        if (!node) throw new Error(`No React measurement for ${id}`);
        expectReactBox({ id: node?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: node?.testID, height: node.bounds.height, fill: node.background });
      }
      const actual = app.texts();
      for (const node of react.nodes) if (node.text) expect(actual).toContain(node.text);
    });
  }

  test("every fixture opens the real card", async () => {
    for (const state of formCardStates) {
      const app = await open(state.id);
      expect(app.count(`id:${state.id}`)).toBe(1);
    }
  });

  test("the inline card does not submit while an optional answer is blank", async () => {
    const app = await open("card-in-chat");
    const a11y = app.accessibility("id:card-in-chat-submit");
    expect({ name: a11y?.name, role: a11y?.role, disabled: a11y?.disabled }).toEqual({ name: t("chat.formCard.submit"), role: "button", disabled: true });
    await app.press("id:card-in-chat-color-option-0");
    await app.type("id:card-in-chat-note-text", "\n");
    expect(app.storage()["card-reply"]).toBeUndefined();
    await app.type("id:card-in-chat-note-text", "My note");
    await app.press("id:card-in-chat-submit");
    await app.waitUntil(() => Boolean(app.storage()["card-reply"]));
    expect(JSON.parse(app.storage()["card-reply"])).toEqual({ sessionId: "session-1", formId: "form-card-color", answer: { color: "red", note: "My note" } });
    expect(app.count("id:card-in-chat")).toBe(0);
  });

  test("the sheet reports required fields and permits an unanswered optional field", async () => {
    const app = await open("card-side-sheet");
    await app.press("id:card-side-sheet-submit");
    expect(app.texts()).toContain(t("chat.formCard.missingRequired"));
    expect(app.storage()["card-reply"]).toBeUndefined();
    await app.press("id:card-side-sheet-color-option-1");
    await app.press("id:card-side-sheet-submit");
    await app.waitUntil(() => Boolean(app.storage()["card-reply"]));
    expect(JSON.parse(app.storage()["card-reply"]).answer).toEqual({ color: "blue" });
  });

  test("the card keeps the saved dock step and restores edits after remount", async () => {
    const app = await open("card-restored");
    await app.type("id:card-restored-note-text", " updated");
    await app.keyboard.press("ctrl+e");
    await app.keyboard.press("ctrl+r");
    expect(app.count("id:card-restored")).toBe(0);
    await app.keyboard.press("ctrl+r");
    await app.waitFor("id:card-restored-note-text");
    const stored = JSON.parse(app.storage()["card-draft"]);
    expect({ note: stored.values.note.text, step: stored.step }).toEqual({ note: "Saved note updated", step: 1 });
  });

  test("opening a card acknowledges its link field", async () => {
    const app = await open("card-link");
    await app.type("id:card-link-note-text", "Read it");
    await app.press("id:card-link-submit");
    await app.waitUntil(() => Boolean(app.storage()["card-reply"]));
    expect(JSON.parse(app.storage()["card-reply"]).answer).toEqual({ docs: true, note: "Read it" });
  });

  test("a recovered card can be dismissed offline without sending", async () => {
    const app = await open("card-recovered");
    expect(app.accessibility("id:card-recovered-submit")?.disabled).toBe(true);
    expect(app.accessibility("id:card-recovered-cancel")?.disabled).toBe(false);
    await app.press("id:card-recovered-cancel");
    await app.waitUntil(() => Boolean(app.storage()["card-cancel-recovered"]));
    expect(JSON.parse(app.storage()["card-cancel-recovered"])).toEqual({ sessionId: "session-1", formId: "form-card-color" });
    expect(app.storage()["card-recovered"]).toBeUndefined();
    expect(app.count("id:card-recovered")).toBe(0);
  });
});
