import { expect, open, test } from "nsh/test";

test("a hint builds its content when it opens, keeps it while it fades and drops it when it is gone", async () => {
  const app = await open("./tooltip-content-app.tsx", { platform: "web", width: 600, height: 400, clock: {} });
  expect(app.texts()).toContain("built 0 alive 0");
  await app.hover("id:trigger");
  await app.clock?.runFor(400);
  expect(app.shows("id:card")).toBe(true);
  expect(app.texts()).toContain("built 1 alive 1");
  await app.keyboard.press("escape");
  await app.clock?.runFor(30);
  expect(app.texts()).toContain("built 1 alive 1");
  await app.clock?.runFor(400);
  expect(app.shows("id:card")).toBe(false);
  expect(app.texts()).toContain("built 1 alive 0");
});
