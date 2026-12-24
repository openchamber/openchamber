import { expect, open, test } from "nsh/test";

const openApp = () => open("./space-live-app.tsx", { platform: "macos", width: 1000, height: 800 });

test("a space's row shows its size, its actions and the login's name in an access failure", async () => {
  const app = await openApp();
  await app.waitFor("text:Running · 250\u00a0MB");
  expect(app.texts()).toContain("No openai access: Login expired. Sign in to ChatGPT again.");
  expect(app.accessibility("id:row-000000000001-toggle")).toMatchObject({ role: "button", name: "Stop" });
});

test("Delete anyway deletes the unsaved chats, and a refusal shows on the row", async () => {
  const app = await openApp();
  await app.press("id:status-000000000003-row-0-action");
  await app.waitFor('text:Delete "Old prototype"?');
  await app.press("id:space-delete-confirm");
  await app.waitFor("text:Delete anyway");
  await app.press("id:space-delete-confirm");
  await app.waitFor("text:Could not delete: Space is busy. Try again shortly.");
  expect(JSON.parse(app.storage()["space-live.deletes"] ?? "[]")).toEqual(["", "?unsavedChats=delete"]);
});

test("the actions sheet shows the space's status and its actions", async () => {
  const app = await openApp();
  await app.press("id:sheet");
  await app.waitFor("text:Access and network…");
  expect(app.texts().filter((text) => text === "No openai access: Login expired. Sign in to ChatGPT again.")).toHaveLength(2);
});
