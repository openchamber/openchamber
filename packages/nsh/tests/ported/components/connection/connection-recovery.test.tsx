import { expect, open, test } from "nsh/test";

test("shared runtime writes reach native readers, and reset clears both flags", async () => {
  const app = await open("./connection-recovery-app.tsx");
  expect(app.texts()).toContain("Reached: false");
  expect(app.texts()).toContain("Unavailable: false");
  await app.press("id:reach");
  expect(app.texts()).toContain("Reached: true");
  expect(app.texts()).toContain("Unavailable: false");
  await app.press("id:offline");
  expect(app.texts()).toContain("Unavailable: true");
  await app.press("id:reset");
  expect(app.texts()).toContain("Reached: false");
  expect(app.texts()).toContain("Unavailable: false");
});

test("an old notice host cannot unregister its replacement", async () => {
  const app = await open("./connection-recovery-app.tsx");
  await app.press("id:offline");
  await app.press("id:register-first");
  expect(app.shows("id:first >> text:Reconnect to chat")).toBe(true);
  await app.press("id:register-second");
  await app.press("id:release-first");
  expect(app.shows("id:first >> text:Reconnect to chat")).toBe(false);
  expect(app.shows("id:second >> text:Reconnect to chat")).toBe(true);
  await app.press("id:register-second-again");
  await app.press("id:release-second");
  expect(app.texts()).toContain("Has host: true");
  expect(app.shows("id:second >> text:Reconnect to chat")).toBe(true);
});

test("releasing the current host hides the notice without changing connection state", async () => {
  const app = await open("./connection-recovery-app.tsx");
  await app.press("id:offline");
  await app.press("id:register-second");
  await app.press("id:release-second");
  expect(app.texts()).toContain("Has host: false");
  expect(app.texts()).toContain("Unavailable: true");
  expect(app.shows("id:second >> text:Reconnect to chat")).toBe(false);
});
