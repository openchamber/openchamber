import { expect, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./pane-move-app.tsx", { platform: "macos", width: 1200, height: 760 });
  await app.waitFor("id:panel-right >> id:pane");
  await app.type("id:field", "typed");
  await app.scroll("id:scroll", 120);
  await app.waitFor("text:made 1 gone 0 top 120 closed 0");
  return app;
};

test("a panel moved to another side keeps its text and scroll position, and takes its toolbar and close shortcut along", async () => {
  const app = await start();
  const homes = ["left", "bottom", "right"];
  for (const [index, home] of homes.entries()) {
    await app.press(`id:move-${home}`);
    await app.waitFor(`id:panel-${home} >> id:pane`);
    await app.waitFor(`id:panel-${home}-header >> id:toolbar`);
    expect(app.count("id:toolbar")).toBe(1);
    expect(app.count("id:pane")).toBe(1);
    expect(app.value("id:field")).toBe("typed");
    await app.press("id:close-tab");
    await app.waitFor(`text:made 1 gone 0 top 120 closed ${index + 1}`);
  }
});

test("a panel opened on the side the moved one left does not touch the moved one", async () => {
  const app = await start();
  await app.press("id:move-left");
  await app.waitFor("id:panel-left >> id:pane");
  await app.press("id:move-bottom");
  await app.waitFor("id:panel-bottom >> id:pane");
  await app.press("id:show-git");
  await app.waitFor("id:panel-left >> id:git");
  expect(app.value("id:field")).toBe("typed");
  expect(app.texts()).toContain("made 1 gone 0 top 120 closed 0");
});

test("a closed panel lets its body go", async () => {
  const app = await start();
  await app.press("id:close");
  await app.waitFor("text:made 1 gone 1 top 120 closed 0");
});
