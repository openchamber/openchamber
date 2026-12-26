import { expect, open, test } from "nsh/test";

test("an answer from before the connection was lost does not say that it is back", async () => {
  const app = await open("./connection-lost-app.tsx", { platform: "macos" });
  await app.waitUntil(() => app.texts().includes("down connected=false answers=0"));
  await app.press("id:late-answer");
  await app.waitUntil(() => app.texts().some((text) => text.endsWith("answers=1")));
  expect(app.texts()).toContain("down connected=false answers=1");
});
