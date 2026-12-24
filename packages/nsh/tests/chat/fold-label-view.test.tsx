import { expect, open, test } from "nsh/test";

test("work that arrives while the line is changing is shown in the same movement", async () => {
  const app = await open("./fold-label-app.tsx", { platform: "macos", width: 800, height: 200 });
  await app.waitUntil(() => app.texts().includes("Working…"));
  await app.press("id:more");
  for (let frame = 0; frame < 3; frame += 1) await app.press("id:step");
  await app.press("id:more");
  for (let frame = 0; frame < 12; frame += 1) await app.press("id:step");
  expect(app.count("id:activity-description-rest")).toBe(0);
  expect(app.texts()).toContain("Ran 2 commands");
  for (let frame = 0; frame < 40; frame += 1) await app.press("id:step");
  expect(app.count("id:activity-description-rest")).toBe(1);
});
