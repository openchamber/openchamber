import { expect, open, test } from "nsh/test";

test("the engine is told once that a chat's saved rows had a visible frame, and not about the server's rows", async () => {
  const app = await open("./saved-chat-frame-app.tsx");
  await app.press("id:place");
  await app.waitUntil(() => app.storage().events?.includes("shown s1") === true);
  expect(app.storage().events).toContain("place;shown s1;");
  await app.press("id:server");
  await app.waitUntil(() => app.storage().events?.includes("server") === true);
  expect(app.storage().events?.split("shown").length).toBe(2);
});
