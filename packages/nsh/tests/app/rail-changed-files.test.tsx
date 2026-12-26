import { expect, open, test } from "nsh/test";

const start = () => open("./rail-changed-files-app.tsx", { width: 700, height: 400, platform: "macos" });

test("the rail reads no Git in a draft's folder when a chat with a Work status card replaces the draft", async () => {
  const app = await start();
  await app.press("id:fits");
  await app.wait(300);
  expect(app.texts()).toContain("0 changed; read: nothing");
});

test("the rail reads only the chat's folder when the chat has no room for the card", async () => {
  const app = await start();
  await app.press("id:narrow");
  await app.wait(300);
  expect(app.texts()).toContain("0 changed; read: /elsewhere");
});
