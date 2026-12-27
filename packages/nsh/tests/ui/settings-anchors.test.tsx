import { expect, open, test } from "nsh/test";

const openApp = async () => {
  const app = await open("./settings-anchors-app.tsx", { platform: "macos", width: 400, height: 300 });
  await app.press("id:show-first");
  await app.waitFor("id:first");
  return app;
};

for (const [gone, left] of [["second", "first"], ["first", "second"]] as const) {
  test(`a setting on screen twice is still found after the ${gone} one goes away`, async () => {
    const app = await openApp();
    await app.press(`id:drop-${gone}`);
    await app.waitFor(`id:${gone}`, { state: "gone" });
    await app.press("id:reveal");
    await app.waitFor("text:found:true");
    await app.waitFor(`text:${left} lit`);
  });
}

test("of a setting on screen twice only the upper one is lit, also when it appeared later", async () => {
  const app = await openApp();
  await app.press("id:reveal");
  await app.waitFor("text:first lit");
  expect(app.texts()).toContain("second dark");
});

test("a setting that left the screen is not found", async () => {
  const app = await openApp();
  await app.press("id:drop-first");
  await app.press("id:drop-second");
  await app.waitFor("id:second", { state: "gone" });
  await app.press("id:reveal");
  await app.waitFor("text:found:false");
});

test("extension notifications lead to the delivery setting when no extension has any", async () => {
  const app = await openApp();
  await app.press("id:reveal-extensions");
  await app.waitFor("text:found:true");
  await app.waitFor("text:delivery lit");
});
