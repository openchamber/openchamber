import { expect, open, test } from "nsh/test";

test("other matches already open stay loaded when another result opens or the search updates", async () => {
  const app = await open("./archive-search-results-app.tsx", { width: 600, height: 500, platform: "macos" });
  await app.press("id:expand-a");
  await app.waitFor("id:match-msg-a");
  await app.press("id:expand-b");
  await app.waitFor("id:match-msg-b");
  await app.press("id:refresh");
  await app.waitFor("id:match-msg-a");
  expect(app.texts()).toContain("reads:a,b");
});
