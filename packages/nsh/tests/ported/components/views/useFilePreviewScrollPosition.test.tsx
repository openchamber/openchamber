import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const openPreview = () => open("./file-preview-scroll-position-app.tsx", { width: 360, height: 640, clock: {} });
const press = (app: App, id: string) => app.press(`id:${id}`);
const expectPosition = async (app: App, top: number, left = 0) => {
  await app.waitFor(`text:${top}:${left}`);
};

describe("file preview scroll positions", () => {
  test("stores independent offsets for files, runtimes, modes and surfaces", async () => {
    const app = await openPreview();
    for (let index = 0; index < 5; index += 1) {
      await press(app, `position-${index}`);
      await expectPosition(app, 0);
      await press(app, `save-${index}`);
    }
    for (let index = 0; index < 5; index += 1) {
      await press(app, `position-${index}`);
      await expectPosition(app, (index + 1) * 150, (index + 1) * 20);
    }
  });

  for (const [name, file] of [["code", 0], ["markdown", 3]] as const) {
    test(`restores ${name} after loading without saving the clamped offset`, async () => {
      const app = await openPreview();
      await press(app, `position-${file}`);
      await press(app, `save-${file}`);
      await press(app, "leave");
      await press(app, "clamp");
      await press(app, `position-${file}`);
      await expectPosition(app, 100, (file + 1) * 20);
      await press(app, "grow");
      await expectPosition(app, (file + 1) * 150, (file + 1) * 20);
    });
  }

  test("user scroll cancels restoration and is remembered on reopening", async () => {
    const app = await openPreview();
    await press(app, "save-0");
    await press(app, "leave");
    await press(app, "clamp");
    await press(app, "position-0");
    await press(app, "user");
    await press(app, "grow");
    await expectPosition(app, 80);
    await press(app, "leave");
    await press(app, "position-0");
    await expectPosition(app, 80);
  });

  test("late layout from a preceding preview does not scroll the next file", async () => {
    const app = await openPreview();
    await press(app, "save-0");
    await press(app, "leave");
    await press(app, "clamp");
    await press(app, "position-0");
    await press(app, "late");
    await press(app, "save-1");
    await press(app, "grow");
    await expectPosition(app, 100, 40);
  });

  for (const [anchor, top] of [["line", 1500], ["block", 370]] as const) {
    test(`restores the reported ${anchor} at its saved viewport offset after remeasurement`, async () => {
      const app = await openPreview();
      await press(app, anchor);
      await press(app, "leave");
      await press(app, "hide-anchor");
      await press(app, "position-0");
      await press(app, `move-${anchor}`);
      await app.clock?.runFor(100);
      await expectPosition(app, top);
    });
  }
});
