import { open, test } from "nsh/test";
import type { App } from "nsh/test";

const openApp = (externalMemory = false) =>
  open("./list-scroll-memory-app.tsx", { host: { params: { externalMemory: String(externalMemory) } } });
const expectOffset = (app: App, offset: number) => app.waitUntil(() => app.texts().includes(`offset:${offset}`));
const scroll = async (app: App, delta: number, result: number) => {
  await app.scroll("id:list", delta);
  await expectOffset(app, result);
};

test("the list restores its saved position when the preview is replaced", async () => {
  const app = await openApp();
  await scroll(app, 900, 900);
  await app.press("id:toggle-preview");
  await app.waitFor("id:preview");
  await expectOffset(app, 0);
  await app.press("id:toggle-preview");
  await expectOffset(app, 900);
});

test("separate lists remember separate positions and a preview records neither", async () => {
  const app = await openApp(true);
  await scroll(app, 900, 900);
  await app.press("id:b");
  await expectOffset(app, 0);
  await scroll(app, 300, 300);
  await app.press("id:a");
  await expectOffset(app, 900);
  await app.press("id:b");
  await expectOffset(app, 300);
  await app.press("id:same-scroller-preview");
  await expectOffset(app, 0);
  await scroll(app, 120, 120);
  await app.press("id:b");
  await expectOffset(app, 300);
});

test("the previous list's placeholder does not restore or overwrite memory for a new key", async () => {
  const app = await openApp(true);
  await scroll(app, 700, 700);
  await app.press("id:pending-b");
  await expectOffset(app, 700);
  await scroll(app, -600, 100);
  await app.press("id:readiness");
  await expectOffset(app, 0);
  await app.press("id:a");
  await expectOffset(app, 700);
});

test("caller-owned memory survives the hook owner unmounting", async () => {
  const app = await openApp(true);
  await scroll(app, 640, 640);
  await app.press("id:toggle-preview");
  await app.waitFor("id:preview");
  await app.press("id:toggle-preview");
  await expectOffset(app, 640);
});

test("rereading the same key does not reposition an already-mounted list or persist the placeholder offset", async () => {
  const app = await openApp(true);
  await scroll(app, 800, 800);
  await app.press("id:readiness");
  await scroll(app, -600, 200);
  await app.press("id:readiness");
  await expectOffset(app, 200);
  await app.press("id:toggle-preview");
  await app.waitFor("id:preview");
  await app.press("id:toggle-preview");
  await expectOffset(app, 800);
});
