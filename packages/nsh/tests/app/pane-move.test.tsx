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

test("a panel behind another one keeps its text and scroll position, reads nothing and gives its header away", async () => {
  const app = await start();
  await app.press("id:git-right");
  await app.waitFor("id:panel-right >> id:git");
  await app.waitUntil(() => app.count("id:pane") === 0);
  expect(app.count("id:toolbar")).toBe(0);
  expect(app.texts()).toContain("reads 1");
  await app.press("id:show-terminal");
  await app.waitFor("id:panel-right-header >> id:toolbar");
  expect(app.count("id:toolbar")).toBe(1);
  expect(app.value("id:field")).toBe("typed");
  expect(app.texts()).toContain("reads 2");
  expect(app.texts()).toContain("made 1 gone 0 top 120 closed 0");
});

test("a dialog that a panel opens while it is behind another one shows at once", async () => {
  const app = await start();
  await app.press("id:git-right");
  await app.waitUntil(() => app.count("id:pane") === 0);
  await app.press("id:ask");
  await app.waitFor("id:question");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("id:question") === 0);
  await app.press("id:show-terminal");
  await app.waitFor("id:panel-right >> id:pane");
  expect(app.count("id:question")).toBe(0);
});

test("a panel on a closed side keeps its body until its tab is closed", async () => {
  const app = await start();
  await app.press("id:close");
  await app.waitUntil(() => app.count("id:pane") === 0);
  expect(app.texts()).toContain("made 1 gone 0 top 120 closed 0");
  await app.press("id:show-terminal");
  await app.waitFor("id:panel-right >> id:pane");
  expect(app.value("id:field")).toBe("typed");
  await app.press("id:close");
  await app.waitUntil(() => app.count("id:pane") === 0);
  await app.press("id:close-terminal");
  await app.waitFor("text:made 1 gone 1 top 120 closed 0");
});

test("a panel moved to its own window lets the main window's body go", async () => {
  const app = await start();
  await app.press("id:detach");
  await app.waitFor("text:made 1 gone 1 top 120 closed 0");
});

test("a panel behind another one goes when the chat of another directory opens", async () => {
  const app = await start();
  await app.press("id:git-right");
  await app.waitFor("id:panel-right >> id:git");
  expect(app.texts()).toContain("made 1 gone 0 top 120 closed 0");
  await app.press("id:other-directory");
  await app.waitFor("text:made 1 gone 1 top 120 closed 0");
});
