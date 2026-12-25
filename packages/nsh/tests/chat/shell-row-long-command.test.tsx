import { expect, open, test } from "nsh/test";

test("a Shell row with a command of many coloured pieces opens and keeps answering", async () => {
  const app = await open("./shell-row-long-command-app.tsx", { platform: "macos", width: 800, height: 400 });
  await app.press("id:open");
  await app.waitFor("id:row");
  expect(app.layout("id:row")?.height).toBeGreaterThan(0);
  expect(app.count("ls;".repeat(29) + "ls")).toBe(1);
});
