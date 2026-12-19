import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const menus = [
  { name: "identity", trigger: "id:header-identity", open: "first@example.com", late: "Late identity" },
  { name: "repository views", trigger: "id:header-repository-views", open: t("gitView.stashes.title"), late: t("gitView.header.updateBranch") },
  { name: "sync", trigger: "id:header-sync-more", open: t("gitView.sync.fetchFromRemote", { name: "origin" }), late: t("gitView.sync.fetchFromRemote", { name: "late-remote" }) },
  { name: "branch", trigger: "label:main", open: t("gitView.branch.create"), late: "late-branch" },
];

for (const menu of menus) {
  test(`the ${menu.name} menu stays open and shows the data that arrives meanwhile`, async () => {
    const app = await open("./git-header-menus-app.tsx", { platform: "macos", width: 800, height: 700 });
    await app.waitFor(menu.trigger);
    await app.press(menu.trigger);
    await app.waitFor(`text:${menu.open}`);
    expect(app.shows(`text:${menu.late}`)).toBe(false);
    await app.host.send("arrive", null);
    await app.waitFor(`text:${menu.late}`);
    expect(app.shows(`text:${menu.open}`)).toBe(true);
  });
}
