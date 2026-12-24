import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionReviewHintRowStates } from "../../src/ui/session-review-hint-row.states";
import interactions from "../../units/session-review-hint-row/interactions.json";
import reactDark from "../../units/session-review-hint-row/react.dark.layout.json";
import reactLight from "../../units/session-review-hint-row/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "session-review-hint-row";
const base = `${unit}-base`;
const walkTarget = 'target:/review-hint-fixture/base:{"source":{"kind":"working-tree","scope":"all"}}';
const walkOpen = "open:/review-hint-fixture/base:walkthrough";
const review = `review:${base}`;

describe("SessionReviewHintRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      for (const { id } of sessionReviewHintRowStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("only offers current reviews in idle sessions with both a session ID and a directory", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    expect(app.shows(`id:${unit}-rtl`)).toBe(true);
    for (const name of ["busy", "no-session-id", "no-directory", "no-session", "no-offer", "stale", "done-hint"]) {
      expect(app.count(`id:${unit}-${name}`)).toBe(0);
    }
  });

  test("disabling review offers removes both controls and their keyboard stops", async () => {
    const app = await openUnit(unit, {}, { reviewOfferEnabled: "false" });
    await app.waitFor("id:fixture");
    expect(app.count(`id:${base}`)).toBe(0);
    expect(app.count(`id:${base}-ai-review`)).toBe(0);
    expect(app.count(`id:${base}-walkthrough`)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.storage()[PROBE_KEY]).toBeUndefined();
  });

  test("offers the review despite a current done hint when done hints are disabled", async () => {
    const app = await openUnit(unit, {}, { doneHintEnabled: "false" });
    await app.waitFor(`id:${unit}-done-hint`);
  });

  test("names both actions as buttons for assistive technology", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    expect(app.accessibility(`id:${base}-ai-review`)).toMatchObject({ role: "button", label: "KI-Review" });
    expect(app.accessibility(`id:${base}-walkthrough`)).toMatchObject({ role: "button", label: "Walkthrough" });
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { clock: {} });
      await app.waitFor(`id:${from}`);
      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step) await app.press(`id:${step.press}`);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("key" in step && step.key) {
          await app.keyboard.press(step.key.toLowerCase());
          if (step.key === "Escape") {
            await app.waitUntil(() => !app.shows(`id:${base}-ai-review-tooltip`));
          }
        }
      }

      const keyboardActions = id.endsWith("-keyboard-actions");
      const reviewed = keyboardActions || id.endsWith("-ai-review-press");
      const walked = keyboardActions || id.endsWith("-walkthrough-press");
      if (reviewed || walked) {
        await app.waitUntil(() => probeCount(app, walked ? walkOpen : review) === 1);
      }
      expect(probeCount(app, review)).toBe(reviewed ? 1 : 0);
      expect(probeCount(app, walkTarget)).toBe(walked ? 1 : 0);
      expect(probeCount(app, walkOpen)).toBe(walked ? 1 : 0);
      if (walked) expect(app.storage()[PROBE_KEY].split("\n").slice(-2)).toEqual([walkTarget, walkOpen]);
    });
  }
});
