import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { hasRightToLeftText, isolateInsertedText } from "@/lib/i18n/textDirection";

import { PROBE_KEY } from "../../harness/probe";
import { mobileGuestMarksStates } from "../../src/ui/mobile-guest-marks.states";
import reactDark from "../../units/mobile-guest-marks/react.dark.layout.json";
import reactLight from "../../units/mobile-guest-marks/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "mobile-guest-marks";
const linearLabel = "Linear : ENG-1842 en cours";
const sentryLabel = "Sentry : 3 nouvelles erreurs depuis le dernier déploiement de la branche principale";
const linearUrl = "https://linear.app/example/issue/ENG-1842";
const sentryUrl = "https://sentry.io/example";
const surface = JSON.stringify({ mode: "plugin:linear", directory: null, supported: true });

async function openFixture() {
  const app = await openUnit(unit);
  await app.waitUntil(() => app.accessibility(`id:${unit}-linear`)?.name === linearLabel);
  return app;
}

const calls = (app: Awaited<ReturnType<typeof openFixture>>) =>
  (app.storage()[PROBE_KEY] ?? "").split("\n").filter(Boolean);

/** React isolates each inserted name when the sentence mixes in right-to-left text. */
const markName = ({ guestName, text }: { guestName: string; text: string }) => {
  const rtl = hasRightToLeftText(guestName + text);
  return [guestName, text].map((value) => isolateInsertedText(value, rtl)).join(" : ");
};

describe("MobileGuestMarks", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all frames and visible marks match React's height, fill and text, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const state of mobileGuestMarksStates) {
        const ids = [`${state.id}-frame`, state.id, ...state.marks.slice(0, 2).map((mark) => `${state.id}-${mark.guestId}`)];
        for (const id of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
          expect(expected?.testID).toBe(id);
          if (expected?.bounds.height === 0) {
            // A frame without marks takes no height in React, and the test host lists no view of that size.
            expect(app.layout(`id:${id}`)?.height ?? 0).toBe(0);
            continue;
          }
          expect(app.count(`id:${id}`)).toBe(1);
          expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected?.bounds.height });
          expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected?.background });
        }
      }
      expect(app.texts()).toEqual([]);
    });
  }

  test("shows the first two marks as enabled images with translated names", async () => {
    const app = await openFixture();
    for (const state of mobileGuestMarksStates) {
      for (const mark of state.marks.slice(0, 2)) {
        const node = app.accessibility(`id:${state.id}-${mark.guestId}`);
        expect(node).toMatchObject({ role: "image", name: markName(mark) });
        expect(node?.disabled ?? false).toBe(false);
      }
    }
    expect(app.count(`id:${unit}-ci`)).toBe(0);
    expect(app.layout(`id:${unit}-empty`)?.height ?? 0).toBe(0);
    expect(app.layout(`id:${unit}-rtl-linear`)?.x).toBeGreaterThan(app.layout(`id:${unit}-rtl-sentry`)?.x ?? 0);
  });

  test("Tab skips the marks and Enter and Space do not activate them", async () => {
    const app = await openFixture();
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    expect(app.count(`id:${unit}-after-focused`)).toBe(1);
    await app.keyboard.press("enter");
    await app.keyboard.press("space");
    expect(calls(app)).toEqual([]);
    expect(app.texts()).toEqual([]);
  });

  test("a phone panel opens after the row, with no directory or item and without a link or toast", async () => {
    const app = await openFixture();
    await app.press(`id:${unit}-linear`);
    expect(calls(app)).toEqual([`${unit}:open-row`, `${unit}:surface:${surface}`]);
    expect(app.count(`id:${unit}-workspace-opened`)).toBe(1);
    expect(app.texts()).toEqual([]);
  });

  test("an eligible panel that cannot open falls back to its toast and URL", async () => {
    const app = await openFixture();
    const state = `${unit}-unavailable`;
    await app.press(`id:${state}-linear`);
    expect(calls(app)).toEqual([`${state}:open-row`, `${state}:surface:${surface}`, `${state}:url:${linearUrl}`]);
    expect(app.count(`id:${unit}-workspace-opened`)).toBe(0);
    expect(app.texts()).toContain(linearLabel);
  });

  test("a link mark only toasts and opens its URL, even when its guest has a phone panel", async () => {
    const app = await openFixture();
    await app.press(`id:${unit}-sentry`);
    expect(calls(app)).toEqual([`${unit}:url:${sentryUrl}`]);
    expect(app.texts()).toContain(sentryLabel);
  });

  test("an empty phone catalog still toasts and opens the mark's URL", async () => {
    const app = await openFixture();
    const state = `${unit}-narrow`;
    await app.press(`id:${state}-linear`);
    expect(calls(app)).toEqual([`${state}:url:${linearUrl}`]);
    expect(app.texts()).toContain(linearLabel);
  });

  for (const [state, guest, label] of [
    ["one", "ci", "CI : Tests réussis"],
    ["desktop-panel", "desktop", "Desktop : In review"],
  ] as const) {
    test(`${state} announces its mark with no row, panel or URL action`, async () => {
      const app = await openFixture();
      await app.press(`id:${unit}-${state}-${guest}`);
      expect(calls(app)).toEqual([]);
      expect(app.texts()).toContain(label);
    });
  }
});
