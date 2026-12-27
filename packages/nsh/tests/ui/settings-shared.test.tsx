import { expect, open, test } from "nsh/test";

const openApp = (platform: "macos" | "web" = "macos") => open("./settings-shared-app.tsx", { platform, width: 800, height: 700 });

test("the Add card of a settings page is found and lit by the settings search", async () => {
  const app = await openApp();
  const plain = app.viewStyle("id:add")?.backgroundColor ?? null;
  await app.press("id:reveal");
  await app.waitFor("text:found:true");
  expect(app.viewStyle("id:add")?.backgroundColor ?? null).not.toEqual(plain);
});

test("the card search keeps its focus while typing changes its value", async () => {
  const app = await openApp();
  await app.type("label:Search", "");
  await app.keyboard.press("a");
  await app.waitFor("text:query:a");
  await app.keyboard.press("b");
  await app.waitFor("text:query:ab");
});

for (const platform of ["macos", "web"] as const) test(`Escape in a number field closes the dialog around it, ${platform}`, async () => {
  const app = await openApp(platform);
  await app.press("id:open");
  await app.waitFor("label:Number");
  await app.type("label:Number", "");
  await app.keyboard.press("Escape");
  await app.waitFor("text:open:false");
});
