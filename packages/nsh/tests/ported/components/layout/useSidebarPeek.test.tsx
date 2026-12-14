import { expect, open, test } from "nsh/test";

const fixture = (enabled: boolean) => open("./useSidebarPeek-app.tsx", { clock: {}, host: { params: { enabled: String(enabled) } } });

test("a resting mouse reveals the collapsed sidebar, and disabling closes it", async () => {
  const app = await fixture(true);
  await app.press("id:edge");
  expect(app.texts()).toContain("Closed");
  await app.clock?.runFor(50);
  await app.waitFor("text:in");
  await app.press("id:disable");
  await app.waitFor("text:Closed");
});

test("disabling during dwell cancels it, including after reenabling", async () => {
  const app = await fixture(true);
  await app.press("id:edge");
  await app.press("id:disable");
  await app.clock?.runFor(50);
  expect(app.texts()).toContain("Closed");
  await app.press("id:enable");
  await app.clock?.runFor(50);
  expect(app.texts()).toContain("Closed");
});

test("the edge cannot reveal a disabled sidebar", async () => {
  const app = await fixture(false);
  await app.press("id:edge");
  await app.clock?.runFor(50);
  expect(app.texts()).toContain("Closed");
});
