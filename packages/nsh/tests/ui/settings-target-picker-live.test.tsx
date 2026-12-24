import { expect, open, test } from "nsh/test";

const PICKER = "id:live-picker";
const STUDIO = "id:live-picker-item-0123456789ab";
const LAPTOP = "id:live-picker-item-0123456789ac";

test("machines that go offline or come back while the menu is open change in place", async () => {
  const app = await open("./settings-target-picker-live-app.tsx", { platform: "macos", width: 1280, height: 800 });
  await app.waitFor(PICKER);
  await app.press(PICKER);
  await app.waitFor(STUDIO);
  expect([app.enabled(STUDIO), app.enabled(LAPTOP)]).toEqual([true, false]);

  await app.keyboard.press("f8");
  await app.waitUntil(() => app.count("id:swapped") === 1);
  expect(app.count(STUDIO)).toBe(1);
  expect([app.enabled(STUDIO), app.enabled(LAPTOP)]).toEqual([false, true]);
  expect(app.texts().filter((text) => text === "offline")).toEqual(["offline"]);
});
