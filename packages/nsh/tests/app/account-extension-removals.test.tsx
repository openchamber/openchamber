import { expect, open, test } from "nsh/test";

test("Account lists extensions removed on another machine, follows a sync, and keeps or removes each one", async () => {
  const app = await open("./account-extension-removals-app.tsx", { platform: "linux", width: 1000, height: 1200 });
  await app.waitFor("text:Team calendar");
  await app.waitFor("text:gone");
  await app.press("id:remove-elsewhere");
  await app.waitFor("text:Shared notes");
  await app.press("id:extension-removals-calendar-keep");
  await app.waitFor("id:extension-removals-calendar", { state: "gone" });
  await app.press("id:extension-removals-gone-remove");
  await app.waitFor("id:extension-removals-gone", { state: "gone" });
  await app.press("id:extension-removals-notes-remove");
  await app.waitFor("id:extension-removals", { state: "gone" });
  expect(app.texts()).toContain("POST /api/guests/calendar/sync-removal/keep, DELETE /api/guests/gone, DELETE /api/guests/notes");
});
