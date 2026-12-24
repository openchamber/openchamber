import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fadeInOnRevealStates } from "../../src/ui/fade-in-on-reveal.states";
import reactDark from "../../units/fade-in-on-reveal/react.dark.layout.json";
import reactLight from "../../units/fade-in-on-reveal/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "fade-in-on-reveal";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

/** The app right after the states mount, before the frame that starts their fade. */
async function openOnFirstFrame(reducedMotion: boolean) {
  const app = await openUnit(unit, { clock: {}, reducedMotion }, { revealOnPress: "true" });
  await app.clock?.pause();
  await app.press("id:reveal");
  return app;
}

describe("FadeInOnReveal", () => {
  for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's state heights, fills, and texts in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme, clock: {}, reducedMotion: true });
      await app.clock?.runFor(400);

      for (const { id, text } of fadeInOnRevealStates) {
        const label = `${id}-text`;
        for (const testID of text === null ? [id] : [id, label]) {
          const expected = react.nodes.find((node: ReferenceNode) => node.testID === testID);
          if (!expected) throw new Error(`Missing React reference node: ${testID}`);
          const selector = `id:${testID}`;
          expect(app.count(selector)).toBe(1);
          expectReactBox({
            testID,
            height: app.layout(selector)?.height,
            fill: app.viewStyle(selector)?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
          if (testID === label) {
            expect(expected.text).toBe(text);
            expect(app.texts()).toContain(expected.text);
          }
        }
        if (text === null) expect(app.count(`id:${label}`)).toBe(0);
      }
    });
  }

  test("starts transparent on a forced reveal and becomes opaque without changing layout", async () => {
    const app = await openOnFirstFrame(false);
    const forced = `id:${unit}-forced-text`;
    const opacity = () => app.viewStyle(forced)?.effectiveOpacity;
    const row = app.layout(`id:${unit}-forced`);
    expect(row?.height).toBe(28);
    expect(opacity()).toBe(0);
    for (const state of ["base", "skipped", "disabled"]) {
      expect(app.viewStyle(`id:${unit}-${state}-text`)?.effectiveOpacity).toBe(1);
    }
    for (const state of ["override", "enabled-provider", "respect-motion"]) {
      expect(app.viewStyle(`id:${unit}-${state}-text`)?.effectiveOpacity).toBe(0);
    }
    await app.clock!.runFor(400);
    expect(opacity()).toBe(1);
    expect(app.layout(`id:${unit}-forced`)).toEqual(row);
  });

  test("skips the reveal from its first frame when reduced motion is requested and respected", async () => {
    const app = await openOnFirstFrame(true);
    expect(app.viewStyle(`id:${unit}-respect-motion-text`)?.effectiveOpacity).toBe(1);
    expect(app.viewStyle(`id:${unit}-forced-text`)?.effectiveOpacity).toBe(0);
  });
});
