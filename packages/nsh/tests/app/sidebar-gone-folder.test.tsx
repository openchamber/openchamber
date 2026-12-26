import { expect, open, test, type App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const goneChat = `label:${t("sessions.folderGone.mark")}`;
const archivedCaption = `text:${t("mobile.sessions.search.section.archived")}`;
const goneOnMachine = `label:${t("sessions.folderGone.markOnMachine", { machine: "Build server" })}`;
const goneProject = `label:${t("sessions.sidebar.project.folderMissing")}`;

const marksRowOf = (app: App, mark: string, title: string) => {
  const icon = app.layout(mark);
  const text = app.layout(`text:${title}`);
  if (!icon || !text) throw new Error(`${mark} or ${title} is not on the screen`);
  return Math.abs(icon.y + icon.height / 2 - text.y - text.height / 2) < 6;
};

test("a chat whose folder was deleted stays in its project with the mark; one from outside every project leaves the list", async () => {
  const app = await open("./sidebar-gone-folder-app.tsx", { width: 320, height: 760, platform: "macos" });
  await app.waitFor("text:Chat of a removed part");
  await app.waitFor("text:Chat of a lost project");
  expect(app.count(goneChat)).toBe(0);
  await app.press("id:remove");
  await app.waitUntil(() => app.count(goneChat) === 3);
  expect(app.count("text:Chat of a removed part")).toBe(1);
  expect(app.count("text:Chat of a lost project")).toBe(1);
  expect(app.count("text:Chat from elsewhere")).toBe(0);
});

test("only the project whose folder is missing carries the project mark", async () => {
  const app = await open("./sidebar-gone-folder-app.tsx", { width: 320, height: 760, platform: "macos" });
  await app.waitFor(goneProject);
  expect(app.count(goneProject)).toBe(1);
  expect(marksRowOf(app, goneProject, "Lost project")).toBe(true);
});

test("the phone's list marks a chat whose folder was deleted", async () => {
  const app = await open("./sidebar-gone-folder-app.tsx", { width: 390, height: 860, platform: "ios" });
  await app.press("id:remove");
  await app.press(`label:${t("mobile.sessions.openSheetAria")}`);
  await app.waitFor("text:Chat of a removed part");
  await app.waitUntil(() => app.count(goneChat) === 3);
  expect(app.count("text:Chat with a folder")).toBe(1);
});

test("a chat of another machine stays in that machine's project with a mark that names the machine", async () => {
  const app = await open("./sidebar-gone-folder-app.tsx", { width: 320, height: 760, platform: "macos" });
  await app.waitFor("text:Chat on the server");
  expect(app.count(goneOnMachine)).toBe(0);
  await app.press("id:remove");
  await app.waitFor(goneOnMachine);
  expect(marksRowOf(app, goneOnMachine, "Chat on the server")).toBe(true);
});

const searchOnPhone = async (text: string) => {
  const app = await open("./sidebar-gone-folder-app.tsx", { width: 390, height: 860, platform: "ios" });
  await app.press("id:remove");
  await app.press(`label:${t("mobile.sessions.openSheetAria")}`);
  await app.waitFor("text:Plain removed chat");
  await app.type("id:ms-sessions-search-input", text);
  await app.waitUntil(() => !app.shows("text:Chat with a folder"));
  return app;
};

test("the search files a chat from outside every project under Archived, but not a plain chat whose folder was deleted", async () => {
  const outside = await searchOnPhone("elsewhere");
  await outside.waitFor("text:Chat from elsewhere");
  expect(outside.shows(archivedCaption)).toBe(true);
  const plain = await searchOnPhone("Plain");
  expect(plain.shows("text:Plain removed chat")).toBe(true);
  expect(plain.shows(archivedCaption)).toBe(false);
});
