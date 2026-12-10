import { expect, test } from "nsh/test";
import { openUnit, probeCount } from "../helpers/open-unit";

test("unavailable versions and diagnostics leave the dialog usable", async () => {
  const app = await openUnit("about-dialog-unavailable");
  expect(app.texts()).toContain("OpenChamber version unknown");
  expect(app.texts()).toContain("OpenCode version unknown");
  expect(app.enabled("id:copy-diagnostics")).toBe(false);
  await app.keyboard.press("escape");
  expect(app.shows("id:about-popup")).toBe(false);
});

test("About falls back to the desktop version, copies the report, opens a link and closes with Escape", async () => {
  const app = await openUnit("about-dialog");
  expect(app.texts()).toContain("OpenChamber version 2.0.1");
  expect(app.texts()).toContain("OpenCode version unknown");
  await app.press("id:copy-diagnostics");
  expect(probeCount(app, "Diagnostic report")).toBe(1);
  expect(probeCount(app, "copied:true")).toBe(1);
  expect(app.texts()).toContain("Diagnostics copied");
  await app.press("label:GitHub");
  expect(probeCount(app, "https://github.com/openchamber/openchamber")).toBe(1);
  await app.keyboard.press("escape");
  expect(app.shows("id:about-popup")).toBe(false);
});
