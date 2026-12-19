import { expect, open, test } from "nsh/test";

test("a panel given a new state object keeps its own state, shows the new values and calls the new handler", async () => {
  const app = await open("./live-props-app.tsx", { platform: "macos", width: 500, height: 300 });
  await app.press("id:own");
  await app.waitFor("text:made 1, own 1, first");
  await app.press("id:second");
  await app.waitFor("text:made 1, own 1, second");
  await app.press("id:act");
  await app.waitFor("text:acted on second");
  await app.press("id:hide");
  await app.waitFor("text:hidden");
  expect(app.shows("id:own")).toBe(false);
});
