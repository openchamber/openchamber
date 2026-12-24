import { expect, open, test } from "nsh/test";

test("a list opened in a dialog ends 4 points before the dialog's bottom edge", async () => {
  const app = await open("./select-in-dialog-app.tsx", { platform: "macos", width: 900, height: 800 });
  await app.press("id:inside");
  await app.waitFor("role:listbox");
  const dialog = app.layout("id:dialog");
  const list = app.layout("role:listbox");
  expect(dialog?.height).toBe(300);
  expect((list?.y ?? 0) + (list?.height ?? 0)).toBe((dialog?.y ?? 0) + 296);
});

test("a list React puts in the page's body may end past the dialog", async () => {
  const app = await open("./select-in-dialog-app.tsx", { platform: "macos", width: 900, height: 800 });
  await app.press("id:body");
  await app.waitFor("role:listbox");
  const dialog = app.layout("id:dialog");
  const list = app.layout("role:listbox");
  expect((list?.y ?? 0) + (list?.height ?? 0)).toBeGreaterThan((dialog?.y ?? 0) + (dialog?.height ?? 0));
});
