import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const fixture = () => open("./use-scroll-to-section-app.tsx", { clock: {} });
const at = (app: App, offset: number) => app.waitUntil(() => app.texts().includes(`Offset: ${offset}`));

test("a pending request reveals its section when the native row registers", async () => {
  const app = await fixture();
  await app.press("id:second");
  await at(app, 0);
  await app.press("id:mount");
  await at(app, 800);
});

test("compensates for content growth above the section until the reader scrolls", async () => {
  const app = await fixture();
  await app.press("id:mount");
  await app.press("id:second");
  await at(app, 800);
  await app.press("id:grow");
  await app.clock?.runFor(34);
  await at(app, 900);
  await app.press("id:reader-input");
  await app.press("id:grow");
  await app.clock?.runFor(34);
  expect(app.texts()).toContain("Offset: 900");
});

test("a later request moves the hold to its own section", async () => {
  const app = await fixture();
  await app.press("id:mount");
  await app.press("id:first");
  await at(app, 200);
  await app.press("id:second");
  await at(app, 800);
  await app.press("id:grow");
  await app.clock?.runFor(34);
  await at(app, 900);
});

test("cancelling or unregistering leaves the native offset alone", async () => {
  for (const stop of ["cancel", "remove"]) {
    const app = await fixture();
    await app.press("id:mount");
    await app.press("id:second");
    await at(app, 800);
    await app.press(`id:${stop}`);
    await app.press("id:grow");
    await app.clock?.runFor(34);
    expect(app.texts()).toContain("Offset: 800");
  }
  const app = await fixture();
  await app.press("id:second");
  await app.press("id:cancel");
  await app.press("id:mount");
  expect(app.texts()).toContain("Offset: 0");
});

test("the quiet window releases the section without later realignment", async () => {
  const app = await fixture();
  await app.press("id:mount");
  await app.press("id:second");
  await at(app, 800);
  await app.clock?.runFor(10_100);
  await app.press("id:grow");
  await app.clock?.runFor(34);
  expect(app.texts()).toContain("Offset: 800");
});
