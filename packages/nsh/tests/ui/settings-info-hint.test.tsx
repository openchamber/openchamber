import { describe, expect, open, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { settingsInfoHintCases, settingsInfoHintControls, settingsInfoHintSchemes } from "../../src/ui/settings-info-hint.states";
import reactDark from "../../units/settings-info-hint/react.dark.layout.json";
import reactHover from "../../units/settings-info-hint/react.hover.light.layout.json";
import reactLight from "../../units/settings-info-hint/react.light.layout.json";
import reactMultiline from "../../units/settings-info-hint/react.multiline.light.layout.json";
import reactOptional from "../../units/settings-info-hint/react.optional-reopened.light.layout.json";
import { probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const [standard, multiline, optional] = settingsInfoHintCases;
const trigger = (hint: string = standard.id) => `id:${hint}-trigger`;
const popup = (hint: string = standard.id) => `id:${hint}-popup`;
const outside = `id:${settingsInfoHintControls.outside}`;
const toggle = `id:${settingsInfoHintControls.toggle}`;

function openFixture(options: OpenOptions = {}, params: Record<string, string> = {}) {
  return open("../../harness/fixtures/settings-info-hint.tsx", {
    platform: "linux", width: 1280, height: 800, clock: {}, ...options,
    host: { params: { standalone: "true", ...params } },
  });
}

function expectHint(app: App, hint: string, expanded: boolean, visible: boolean) {
  expect(app.accessibility(trigger(hint))?.expanded).toBe(expanded);
  expect(app.shows(popup(hint))).toBe(visible);
}

describe("SettingsInfoHint", () => {
  for (const scheme of settingsInfoHintSchemes) {
    test(`resting controls match React and a real hover opens and closes the hint (${scheme})`, async () => {
      const app = await openFixture({ colorScheme: scheme });
      expectReferenceBoxes(app, scheme === "light" ? reactLight : reactDark);
      for (const hint of settingsInfoHintCases) {
        expect(app.accessibility(trigger(hint.id))?.name).toBe("More information");
        expect(app.accessibility(trigger(hint.id))?.role).toBe("button");
        expectHint(app, hint.id, false, false);
      }

      await app.hover(trigger());
      await app.clock?.runFor(200);
      expectHint(app, standard.id, false, false);
      await app.waitFor(popup());
      expectHint(app, standard.id, true, true);
      expect(app.texts()).toContain(reactHover.nodes.find((node) => node.testID === `${standard.id}-text`)?.text);
      const anchor = app.layout(trigger());
      const bubble = app.layout(popup());
      expect(bubble && anchor && anchor.y - bubble.y - bubble.height).toBe(8);

      await app.hover(outside);
      await app.waitFor(popup(), { state: "gone" });
      expectHint(app, standard.id, false, false);
      expect(probeCount(app, "outside")).toBe(0);
    });
  }

  test("Tab opens, blur and Escape close, and Enter opens it again", async () => {
    const app = await openFixture({ platform: "macos" });
    await app.keyboard.press("tab");
    await app.waitFor(popup());
    expectHint(app, standard.id, true, true);
    await app.keyboard.press("tab");
    await app.waitFor(popup(), { state: "gone" });
    expectHint(app, standard.id, false, false);

    await app.keyboard.press("shift+tab");
    await app.waitFor(popup());
    await app.keyboard.press("escape");
    await app.waitFor(popup(), { state: "gone" });
    expectHint(app, standard.id, false, false);
    await app.keyboard.press("enter");
    await app.waitFor(popup());
    expectHint(app, standard.id, true, true);
    expect(probeCount(app, "outside")).toBe(0);
  });

  test("a press closes the hovered hint once, and another press opens it again", async () => {
    const app = await openFixture();
    await app.hover(trigger());
    await app.waitFor(popup());
    await app.press(trigger());
    await app.waitFor(popup(), { state: "gone" });
    expectHint(app, standard.id, false, false);
    await app.press(trigger());
    await app.waitFor(popup());
    expectHint(app, standard.id, true, true);
  });

  test("a tap opens the hint without hover and another tap on the trigger closes it", async () => {
    const app = await openFixture({ platform: "ios" });
    await app.press(trigger());
    await app.waitFor(popup());
    expectHint(app, standard.id, true, true);
    await app.press(trigger());
    await app.waitFor(popup(), { state: "gone" });
    expectHint(app, standard.id, false, false);
  });

  test("a tap outside dismisses a tap-open hint without moving focus or swallowing the tap", async () => {
    const app = await openFixture({ platform: "ios" }, { outsideNonFocusable: "true" });
    await app.press(trigger());
    await app.waitFor(popup());
    expectHint(app, standard.id, true, true);

    await app.press(outside);
    await app.waitFor(popup(), { state: "gone" });
    expectHint(app, standard.id, false, false);
    expect(probeCount(app, "outside")).toBe(1);
  });

  test("outside pointerdown dismisses a hint opened by focus and one opened by Enter", async () => {
    const app = await openFixture({ platform: "macos" }, { outsideNonFocusable: "true" });
    await app.keyboard.press("tab");
    await app.waitFor(popup());
    expectHint(app, standard.id, true, true);

    await app.touch([{ id: 1, actions: [{ type: "down", target: outside }] }]);
    await app.waitFor(popup(), { state: "gone" });
    expectHint(app, standard.id, false, false);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    await app.keyboard.press("enter");
    await app.waitFor(popup());
    expectHint(app, standard.id, true, true);

    await app.touch([{ id: 1, actions: [{ type: "down", target: outside }, { type: "up" }] }]);
    await app.waitFor(popup(), { state: "gone" });
    expectHint(app, standard.id, false, false);
    expect(probeCount(app, "outside")).toBe(0);
  });

  test("the narrower multiline hint keeps the entire help text", async () => {
    const app = await openFixture();
    await app.hover(trigger(multiline.id));
    await app.waitFor(popup(multiline.id));
    const textID = `${multiline.id}-text`;
    const text = reactMultiline.nodes.find((node) => node.testID === textID);
    const bubble = reactMultiline.nodes.find((node) => node.testID === `${multiline.id}-popup`);
    expect(app.texts()).toContain(text?.text);
    expect(app.layout(`id:${textID}`)?.height).toBeGreaterThan(text?.font?.lineHeight ?? 18);
    expect(app.layout(popup(multiline.id))?.width).toBeLessThanOrEqual(bubble?.bounds.width ?? 320);
  });

  test("omitting the optional trigger removes its popup and restoring it starts closed", async () => {
    const app = await openFixture();
    await app.hover(trigger(optional.id));
    await app.waitFor(popup(optional.id));
    await app.press(toggle);
    await app.waitFor(popup(optional.id), { state: "gone" });
    expect(app.shows(trigger(optional.id))).toBe(false);
    expect(app.shows(`id:${optional.id}-icon`)).toBe(false);
    expect(app.shows(`id:${optional.id}-label`)).toBe(true);

    await app.press(toggle);
    expectHint(app, optional.id, false, false);
    await app.hover(trigger(optional.id));
    await app.waitFor(popup(optional.id));
    expectHint(app, optional.id, true, true);
    expect(app.texts()).toContain(reactOptional.nodes.find((node) => node.testID === `${optional.id}-text`)?.text);
    expectHint(app, standard.id, false, false);
    expectHint(app, multiline.id, false, false);
  });
});
