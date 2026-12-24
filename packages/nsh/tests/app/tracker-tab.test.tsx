import { expect, open, test } from "nsh/test";

import { TRACKER_TAB_READS } from "./tracker-tab-keys";

const openTab = (params: Record<string, string> = {}) =>
  open("./tracker-tab-app.tsx", { platform: "macos", width: 900, height: 700, host: { params } });

test("a tracker link opened as a tab shows its item, and Refresh reads it again", async () => {
  const app = await openTab();
  await app.waitFor("text:Align the header, read 1");
  expect(app.texts()).not.toContain("Loading...");
  await app.press("id:tab-preview-refresh");
  await app.waitFor("text:Align the header, read 2");
});

test("a failed read says why, and Retry reads the item", async () => {
  const app = await openTab({ fails: "1" });
  await app.waitFor("text:Linear is down");
  expect(app.storage()[TRACKER_TAB_READS]).toBe("1");
  await app.press("id:tab-action");
  await app.waitFor("text:Align the header, read 2");
});

test("without a signed-in provider it offers the browser instead of loading forever", async () => {
  const app = await openTab({ signedOut: "1" });
  await app.waitFor("id:tab-action");
  expect(app.accessibility("id:tab-action")).toMatchObject({ role: "button", name: "Open in browser" });
});
