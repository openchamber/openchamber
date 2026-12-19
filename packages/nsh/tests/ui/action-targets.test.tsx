import { expect, open, test } from "nsh/test";

const start = (scene: string) => open("./action-targets-app.tsx", { platform: "macos", width: 900, height: 800, host: { params: { scene } } });
const select = async (app: Awaited<ReturnType<typeof start>>) => {
  await app.host.send("select", null);
  await app.waitFor("text:held second");
};

test("commit and switch commits where it was pressed, though another branch was picked while its message was written", async () => {
  const app = await start("switch");
  await app.press("label:Commit and switch");
  await select(app);
  await app.host.send("settle", null);
  await app.waitFor("text:log commit first");
});

test("discarding a review discards the one the question was about", async () => {
  const app = await start("review");
  await app.press("id:form-discard");
  await app.waitFor("id:form-confirm-action");
  await select(app);
  await app.press("id:form-confirm-action");
  await app.waitFor("text:log discard first");
});

test("a cherry-pick works on and refreshes the repository it started in", async () => {
  const app = await start("commits");
  await app.rightClick("text:Add a thing");
  await app.press("label:Cherry-pick");
  await app.waitFor("text:Confirm");
  await app.press("text:Confirm");
  await app.waitFor("text:log pick /work/first");
  await select(app);
  await app.host.send("settle", null);
  await app.waitFor("text:log pick /work/first, history first, refresh first");
});

test("a file comment added to a review leaves the editor of the file selected meanwhile open", async () => {
  const app = await start("comment");
  await app.press("id:comment");
  await app.type("id:file-input-text-field", "Please check");
  await app.press("id:file-input-add-to-review");
  await app.waitFor("text:log comment first.ts");
  await select(app);
  await app.press("id:comment");
  await app.waitFor("id:file-input-text-field");
  await app.host.send("settle", null);
  await app.waitFor("text:log comment first.ts, added");
  expect(app.count("id:file-input-text-field")).toBe(1);
});

test("a finished folder revert leaves the question about another folder open", async () => {
  const app = await start("changes");
  const ask = async (folder: string) => {
    await app.hover(`text:${folder}`);
    await app.press(`label:Revert changes in ${folder}`);
    await app.waitFor("id:changes-revert-directory-dialog");
  };
  await ask("one");
  await app.press("label:Revert folder");
  await app.waitFor("text:log revert one/a.ts one/b.ts");
  await app.press("label:Cancel");
  await ask("two");
  await app.host.send("settle", null);
  await app.waitFor("text:log revert one/a.ts one/b.ts, reverted");
  expect(app.count("id:changes-revert-directory-dialog")).toBe(1);
});
