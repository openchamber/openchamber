import { expect, open, test } from "nsh/test";

const fixture = (rtl = false) => open("./vscode-sidebar-resize-app.tsx", {
  width: 800, height: 600, host: { params: { rtl: String(rtl) } },
});

test("drag preview is clamped, committed on release, and restored from storage", async () => {
  const app = await fixture();
  await app.press("id:start");
  await app.press("id:wide");
  await app.waitFor("text:ready:520:300:true");
  await app.press("id:end");
  await app.waitFor("text:ready:520:520:false");
  await app.press("id:reload");
  await app.waitFor("text:Reloaded from storage");
  await app.waitFor("text:ready:520:520:false");
  expect(app.texts()).toContain("ready:520:520:false");
});

test("closing the sidebar during a drag saves its last preview", async () => {
  const app = await fixture();
  await app.press("id:start");
  await app.press("id:plus-60");
  await app.waitFor("text:ready:360:300:true");
  await app.press("id:hide");
  await app.waitFor("text:ready:360:360:false");
  await app.press("id:show");
  expect(app.texts()).toContain("ready:360:360:false");
});

test("termination commits the preview and later moves cannot take over", async () => {
  const app = await fixture();
  await app.press("id:start");
  await app.press("id:minus-40");
  await app.press("id:foreign");
  await app.waitFor("text:ready:260:300:true");
  await app.press("id:end");
  await app.press("id:plus-60");
  expect(app.texts()).toContain("ready:260:260:false");
});

test("right-to-left drag reverses its physical direction and respects the minimum", async () => {
  const app = await fixture(true);
  await app.waitFor("text:ready:300:300:false");
  await app.press("id:start");
  await app.press("id:minus-40");
  await app.waitFor("text:ready:340:300:true");
  await app.press("id:wide");
  await app.waitFor("text:ready:196:300:true");
  await app.press("id:end");
  await app.waitFor("text:ready:196:196:false");
});

test("a native drag reaches the handle's responder handlers", async () => {
  const app = await fixture();
  await app.touch([{ id: 1, actions: [
    { type: "down", target: "id:handle", position: { x: 12, y: 18 } },
    { type: "move", position: { x: 72, y: 18 } },
    { type: "up" },
  ] }]);
  await app.waitFor("text:ready:360:360:false");
});
