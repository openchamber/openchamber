import { expect, open, test } from "nsh/test";

test("the More actions menu that started the selection stays closed when the selection ends", async () => {
  const app = await open("./chat-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: "message-actions" } } });
  await app.hover("id:transcript-row-u:m1");
  await app.press("id:transcript-row-u:m1 >> label:More actions");
  await app.press("label:Select messages");
  await app.waitFor("text:1 selected");
  await app.press("label:Cancel");
  await app.wait(600);
  expect(app.count("label:Select messages")).toBe(0);
});
