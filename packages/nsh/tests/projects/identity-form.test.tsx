import { expect, open, test } from "nsh/test";

test("a queued identity save keeps the draft and icon of the project it started on", async () => {
  const app = await open("./identity-form-app.tsx");
  await app.press("id:switch");
  await app.waitUntil(() => app.shows("text:Beta"));
  await app.press("id:save");
  await app.waitUntil(() => app.storage().save !== undefined);
  expect(JSON.parse(app.storage().save)).toEqual({ id: "a", label: "Alpha edited" });
  expect(app.storage().removedFor).toBe("a");
  expect(app.shows("text:Beta")).toBe(true);
});
