import { expect, open, test, type App } from "nsh/test";

const SEARCH = "id:ms-sessions-search-input";

const openSheet = async (before?: (app: App) => Promise<void>) => {
  const app = await open("./mobile-find-app.tsx", { width: 390, height: 1400 });
  await app.press("id:seed");
  await before?.(app);
  await app.press("id:ms-header-sessions");
  await app.waitFor("text:Chat 01");
  return app;
};
const logged = (app: App) => app.texts().find((text) => text.startsWith("log:")) ?? "";

test("a tapped search result opens its chat and its excerpt shows no match markers", async () => {
  const app = await openSheet();
  await app.type(SEARCH, "needle");
  await app.waitFor("text:Parser notes");
  await app.waitUntil(() => app.texts().some((text) => text.includes("needle")));
  expect(app.texts().some((text) => /[\uE000-\uF8FF\u0000-\u0008]/.test(text))).toBe(false);
  await app.press("text:Parser notes");
  await app.waitUntil(() => logged(app).includes("select:m1"));
});

test("the scope menu limits the search to titles", async () => {
  const app = await openSheet();
  await app.type(SEARCH, "needle");
  await app.waitFor("text:Parser notes");
  await app.press("label:Search in: Titles and messages");
  await app.press("text:Titles only");
  await app.waitUntil(() => !app.shows("text:Parser notes"));
});

test("a failed message search says so under the field", async () => {
  const app = await openSheet((before) => before.press("id:fail"));
  await app.type(SEARCH, "Chat");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("Couldn't search messages")));
  expect(app.shows("text:Chat 01")).toBe(true);
});

test("Show more and Show less change how many chats a project lists", async () => {
  const app = await openSheet();
  expect(app.shows("text:Chat 12")).toBe(false);
  await app.press("text:Show more");
  await app.waitFor("text:Chat 12");
  await app.press("text:Show less");
  await app.waitUntil(() => !app.shows("text:Chat 12"));
});

test("tapping a folder closes and opens it", async () => {
  const app = await openSheet();
  await app.waitFor("text:Filed chat");
  await app.press("text:Later");
  await app.waitUntil(() => !app.shows("text:Filed chat"));
  await app.press("text:Later");
  await app.waitFor("text:Filed chat");
});

test("the Waiting chip shows while the list is narrowed and its press shows every chat again", async () => {
  const app = await open("./mobile-find-app.tsx", { width: 390, height: 1400 });
  await app.press("id:seed");
  await app.press("id:focus");
  await app.press("id:ms-header-sessions");
  await app.waitFor("label:Show all sessions");
  expect(app.shows("text:Chat 01")).toBe(false);
  await app.press("label:Show all sessions");
  await app.waitFor("text:Chat 01");
  expect(app.shows("label:Show all sessions")).toBe(false);
});

test("closing the sheet puts away a row that waits for a second tap", async () => {
  const app = await openSheet((before) => before.press("id:arm-on-open"));
  await app.waitFor("text:armed:row");
  await app.press("label:Close");
  await app.waitFor("text:armed:none");
});

test("a connection that returns refreshes the list only while the sheet is open", async () => {
  const refreshes = (app: App) => logged(app).split("refresh").length - 1;
  const app = await openSheet((before) => before.press("id:reconnect-on-open"));
  await app.waitUntil(() => refreshes(app) === 2);
  await app.press("label:Close");
  await app.waitUntil(() => !app.shows("text:Chat 01"));
  await app.press("id:reconnect");
  await app.wait(200);
  expect(refreshes(app)).toBe(2);
});

test("a chat in a new worktree belongs to the project the worktree was made for", async () => {
  const app = await open("./mobile-sheet-worktree-app.tsx", { width: 390, height: 1000 });
  await app.press("id:new-worktree");
  await app.press("id:create");
  await app.waitFor("text:draft:p1:/work/alpha-new");
});
