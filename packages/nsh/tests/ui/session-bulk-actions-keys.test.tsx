import { expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

test("the delete shortcut archives the selection and leaves a focused text field alone", async () => {
  const app = await openUnit("session-bulk-actions");
  expect(app.count("id:bulk-real")).toBe(0);
  await app.press("id:bulk-active");
  expect(app.count("id:bulk-real")).toBe(1);
  await app.keyboard.press("mod+shift+backspace");
  expect(probeCount(app, "archive:active-1")).toBe(1);
  await app.type("id:bulk-field", "still editing");
  await app.keyboard.press("mod+shift+backspace");
  expect(probeCount(app, "archive:active-1")).toBe(1);
});

test("archive and restore follow the session lifecycle and their targets", async () => {
  const app = await openUnit("session-bulk-actions");
  await app.press("id:bulk-stale");
  expect(app.count("id:bulk-real-archive")).toBe(1);
  expect(app.count("id:bulk-real-restore")).toBe(0);
  await app.press("id:bulk-real-archive");
  expect(probeCount(app, "archive:stale-1")).toBe(1);
  expect(probeCount(app, "restore:stale-1")).toBe(0);
  await app.press("id:bulk-archived");
  expect(app.count("id:bulk-real-restore")).toBe(1);
  await app.press("id:bulk-real-restore");
  expect(probeCount(app, "restore:archived-1,archived-child")).toBe(1);
});
