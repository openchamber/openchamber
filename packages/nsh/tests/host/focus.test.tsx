import { expect, open, test, type App } from "nsh/test";

import { clearFocusedIfHeldBy, focusedField, setFocused, type FocusedField } from "../../src/host/focus";

const field = (kind: FocusedField["kind"]): FocusedField => ({ kind, blur: () => clearFocusedIfHeldBy(fields[kind]) });
const fields = { input: field("input"), textarea: field("textarea") };

test("the focused field follows the last focus, and a late blur of the old field keeps the new one", () => {
  expect(focusedField()).toBe(null);
  setFocused(fields.input);
  setFocused(fields.textarea);
  clearFocusedIfHeldBy(fields.input);
  expect(focusedField()).toBe(fields.textarea);
  fields.textarea.blur();
  expect(focusedField()).toBe(null);
});

const shown = (app: App) => app.texts().find((text) => text.startsWith("typed:"));
const focusField = (app: App, kind: string) => kind === "note" ? app.press("id:note") : app.host.send("focus-field");
const typeLate = (app: App) => app.host.send("late-letter");

for (const kind of ["file", "note", "find", "comment"]) {
  test(`a letter pressed before the ${kind} field took the keyboard does not bring it back to the message field`, async () => {
    const app = await open("./focus-app.tsx", { platform: "macos", host: { params: { kind } } });
    await typeLate(app);
    expect(shown(app)).toBe("typed:s");
    await focusField(app, kind);
    await typeLate(app);
    expect(shown(app)).toBe("typed:s");
    await app.host.send("leave-field");
    await typeLate(app);
    expect(shown(app)).toBe("typed:ss");
  });

  test(`a ${kind} field focused in the panel's own window leaves typing in the main window to the message field`, async () => {
    const app = await open("./focus-app.tsx", { platform: "macos", host: { params: { kind, panel: "true" } } });
    await app.waitUntil(() => app.window("panel").state()?.focused === true);
    await focusField(app, kind);
    await typeLate(app);
    expect(shown(app)).toBe("typed:");
    await app.host.send("main-window");
    await app.waitUntil(() => app.window("main").state()?.focused === true);
    await typeLate(app);
    expect(shown(app)).toBe("typed:s");
  });
}
