import { describe, expect, open, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";

const FIELDS = { message: "id:message", comment: "label:Comment", note: "id:note-field" } as const;

const openWith = async (...pressed: string[]) => {
  const app = await open("./permission-fields-app.tsx", { platform: "macos", width: 1280, height: 1200 });
  for (const button of pressed) await app.press(`id:${button}`);
  const calls = () => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((line) => /^(card|message|comment|note):/.test(line));
  return { app, calls };
};

describe("a permission card's keys while a text field has the focus", () => {
  for (const [name, field] of Object.entries(FIELDS)) {
    test(`Option+Return answers the card from the ${name} field`, async () => {
      const { app, calls } = await openWith();
      await app.type(field, "a");
      await app.keyboard.press("alt+enter");
      expect(calls()).toEqual(["card:once"]);
      expect(app.value(field)).toBe("a");
    });

    test(`keys the person chose answer it from the ${name} field too`, async () => {
      for (const [button, chord] of [["on-mod", "mod+enter"], ["on-mod", "cmd+enter"], ["on-shift", "shift+enter"]] as const) {
        const { app, calls } = await openWith(button);
        await app.type(field, "a");
        await app.keyboard.press(chord);
        expect({ chord, calls: calls(), value: app.value(field) }).toEqual({ chord, calls: ["card:once"], value: "a" });
      }
    });
  }

  test("a second press while the answer is on its way does nothing", async () => {
    const { app, calls } = await openWith("slow");
    await app.type(FIELDS.message, "a");
    await app.keyboard.press("alt+enter");
    await app.keyboard.press("alt+enter");
    expect(calls()).toEqual(["card:once"]);
  });

  test("the field keeps the key when the card cannot be answered", async () => {
    const lost = await openWith("offline");
    await lost.app.type(FIELDS.message, "a");
    await lost.app.keyboard.press("alt+enter");
    expect(lost.calls()).toEqual(["message:line"]);
    const unsavable = await openWith("unsavable", "always-on-alt");
    await unsavable.app.type(FIELDS.message, "a");
    await unsavable.app.keyboard.press("alt+enter");
    expect(unsavable.calls()).toEqual(["message:line"]);
  });
});
