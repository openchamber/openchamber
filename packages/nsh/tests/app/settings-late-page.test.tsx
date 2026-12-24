import { expect, open, test } from "nsh/test";

const page = "id:settings-view-nav-isolated-spaces";

test("Isolated spaces joins Settings when it is turned on later, and stays open when its own page turns it off", async () => {
  const app = await open("./settings-late-page-app.tsx", { platform: "macos", width: 1280, height: 800 });
  await app.press("id:open");
  await app.waitFor("text:about page");
  expect(app.shows(page)).toBe(false);
  await app.press("id:settings-view-close");
  await app.press("id:on");
  await app.press("id:open");
  await app.waitFor(page);
  await app.press(page);
  await app.waitFor("text:spaces page");
  await app.press("id:off");
  expect(app.shows("text:spaces page")).toBe(true);
});
