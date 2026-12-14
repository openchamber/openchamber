import { expect, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";

const id = (part: string) => `id:collection-${part}`;
const selectionBar = "label:Exit selection";

test("selection mode shows the real collection's bulk bar and Escape leaves it", async () => {
  const app = await openUnit("session-project-collection-wiring");
  expect(app.count(selectionBar)).toBe(0);
  await app.press(id("selection"));
  expect(app.count(selectionBar)).toBe(1);
  await app.keyboard.press("escape");
  expect(app.count(selectionBar)).toBe(0);
});
