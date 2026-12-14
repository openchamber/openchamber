import { expect, open, test } from "nsh/test";

test("queued and live account links reveal the section at the end of the scroll with animation", async () => {
  const app = await open("./useWelcomeAccountLinks.app.tsx");
  expect(app.texts()).toContain("reveals:0");
  await app.press("id:toggle");
  expect(app.texts()).toContain("reveals:1");
  expect(app.texts()).toContain("last:end:nearest:true");
  await app.press("id:link");
  expect(app.texts()).toContain("reveals:2");
  await app.press("id:detach");
  await app.press("id:link");
  expect(app.texts()).toContain("reveals:2");
});

test("disabling or unmounting the welcome screen releases its account link listener", async () => {
  const app = await open("./useWelcomeAccountLinks.app.tsx");
  await app.press("id:toggle");
  expect(app.texts()).toContain("reveals:1");
  await app.press("id:toggle");
  await app.press("id:link");
  expect(app.texts()).toContain("reveals:1");
  await app.press("id:toggle");
  expect(app.texts()).toContain("reveals:2");
  await app.press("id:unmount");
  await app.press("id:link");
  expect(app.texts()).toContain("reveals:2");
});
