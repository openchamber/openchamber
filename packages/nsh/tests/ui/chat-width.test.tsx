import { expect, open, test } from "nsh/test";

test("a chat width that the layout never reports is dropped again", async () => {
  const app = await open("./chat-width-app.tsx", { platform: "macos", width: 400, height: 200, clock: {} });
  expect(app.texts()).toContain("widths 900");
  await app.host.send("grow", null);
  await app.clock!.runFor(100);
  expect(app.texts()).toContain("widths 900 600 900");
});
