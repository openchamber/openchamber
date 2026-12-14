import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const fixture = (params: Record<string, string> = {}) => open("./useDiffViewScrollAlignment-app.tsx", { platform: "macos", host: { params } });
const at = (app: App, offset: number) => app.waitUntil(() => app.texts().includes(`offset:${offset}`));

test("keeps the header aligned after a clamped scroll becomes possible", async () => {
  const app = await fixture({ clamped: "true", pin: "true" });
  await app.waitUntil(() => app.texts().includes("pinned:src/target.ts"));
  expect(app.texts()).toContain("offset:0");
  await app.press("id:allow-scroll");
  await at(app, 400);
});

test("corrects programmatic changes made during the hold", async () => {
  const app = await fixture();
  await at(app, 400);
  await app.press("id:other-writer");
  await at(app, 400);
});

for (const event of ["wheel", "focus"]) {
  test(`reader ${event} releases the hold before the next layout`, async () => {
    const app = await fixture({ pin: "true" });
    await at(app, 400);
    await app.press(`id:reader-${event}`);
    await app.press("id:grow");
    expect(app.texts()).toContain("offset:120");
    expect(app.texts()).toContain("pinned:");
  });
}

test("a changed scope stops aligning the previous target", async () => {
  const app = await fixture();
  await at(app, 400);
  await app.press("id:change-scope");
  await app.press("id:grow");
  expect(app.texts()).toContain("offset:400");
});

test("keeps the first resolved comparison through a reload and stops on the next one", async () => {
  const app = await fixture();
  await at(app, 400);
  await app.press("id:first-comparison");
  await app.press("id:grow");
  await at(app, 600);
  await app.press("id:pending-comparison");
  await app.press("id:first-comparison");
  await app.press("id:grow");
  await at(app, 800);
  await app.press("id:second-comparison");
  await app.press("id:grow");
  expect(app.texts()).toContain("offset:800");
});

test("waits for the section to mount before trying its coordinate", async () => {
  const app = await fixture({ section: "late" });
  expect(app.texts()).toContain("offset:0");
  await app.press("id:reveal-section");
  await at(app, 400);
});

test("attaches to a late scroller and keeps its target until reader input", async () => {
  const app = await fixture({ scroller: "late" });
  expect(app.texts()).toContain("offset:0");
  await app.press("id:mount-scroller");
  await at(app, 400);
  await app.press("id:grow");
  await at(app, 600);
  await app.press("id:reader-wheel");
  await app.press("id:grow");
  expect(app.texts()).toContain("offset:120");
});

test("pins the requested file during alignment", async () => {
  const app = await fixture({ pin: "true" });
  await app.waitUntil(() => app.texts().includes("pinned:src/target.ts"));
  expect(app.texts()).toContain("offset:400");
});
