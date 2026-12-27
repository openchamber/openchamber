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

for (const [kind, key] of [["run", "f2"], ["session", "f3"], ["worktree", "f4"]] as const) {
  test(`a half-typed name of a ${kind} on a phone survives a change of the list`, async () => {
    const app = await open("./work-row-hosts-app.tsx");
    const field = `label:${t("sessions.sidebar.session.rename.save")}`;
    await app.keyboard.press("f8");
    await app.waitFor(openRun);
    await app.keyboard.press(key);
    await app.waitFor(field);
    await app.type(field, "Checks again");
    await app.keyboard.press("f7");
    await app.waitFor("text:change:2");
    await app.keyboard.press("x");
    expect(app.value(field)).toBe("Checks againx");
  });
}

test("a folder in a phone's list closes and opens again", async () => {
  const app = await open("./work-row-hosts-app.tsx");
  const close = `label:${t("sessions.sidebar.folderItem.collapseAria", { folderName: "Ideas" })}`;
  const reopen = `label:${t("sessions.sidebar.folderItem.expandAria", { folderName: "Ideas" })}`;
  await app.keyboard.press("f8");
  await app.press(close);
  await app.waitFor(reopen);
  await app.press(reopen);
  await app.waitFor(close);
});

for (const [mark, label] of [["pin", t("sessions.sidebar.session.status.pinned")], ["goal", t("chat.goal.mark.active")]] as const) {
  test(`the hint of a row's ${mark} stays open while the list updates`, async () => {
    const app = await open("./work-row-hosts-app.tsx", { platform: "web" });
    await app.hover(`label:${label}`);
    await app.waitFor(`text:${label}`);
    await app.keyboard.press("f7");
    await app.waitFor("text:change:2");
    expect(app.shows(`text:${label}`)).toBe(true);
  });
}

for (const key of ["enter", "escape"]) {
  test(`a letter typed after a worktree's rename ends with ${key} goes to the message field`, async () => {
    const app = await open("./work-row-hosts-app.tsx", { platform: "macos", width: 390, height: 900 });
    const field = `label:${t("sessions.sidebar.work.rename.aria")}`;
    await app.press(`label:${t("sessions.sidebar.work.menu.label", { label: "feature" })}`);
    await app.press(`text:${t("sessions.sidebar.work.menu.rename")}`);
    await app.waitFor(field);
    await app.type(field, "New name");
    await app.host.send("letter");
    expect(app.count("text:message:")).toBe(1);
    await app.keyboard.press(key);
    await app.waitFor(field, { state: "gone" });
    await app.host.send("letter");
    await app.waitFor("text:message:s");
  });
}

for (const place of ["desktop", "phone"] as const) {
  const one = `text:${t("sessions.sidebar.work.menu.takeOverOne")}`;
  const two = `text:${t("sessions.sidebar.work.menu.takeOverMany", { count: 2 })}`;
  const rename = `text:${t("sessions.sidebar.work.menu.rename")}`;
  const failure = `text:${t("sessions.sidebar.session.takeOver.failed")}`;
  const openMenu = async () => {
    const app = await open("./work-row-hosts-app.tsx", { width: 390, height: 900 });
    if (place === "phone") await app.keyboard.press("f8");
    return { app, show: () => place === "phone" ? app.longPress("text:feature") : app.press(`label:${t("sessions.sidebar.work.menu.label", { label: "feature" })}`) };
  };

  test(`a worktree's ${place} menu offers to take over only the agents' chats inside it, and follows them while open`, async () => {
    const { app, show } = await openMenu();
    await show();
    await app.waitFor(rename);
    expect(app.count(one)).toBe(0);
    await app.keyboard.press("f5");
    await app.waitFor(one);
    await app.keyboard.press("f6");
    await app.waitFor(two);
    expect(app.count(one)).toBe(0);
    await app.keyboard.press("f7");
    await app.waitFor("text:change:2");
    expect(app.count(two)).toBe(1);
  });

  test(`taking over one chat from a worktree's ${place} menu closes the menu and reports no failure`, async () => {
    const { app, show } = await openMenu();
    await app.keyboard.press("f5");
    await show();
    await app.waitFor(one);
    await app.press(one);
    await app.waitFor("text:taken:ses_agent@/work/feature");
    await app.waitFor(rename, { state: "gone" });
    expect(app.count(failure)).toBe(0);
  });

  test(`taking over from a worktree's ${place} menu takes each agent's chat in its own folder and says when one fails`, async () => {
    const { app, show } = await openMenu();
    await app.keyboard.press("f6");
    await show();
    await app.waitFor(two);
    await app.press(two);
    await app.waitFor("text:taken:ses_agent@/work/feature,ses_nested@/work/feature/packages/web");
    await app.waitFor(failure);
  });
}
