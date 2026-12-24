import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import { z } from "zod";

import { ACTION_TARGET_LOG } from "./action-target-keys";

const openUnit = (unit: string) => open("./action-target-app.tsx", { platform: "macos", width: 900, height: 800, host: { params: { unit } } });
const entriesSchema = z.array(z.string());
const entries = (app: App) => entriesSchema.parse(JSON.parse(app.storage()[ACTION_TARGET_LOG] ?? "[]"));
const logged = async (app: App, ...expected: string[]) => {
  await app.waitUntil(() => entries(app).length >= expected.length);
  expect(entries(app)).toEqual(expected);
};
const switchThenRelease = async (app: App) => {
  await app.host.send("switch", null);
  await app.host.send("release", null);
};

test("a review sent for one change request refreshes that one after another is chosen", async () => {
  const app = await openUnit("reply");
  await app.press("id:unit-approve");
  await logged(app, "review 7");
  await switchThenRelease(app);
  await logged(app, "review 7", "refresh first");
});

test("a cancelled merge refreshes the change request it was cancelled on", async () => {
  const app = await openUnit("merge");
  await app.press("id:unit-cancel-merge");
  await logged(app, "cancel");
  await switchThenRelease(app);
  await logged(app, "cancel", "refresh first");
});

test("written labels land on the item they were chosen for", async () => {
  const app = await openUnit("labels");
  await app.press("id:unit-picker");
  await app.waitFor("text:bug");
  await app.press("text:bug");
  await app.press("id:unit-picker");
  await logged(app, "labels bug");
  await switchThenRelease(app);
  await logged(app, "labels bug", "written first", "refresh first");
});

test("a confirmed discard removes the drafts it was asked about, never those of the review chosen meanwhile", async () => {
  const app = await openUnit("discard");
  await app.press("id:unit-discard");
  await app.waitFor("id:unit-confirm-action");
  await app.host.send("switch", null);
  await app.press("id:unit-confirm-action");
  await logged(app, "discard first", "done first");
});

test("a thread read again while it is being resolved can be pressed once more", async () => {
  const app = await openUnit("threads");
  await app.press("id:unit-t1-thread-resolve");
  await logged(app, "resolve T1");
  await switchThenRelease(app);
  await app.waitUntil(() => app.accessibility("id:unit-t1-thread-resolve")?.disabled === false);
  await app.press("id:unit-t1-thread-resolve");
  await logged(app, "resolve T1", "resolve T1");
});

test("a saved project mapping reports to its own tracker and does not fill another one", async () => {
  const app = await openUnit("mapping");
  await app.waitFor("id:unit-container-c1");
  await app.press("id:unit-default");
  await app.press("text:Marketing site redesign with the new pricing pages");
  await logged(app, "saving first", "save first");
  await app.host.send("switch", null);
  await app.waitUntil(() => app.count("id:unit-container-c1") === 0);
  await app.host.send("release", null);
  await logged(app, "saving first", "save first", "saved first");
  expect(app.count("id:unit-container-c1")).toBe(0);
});

test("a refresh from the host reads back the change request it started on", async () => {
  const app = await openUnit("preview");
  await app.press("id:unit-preview-refresh");
  await logged(app, "provider");
  await switchThenRelease(app);
  await logged(app, "provider", "refresh first");
});
