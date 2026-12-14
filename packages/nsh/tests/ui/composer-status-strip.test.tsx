import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/composer-status-strip/react.dark.layout.json";
import reactLight from "../../units/composer-status-strip/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

describe("ComposerStatusStrip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's height and fill in ${scheme}`, async () => {
      const app = await openUnit("composer-status-strip", { colorScheme: scheme });
      expectReferenceBoxes(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("composer-status-strip");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("shows the spinner alone whenever spin is true", async () => {
    const app = await openUnit("composer-status-strip");
    for (const state of ["spinning", "spin-over-icon"]) {
      expect(app.count(`id:composer-status-strip-${state}-spinner`)).toBe(1);
      expect(app.count(`id:composer-status-strip-${state}-icon`)).toBe(0);
    }
    expect(app.count("id:composer-status-strip-icon-icon")).toBe(1);
    expect(app.count("id:composer-status-strip-icon-spinner")).toBe(0);
    for (const state of ["base", "empty"]) {
      expect(app.count(`id:composer-status-strip-${state}-icon`)).toBe(0);
      expect(app.count(`id:composer-status-strip-${state}-spinner`)).toBe(0);
    }
  });

  test("keeps the full status available to accessibility when the visible text truncates", async () => {
    const app = await openUnit("composer-status-strip");
    const narrow = app.accessibility("id:composer-status-strip-narrow");
    expect(narrow?.role).toBe("group");
    expect(narrow?.name).toBe("Studio Workstation isn't reachable. Wait until it's back or pick another place for this session.");
    expect(narrow?.children.some((child) => child.role === "image")).toBe(false);
    expect(app.count("role:button")).toBe(0);
    expect(app.accessibility("id:composer-status-strip-empty")?.name).toBe("");
  });

  test("mirrors the leading mark to the right in RTL", async () => {
    const app = await openUnit("composer-status-strip");
    const row = app.layout("id:composer-status-strip-rtl");
    const icon = app.layout("id:composer-status-strip-rtl-icon");
    expect(row && icon ? row.x + row.width - icon.x - icon.width : null).toBe(12);
  });

  test("uses the taller composer row on a phone", async () => {
    const app = await openUnit("composer-status-strip", { platform: "ios", width: 390 });
    expect(app.layout("id:composer-status-strip-base")?.height).toBe(41);
  });
});
