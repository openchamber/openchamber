import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { helpProTips, helpShortcutSections } from "../../src/ui/help-dialog/help-dialog.fixture";
import reactDark from "../../units/help-dialog/react.dark.layout.json";
import reactLight from "../../units/help-dialog/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

const WRAPS_HEADLESS = /^help-column-\d$|^help-tips$|^help-tip-\d$/;

const TEXT_DRIVEN = /^help-row-\d+-(label|key-\d+)$|^help-tip-|^help-title$|^help-description$/;

describe("HelpDialog", () => {
  test("is the keyboard shortcuts dialog with every section and its rows", async () => {
    const app = await openUnit("help-dialog");
    expect(app.accessibility("role:dialog")?.name).toBe("Keyboard shortcuts");
    const texts = app.texts();
    for (const section of helpShortcutSections) {
      expect(texts).toContain(section.title);
      expect(app.accessibility(`role:header[${section.title}]`)?.name).toBe(section.title);
      for (const item of section.items) {
        expect(texts).toContain(item.label);
        for (const combo of item.keys) expect(texts).toContain(combo);
      }
    }
    for (const tip of helpProTips) expect(texts).toContain(`• ${tip}`);
  });

  test("the left column holds the left sections, the right one the rest and the tips", async () => {
    const app = await openUnit("help-dialog");
    const left = app.layout("id:help-column-0");
    const right = app.layout("id:help-column-1");
    const tips = app.layout("id:help-tips");
    expect((right?.x ?? 0) > (left?.x ?? 0)).toBe(true);
    expect(tips?.x).toBe(right?.x);
  });

  test("on a narrow window the columns stack", async () => {
    const app = await openUnit("help-dialog", { width: 800, height: 800 });
    const left = app.layout("id:help-column-0");
    const right = app.layout("id:help-column-1");
    expect(right?.x).toBe(left?.x);
    expect((right?.y ?? 0) > (left?.y ?? 0) + (left?.height ?? 0)).toBe(true);
  });

  test("the close button and Escape close it", async () => {
    const app = await openUnit("help-dialog");
    await app.press("label:Close");
    expect(probeCount(app, "close")).toBe(1);
    const again = await openUnit("help-dialog");
    await again.keyboard.press("escape");
    expect(probeCount(again, "close")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React size and fill (${scheme})`, async () => {
      const app = await openUnit("help-dialog", { colorScheme: scheme });
      for (const node of reference[scheme].nodes) {
        const layout = app.layout(`id:${node.testID}`);
        const sized = !TEXT_DRIVEN.test(node.testID);
        const tall = !WRAPS_HEADLESS.test(node.testID);
        expectReactBox({ id: node.testID, height: tall ? layout?.height : null, width: sized ? layout?.width : null }, {
          id: node.testID,
          height: tall ? node.bounds.height : null,
          width: sized ? node.bounds.width : null,
        });
        const style = app.viewStyle(`id:${node.testID}`);
        expect({ id: node.testID, fill: style?.backgroundColor ?? null }).toEqual({ id: node.testID, fill: node.background });
      }
    });
  }
});
