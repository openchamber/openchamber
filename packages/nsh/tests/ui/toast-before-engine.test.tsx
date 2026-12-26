import { expect, open, test } from "nsh/test";

test("messages raised before the engine is there show once it is, without those taken back", async () => {
  const app = await open("./toast-before-engine-app.tsx", { platform: "web" });
  expect(app.texts()).toContain("shown:none");
  await app.press("id:engine");
  await app.waitFor("text:shown:Could not load");
});
