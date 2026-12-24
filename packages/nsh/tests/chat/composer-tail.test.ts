import { expect, open, test } from "nsh/test";

test("rows above the composer lift the chat's end and give the room back when they go", async () => {
  const app = await open("./composer-tail-app.tsx", { platform: "macos", width: 900, height: 700 });
  await app.waitFor("text:tail 208");
  await app.press("id:rows");
  await app.waitFor("text:tail 241");
  await app.press("id:rows");
  await app.waitFor("text:tail 337");
  await app.press("id:rows");
  await app.waitFor("text:tail 208");
  await app.press("id:typed");
  await app.press("id:typed");
  await app.press("id:rows");
  await app.waitFor("text:tail 241");
});
