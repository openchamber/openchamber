import { describe, expect, test } from "nsh/test";

import interactions from "../../units/note-field/interactions.json";
import reactDark from "../../units/note-field/react.dark.layout.json";
import reactLight from "../../units/note-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const reference = { light: reactLight, dark: reactDark };

describe("NoteField", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every state has the React height, fill and opacity (${scheme})`, async () => {
      const app = await openUnit("note-field", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("note-field");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("note-field");
      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("type" in step && step.type && step.text !== undefined) await app.type(`id:${step.type}`, step.text);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase().replace("control+", "ctrl+"));
      }
      switch (id) {
        case "note-field-opened-by-press":
          expect(probeCount(app, "note-field-closed:open")).toBe(1);
          expect(app.count("id:note-field-closed-toggle")).toBe(0);
          expect(app.enabled("id:note-field-closed-answer")).toBe(false);
          break;
        case "note-field-answered-by-press":
          expect(probeCount(app, "note-field-open:answer:Keep it small")).toBe(1);
          expect(app.enabled("id:note-field-open-answer")).toBe(false);
          break;
        case "note-field-submitted-by-key":
          expect(app.storage().__probe__?.split("note-field-open:submit:").slice(1)).toEqual(["Keep it small\n"]);
          expect(app.value("id:note-field-open-field")).toBe("Keep it small\n");
          expect(app.enabled("id:note-field-open-answer")).toBe(false);
          break;
      }
    });
  }

  test("Command+Enter submits only when the focused note has a submit handler", async () => {
    const app = await openUnit("note-field");
    await app.type("id:note-field-no-submit-field", "First");
    await app.keyboard.press("meta+enter");
    expect(app.enabled("id:note-field-open-answer")).toBe(false);
    await app.type("id:note-field-open-field", "Second");
    await app.keyboard.press("meta+enter");
    expect(probeCount(app, "note-field-open:submit:Second")).toBe(1);
  });

  test("an over-limit edit is not reported as an accepted note", async () => {
    const app = await openUnit("note-field");
    await app.paste("id:note-field-short-field", { text: "abcdef" });
    expect(probeCount(app, "note-field-short:change:abcdef")).toBe(1);
    expect(app.value("id:note-field-short-field")).toBe("abcdef");
    await app.paste("id:note-field-short-field", { text: "ghi" });
    expect(probeCount(app, "note-field-short:change:abcdefghi")).toBe(0);
  });

  test("disabled fields and blank or disabled answers do nothing", async () => {
    const app = await openUnit("note-field");
    for (const id of ["note-field-answer-blank", "note-field-answer-disabled", "note-field-open-answer"]) {
      expect(app.enabled(`id:${id}`)).toBe(false);
      await app.press(`id:${id}`).catch(() => undefined);
      expect(probeCount(app, `${id}:answer`)).toBe(0);
    }
    await app.type("id:note-field-disabled-field", "Changed").catch(() => undefined);
    expect(app.value("id:note-field-disabled-field")).toBe("Keep the change small.");
    await app.press("id:note-field-answer");
    expect(probeCount(app, "note-field-answer:answer")).toBe(1);
  });

  test("the note, resize handle and actions are named", async () => {
    const app = await openUnit("note-field");
    expect(app.accessibility("id:note-field-open-field")?.name).toBe("Note");
    expect(app.accessibility("id:note-field-short-field")?.name).toBe("Note on Scope");
    for (const id of ["note-field-open", "note-field-short", "note-field-no-submit", "note-field-narrow-rtl", "note-field-disabled"]) {
      const resize = app.accessibility(`id:${id}-resize`);
      expect(resize?.role).toBe("adjustable");
      expect(resize?.name).toBe("Resize textarea");
    }
    for (const id of ["note-field-open-answer", "note-field-answer", "note-field-answer-blank", "note-field-answer-disabled"]) {
      const answer = app.accessibility(`id:${id}`);
      expect(answer?.role).toBe("button");
      expect(answer?.name).toBe("Answer with the note only");
    }
    const toggle = app.accessibility("id:note-field-closed-toggle");
    expect(toggle?.role).toBe("button");
    expect(toggle?.name).toBe("Add a note");
  });
});
