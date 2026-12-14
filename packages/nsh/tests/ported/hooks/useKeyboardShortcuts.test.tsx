import { expect, open, test } from "nsh/test";

test("settings leaves the stock VS Code binding alone but handles a customized action without a chat owner", async () => {
  const app = await open("./settings-shortcuts-app.tsx");
  await app.press("id:settings");
  expect(app.storage().handled).toBe("false");
  expect(app.texts()).toContain("Settings open");
  await app.press("id:customize");
  await app.press("id:settings");
  expect(app.storage().handled).toBe("true");
  expect(app.texts()).toContain("Settings closed");
});

test("settings yields Escape to IME, menus and earlier handlers, and cancels a prefix before closing", async () => {
  const app = await open("./settings-shortcuts-app.tsx");
  for (const focus of ["ime", "menu", "consumed"]) {
    await app.press(`id:${focus}-escape`);
    expect(app.storage().handled).toBe("false");
    expect(app.texts()).toContain("Settings open");
  }
  await app.press("id:prefix");
  await app.press("id:escape");
  expect(app.storage().handled).toBe("true");
  expect(app.texts()).toContain("Settings open");
  await app.press("id:escape");
  expect(app.texts()).toContain("Settings closed");
});
