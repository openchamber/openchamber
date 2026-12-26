import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const box = (app: App, selector: string) => {
  const found = app.layout(selector);
  if (!found) throw new Error(`${selector} is not drawn`);
  return found;
};
const board = (status: string) => open("./phone-board-body-app.tsx", { platform: "ios", width: 390, height: 844, host: { params: { status } } });
const room = (app: App) => {
  const search = box(app, "id:board-search"), frame = box(app, "id:board");
  return { top: search.y + search.height, bottom: frame.y + frame.height };
};

test("the phone board centers a failed and a loading list in the room under the search", async () => {
  for (const [status, first, last] of [
    ["error", t("references.picker.error.load", { error: "no answer" }), t("references.picker.actions.retry")],
    ["loading", t("references.picker.loading"), t("references.picker.loading")],
  ] as const) {
    const app = await board(status);
    await app.waitFor(`text:${first}`);
    const { top, bottom } = room(app), start = box(app, `text:${first}`), end = box(app, `text:${last}`);
    expect(Math.abs((start.y + end.y + end.height) / 2 - (top + bottom) / 2)).toBeLessThan(12);
    expect(start.height).toBe(23);
  }
});

test("the phone board says an empty list 40px under the list's own padding", async () => {
  const app = await board("ready");
  const empty = `text:${t("references.picker.empty.issues")}`;
  await app.waitFor(empty);
  const inset = box(app, empty).y - room(app).top;
  expect(inset).toBeGreaterThanOrEqual(46);
  expect(inset).toBeLessThan(60);
  expect(box(app, empty).height).toBe(23);
});
