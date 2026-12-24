import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import { z } from "zod";

import { PULL_READS } from "./branch-pull-keys";

const readsSchema = z.object({ logs: z.number(), applied: z.number() });
const reads = (app: App) => readsSchema.parse(JSON.parse(app.storage()[PULL_READS] ?? "{}"));

const openTab = (params: Record<string, string> = {}) =>
  open("./branch-pull-app.tsx", { platform: "macos", width: 900, height: 900, host: { params } });

test("the branch's change request is shown, and a new status keeps a reply being written", async () => {
  const app = await openTab();
  await app.waitFor("text:Align the header");
  await app.waitFor("id:branch-pull-reply-editor");
  expect(app.layout("id:branch-pull-reply-editor")?.height ?? 0).toBeGreaterThan(40);
  await app.type("id:branch-pull-reply-editor", "Half a reply");
  await app.host.send("rename-pull", null);
  await app.waitFor("text:Align the header again");
  expect(app.shows("text:Half a reply")).toBe(true);
});

const rename = async (app: App) => {
  await app.host.send("rename-pull", null);
  await app.waitFor("text:Align the header again");
  await app.waitUntil(() => reads(app).applied === 1);
};

test("a folded comment thread opens by a click and stays open when the page reads the change request again", async () => {
  const app = await openTab({ threads: "1" });
  await app.waitFor("text:Open remark");
  expect(app.shows("text:Folded remark")).toBe(false);
  await app.press("role:button[Resolved]");
  await app.waitFor("text:Folded remark");
  await rename(app);
  expect(app.shows("text:Folded remark")).toBe(true);
  await app.press("role:button[Collapse]");
  await app.waitUntil(() => !app.shows("text:Folded remark"));
});

test("a reply being written in a comment thread keeps its text and the keyboard when the page reads the change request again", async () => {
  const app = await openTab({ threads: "1" });
  await app.waitFor("text:Open remark");
  await app.press("role:button[Reply]");
  await app.waitFor("role:button[Cancel]");
  for (const key of "half") await app.keyboard.press(key);
  await rename(app);
  for (const key of "way") await app.keyboard.press(key);
  expect(app.shows("text:halfway")).toBe(true);
});

test("the activity filter's menu stays open and its choice stays when the page reads the change request again", async () => {
  const app = await openTab({ threads: "1" });
  await app.waitFor("text:Open remark");
  await app.press("role:button[Filter activity: All activity]");
  await app.waitFor("role:menuitemradio[Unresolved 1]");
  await rename(app);
  await app.press("role:menuitemradio[Unresolved 1]");
  await app.waitUntil(() => app.count("role:button[Filter activity: Unresolved · 1]") === 1);
});

test("a branch without a change request offers the form once and keeps what is typed in it", async () => {
  const app = await openTab({ none: "1" });
  await app.waitFor("id:pull-section-title");
  await app.type("id:pull-section-title", " now");
  await app.host.send("rename-pull", null);
  await app.waitUntil(() => reads(app).applied === 1);
  expect(app.shows("text:Feature now")).toBe(true);
  expect(reads(app).logs).toBeLessThan(4);
});
