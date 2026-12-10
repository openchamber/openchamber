import { expect, test } from "nsh/test";
import { openUnit, probeCount } from "../helpers/open-unit";

test("the reading may exceed 100% while its progress ring stops at 100", async () => {
  const app = await openUnit("context-usage-display");
  expect(app.texts()).toContain("105.0%");
  expect(app.accessibility("id:high >> role:progressbar")?.value).toBe("100%");
  expect(app.accessibility("id:pressed")?.pressed).toBe("true");
  await app.press("id:pressed");
  expect(probeCount(app, "toggle")).toBe(1);
});

test("a compacted mobile reading opens the details with the limits and no token estimate", async () => {
  const app = await openUnit("context-usage-display");
  await app.press("id:unknown");
  expect(app.texts()).toContain("Context compacted. Usage updates after the next response.");
  expect(app.texts()).toContain("100.0K");
  expect(app.texts()).toContain("$0.25");
  await app.press("id:panel-close");
  expect(app.shows("id:panel-sheet")).toBe(false);
});
