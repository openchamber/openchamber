import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const project = `label:${t("sourceBoard.project.label")}`;
const repository = `label:${t("sourceBoard.repository.label")}`;

const openBoard = async (app: Awaited<ReturnType<typeof open>>) => {
  await app.press("id:ms-header-sessions");
  await app.press("id:ms-sessions-more");
  await app.press(`text:${t("sourceBoard.title")}`);
  await app.waitFor(project);
};

const shows = (app: Awaited<ReturnType<typeof open>>, name: string) => app.count(`${project} >> text:${name}`) > 0;

test("the phone board starts from the active project, not from the open chat's folder", async () => {
  const app = await open("./mobile-board-app.tsx");
  await openBoard(app);
  expect(shows(app, "Alpha")).toBe(true);
  expect(shows(app, "Beta")).toBe(false);
  expect(app.count(repository)).toBe(0);
});

test("the phone board offers every repository of the project when the chat is in one of them", async () => {
  const app = await open("./mobile-board-app.tsx");
  await app.press("id:activate-beta");
  await openBoard(app);
  expect(shows(app, "Beta")).toBe(true);
  expect(shows(app, "Alpha")).toBe(false);
  expect(app.count(repository)).toBe(1);
  expect(app.texts()).toContain(t("sourceBoard.repository.all"));
});
