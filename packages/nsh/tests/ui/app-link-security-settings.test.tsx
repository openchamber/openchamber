import { describe, expect, test } from "nsh/test";

import {
  appLinkSecuritySettingsSchemes,
  appLinkSecuritySettingsStates,
} from "../../src/ui/app-link-security-settings.states";
import interactions from "../../units/app-link-security-settings/interactions.json";
import reactDark from "../../units/app-link-security-settings/react.dark.layout.json";
import reactLight from "../../units/app-link-security-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { referenceState } from "../helpers/react-reference";

const unit = "app-link-security-settings";
const base = appLinkSecuritySettingsStates.populated[0].id;
const buttonID = (frame: string, scheme: string) => `id:${frame}-remove-${scheme}`;
const removedByInteraction = new Map<string, readonly string[]>([
  [`${unit}-remove-with-enter`, ["obsidian"]],
  [`${unit}-remove-with-space`, ["linear"]],
  [`${unit}-remove-in-rtl`, ["obsidian"]],
  [`${unit}-remove-all`, appLinkSecuritySettingsSchemes],
]);
const references = { light: reactLight, dark: reactDark };

describe("AppLinkSecuritySettings", () => {
  for (const theme of ["light", "dark"] as const) {
    const reference = references[theme];
    test(`the populated frames have React's height, fill, and texts in ${theme}`, async () => {
      const app = await openUnit(unit, { colorScheme: theme });
      for (const { id } of appLinkSecuritySettingsStates.populated) {
        expect(reference.nodes.some((node: { testID: string }) => node.testID === id)).toBe(true);
        for (const scheme of appLinkSecuritySettingsSchemes) {
          expect(reference.nodes.some((node: { testID: string }) => node.testID === `${id}-remove-${scheme}`)).toBe(true);
        }
      }
      const ids = new Set<string>(appLinkSecuritySettingsStates.populated.map(({ id }) => id));
      for (const node of reference.nodes) {
        // The section around the list carries the same id.
        const selector = `id:${node.testID}${ids.has(node.testID) ? " >> nth=1" : ""}`;
        expectReactBox({ id: node.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
        if (node.text) expect(app.texts()).toContain(node.text);
      }
    });
  }

  test("each scheme has an enabled delete button named for the scheme", async () => {
    const app = await openUnit(unit);
    for (const { id } of appLinkSecuritySettingsStates.populated) {
      for (const scheme of appLinkSecuritySettingsSchemes) {
        const button = buttonID(id, scheme);
        expect(app.accessibility(button)).toMatchObject({ role: "button", name: `Remove trusted ${scheme}:// links` });
        expect(app.enabled(button)).toBe(true);
      }
    }
  });

  test("an initially empty store shows the empty message and has nothing to delete", async () => {
    const app = await openUnit(`${unit}-empty`);
    const id = appLinkSecuritySettingsStates.empty[0].id;
    expect(app.shows(`id:${id}-empty`)).toBe(true);
    expect(app.texts()).toContain('No trusted app links on this device. Choose "Trust and open" when opening a link to add it here.');
    for (const scheme of appLinkSecuritySettingsSchemes) expect(app.count(buttonID(id, scheme))).toBe(0);
  });

  test("Arabic mirrors the row and uses the translated accessible names", async () => {
    const app = await openUnit(`${unit}-translated`);
    const id = appLinkSecuritySettingsStates.translated[0].id;
    await app.waitFor(buttonID(id, "obsidian"));
    expect(app.texts()).toContain("روابط التطبيقات الموثوقة");
    expect(app.texts()).toContain("حذف");
    for (const scheme of appLinkSecuritySettingsSchemes) {
      expect(app.accessibility(buttonID(id, scheme))).toMatchObject({
        role: "button",
        name: `إزالة روابط \u2068${scheme}://\u2069 الموثوقة`,
      });
    }
    const button = app.layout(buttonID(id, "obsidian"));
    const row = app.layout(`id:${id}-row-obsidian`);
    expect(button?.x).toBe(row?.x);
    await app.press(buttonID(id, "obsidian"));
    expect(probeCount(app, "remove:obsidian")).toBe(1);
    expect(app.count(buttonID(id, "obsidian"))).toBe(0);
    expect(app.shows(buttonID(id, "linear"))).toBe(true);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit);
      expect(app.shows(`id:${from}`)).toBe(true);
      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      if (id === `${unit}-hover`) {
        const testID = `${base}-remove-obsidian`;
        const fill = referenceState(reactLight, testID, "hover");
        expect(fill).not.toBeNull();
        expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, { id: testID, fill });
      }
      const removed = removedByInteraction.get(id) ?? [];
      for (const scheme of appLinkSecuritySettingsSchemes) {
        expect(probeCount(app, `remove:${scheme}`)).toBe(removed.includes(scheme) ? 1 : 0);
        for (const frame of appLinkSecuritySettingsStates.populated) {
          expect(app.shows(buttonID(frame.id, scheme))).toBe(!removed.includes(scheme));
        }
      }
      for (const frame of appLinkSecuritySettingsStates.populated) {
        expect(app.shows(`id:${frame.id}-empty`)).toBe(removed.length === appLinkSecuritySettingsSchemes.length);
      }
      if (id === `${unit}-keyboard-focus`) {
        await app.keyboard.press("return");
        expect(probeCount(app, "remove:obsidian")).toBe(1);
        expect(app.count(buttonID(base, "obsidian"))).toBe(0);
        expect(app.shows(buttonID(base, "linear"))).toBe(true);
      }
    });
  }
});
