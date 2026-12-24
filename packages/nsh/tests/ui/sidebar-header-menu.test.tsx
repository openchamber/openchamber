import { expect, open, test } from "nsh/test";

test("an open display menu stays, and its items follow, when the sidebar's data arrives", async () => {
  const app = await open("./sidebar-header-menu-app.tsx", { platform: "macos", width: 800, height: 700 });
  await app.waitFor("id:header-display");
  await app.press("id:header-display");
  await app.waitFor("id:header-mark-all-read");
  expect(app.enabled("id:header-mark-all-read")).toBe(false);
  await app.press("id:header-grouping");
  await app.waitFor("id:header-grouping-time");
  await app.host.send("arrive", null);
  await app.waitUntil(() => app.accessibility("id:header-customize")?.expanded === true);
  expect(app.count("id:header-mark-all-read")).toBe(1);
  expect(app.count("id:header-grouping-time")).toBe(1);
  expect(app.enabled("id:header-mark-all-read")).toBe(true);
});

test("the open sections manager is not built again when the sidebar's data arrives", async () => {
  const app = await open("./sidebar-header-menu-app.tsx", { platform: "macos", width: 800, height: 700 });
  await app.waitFor("id:header-display");
  await app.host.send("arrive", null);
  await app.waitFor("id:manager");
  await app.host.send("arrive", null);
  await app.press("id:header-display");
  await app.waitFor("id:header-mark-all-read");
  expect(app.texts()).toContain("manager 1");
});

test("the Search in menu leaves with its closing motion after a scope is picked", async () => {
  const app = await open("./sidebar-header-menu-app.tsx", { platform: "macos", width: 800, height: 700 });
  await app.host.send("search", null);
  await app.press("label:Search in: Titles and messages");
  await app.waitFor("text:Titles only");
  await app.press("text:Titles only");
  await app.waitFor("label:Search in: Titles only");
  expect(app.count("text:Titles only")).toBe(1);
  await app.waitFor("text:Titles only", { state: "gone" });
});
