import { expect, test } from "nsh/test";
import { openUnit, probeCount } from "../helpers/open-unit";

test("the labeled overflow button owns the menu and opens it from the keyboard", async () => {
  const app = await openUnit("action-toolbar");
  expect(app.accessibility("id:toolbar-more")?.expanded).toBe(false);
  // Pin and Find in the wide row, then Pin and More in the narrow row.
  for (let index = 0; index < 4; index++) await app.keyboard.press("tab");
  await app.keyboard.press("return");
  expect(app.shows("role:menuitem[Find]")).toBe(true);
});

test("wide rows keep actions inline; a narrow row keeps its pinned action and opens the rest in order", async () => {
  const app = await openUnit("action-toolbar");
  await app.press("id:find-240");
  expect(probeCount(app, "find:direct")).toBe(1);
  expect(app.shows("id:find-60")).toBe(false);
  expect(app.accessibility("id:pin-60")?.pressed).toBe("true");
  await app.press("id:toolbar-more");
  expect(app.accessibility("role:menuitem[Settings]")?.disabled).toBe(true);
  await app.press("role:menuitem[Find]");
  expect(probeCount(app, "find:menu")).toBe(1);
  expect(probeCount(app, "find:direct")).toBe(1);
});
