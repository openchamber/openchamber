import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { SELECTION_KEY } from "../../harness/fixtures/selection";
import { headless, openUnit } from "../helpers/open-unit";

const selection = (app: App) => JSON.parse(app.storage()[SELECTION_KEY] ?? "null");

test("a selection inside a message survives scrolling its row out of the list and back", async () => {
  const app = await openUnit("selection", { colorScheme: "light", width: 900, height: 500 });
  await app.drag("id:m2", { x: 240, y: 0 });
  const before = selection(app);
  expect(before?.text.length).toBeGreaterThan(5);
  expect([before.anchor, before.focus]).toEqual(["m2", "m2"]);
  await app.scroll("id:messages", 6000);
  expect(app.texts()).toContain("Message 160: withRetry stops as soon as the request is cancelled, and the pause between retries ends with it.");
  expect(selection(app)?.text).toBe(before.text);
  await app.scroll("id:messages", -6000);
  await app.waitFor("id:m2");
  expect(selection(app)?.text).toBe(before.text);
  if (!headless(app)) await app.screenshot("units/composer/macos.selection-kept.light.png");
}, 60_000);
