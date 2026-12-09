import { expect, open, test } from "nsh/test";

test("opens the shell with the native crate linked", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 1280, height: 800 });
  expect(app.texts()).toContain("OpenChamber");
  expect(app.texts()).toContain("native 0.1.0");
});
