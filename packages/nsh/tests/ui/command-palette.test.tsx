import { expect, test } from "nsh/test";
import { openUnit, probeCount } from "../helpers/open-unit";

test("Down on the final result wraps to the first command", async () => {
  const app = await openUnit("command-palette");
  await app.keyboard.press("end");
  await app.keyboard.press("down");
  await app.keyboard.press("return");
  expect(probeCount(app, "new")).toBe(1);
});

test("typing and Return run the highlighted command and close the palette", async () => {
  const app = await openUnit("command-palette");
  await app.type("id:omni-root >> label:Command Palette", "terminal");
  expect(app.shows("id:omni-new-session")).toBe(false);
  await app.keyboard.press("return");
  expect(probeCount(app, "terminal")).toBe(1);
  expect(app.shows("id:omni-root")).toBe(false);
});

test("the message results have a way back that preserves the query", async () => {
  const app = await openUnit("command-palette");
  await app.type("id:omni-root >> label:Command Palette", "message");
  await app.waitFor("id:omni-all-messages");
  await app.press("id:omni-all-messages");
  expect(app.shows("label:Back")).toBe(true);
  await app.press("label:Back");
  await app.waitFor("id:omni-all-messages");
  expect(app.shows("id:omni-new-session")).toBe(false);
});

test("the palette shows again when it opens after it was closed", async () => {
  const app = await openUnit("command-palette");
  await app.type("id:omni-root >> label:Command Palette", "terminal");
  await app.keyboard.press("return");
  expect(app.shows("id:omni-root")).toBe(false);
  await app.press("id:reopen");
  await app.waitFor("id:omni-new-session");
});
