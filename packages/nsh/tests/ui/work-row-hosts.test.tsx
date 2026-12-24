import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const openRun = `label:${t("sessions.sidebar.run.openOverviewAria", { title: "Build checks" })}`;
const offline = `text:${t("sessions.sidebar.machines.remoteOffline", { machine: "Studio" })}`;

test("a run row opens the run's page, and Escape leaves its name as it was", async () => {
  const app = await open("./work-row-hosts-app.tsx");
  const field = `label:${t("multirun.overview.rename.aria")}`;
  await app.press(openRun);
  await app.waitFor("text:open:build");
  await app.press(`label:${t("sessions.sidebar.work.menu.label", { label: "Build checks" })}`);
  await app.press(field);
  await app.waitFor(field);
  await app.type(field, "Something else");
  await app.keyboard.press("Escape");
  await app.waitFor(field, { state: "gone" });
  expect(app.count("text:Something else")).toBe(0);
});

test("a run in a phone's list opens the run's page and closes the list", async () => {
  const app = await open("./work-row-hosts-app.tsx");
  await app.keyboard.press("f8");
  await app.press(openRun);
  await app.waitFor("text:open:build");
  await app.waitFor("text:closed:1");
});

test("a session on another machine reads as offline only until the machine answers", async () => {
  const app = await open("./work-row-hosts-app.tsx");
  await app.waitFor("text:Under its machine");
  expect(app.count(offline)).toBe(2);
  expect(app.count(`label:${t("sessions.sidebar.group.machineNamed", { machine: "Studio" })}`)).toBe(1);
  await app.keyboard.press("f9");
  await app.waitFor("text:Release notes");
  expect(app.count(offline)).toBe(0);
});
