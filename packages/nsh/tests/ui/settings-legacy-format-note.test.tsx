import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { settingsLegacyFormatNoteStates } from "../../src/ui/settings-legacy-format-note.states";
import reactDark from "../../units/settings-legacy-format-note/react.dark.layout.json";
import reactLight from "../../units/settings-legacy-format-note/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "settings-legacy-format-note";
const wide = "legacy-note-with-path";
const narrow = "legacy-note-narrow";
const narrowRtl = "legacy-note-narrow-rtl";
const [off, omittedPath, nullPath] = settingsLegacyFormatNoteStates;
const path = off.props.path!;
const english = reactLight.nodes.find((node) => node.testID === `${wide}-text`)!.text;
const ukrainian = "Цей файл ще у форматі OpenCode 1. Наступне збереження перезапише його у форматі OpenCode 2.";

describe("SettingsLegacyFormatNote", () => {
  test("the same mounted component follows false → true → false", async () => {
    const app = await openUnit(unit, {}, { interactive: "true" });
    expect(app.count("id:legacy-note-live")).toBe(0);
    await app.press("id:toggle-legacy");
    expect(app.count("id:legacy-note-live")).toBe(1);
    expect(app.texts()).toContain(english);
    await app.press("id:toggle-legacy");
    expect(app.count("id:legacy-note-live")).toBe(0);
    expect(app.texts()).not.toContain(english);
  });

  test("the path appears verbatim only in the tooltip and only for a visible note with a path", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    expect(app.count(`id:${off.id}`)).toBe(0);
    for (const { id } of [omittedPath, nullPath]) {
      expect(app.accessibility(`id:${id}-text`)?.name).toBe(english);
      await app.hover(`id:${id}`);
      await app.clock?.runFor(600);
      expect(app.texts()).toEqual(settingsLegacyFormatNoteStates.filter(({ props }) => props.legacy).map(() => english));
    }

    await app.hover(`id:${wide}`);
    await app.waitUntil(() => app.texts().includes(path));
    expect(app.texts().filter((text) => text.includes(path))).toEqual([path]);
    expect(app.accessibility(`id:${wide}-text`)?.name).toBe(english);
  });

  test("updates the localized sentence in place", async () => {
    const app = await openUnit(unit, {}, { interactive: "true" });
    await app.press("id:toggle-legacy");
    expect(app.accessibility("id:legacy-note-live-text")?.name).toBe(english);
    await app.press("id:show-uk");
    await app.waitUntil(() => app.accessibility("id:legacy-note-live-text")?.name === ukrainian);
    expect(app.texts()).not.toContain(english);
  });

  test("the visible information icon is decorative", async () => {
    const app = await openUnit(unit);
    expect(app.shows(`id:${wide}-icon`)).toBe(true);
    expect(app.accessibility(`id:${wide}-icon`)).toBeNull();
    expect(app.accessibility(`id:${wide}-text`)?.name).toBe(english);
  });

  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`uses muted meta styling and mirrors the icon (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const note = reference.nodes.find((node) => node.testID === wide)!;
      const icon = reference.nodes.find((node) => node.testID === `${wide}-icon`)!;
      expect(app.spanStyle(`id:${wide} >> text:${english}`).color).toBe(note.color);
      expectReactBox({ id: icon?.testID, height: app.layout(`id:${wide}-icon`)?.height }, { id: icon?.testID, height: icon.bounds.height });
      const opacity = app.viewStyle(`id:${wide}-icon`)?.effectiveOpacity ?? Number.NaN;
      expect(Math.abs(opacity - icon.effectiveOpacity)).toBeLessThan(0.001);

      expect(app.layout(`id:${narrow}-icon`)!.x).toBeLessThan(app.layout(`id:${narrow}-text`)!.x);
      expect(app.layout(`id:${narrowRtl}-icon`)!.x).toBeGreaterThan(app.layout(`id:${narrowRtl}-text`)!.x);
    });
  }
});
