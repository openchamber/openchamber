import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";

import { scrollToBottomButtonStates } from "../../src/ui/scroll-to-bottom-button.states";
import reactDark from "../../units/scroll-to-bottom-button/react.dark.layout.json";
import reactLight from "../../units/scroll-to-bottom-button/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "scroll-to-bottom-button";
const states = [...scrollToBottomButtonStates];

describe("ScrollToBottomButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expectHeightsAndFills(app, react);
    });
  }

  test("scroll to bottom is a named button that calls once", async () => {
    const app = await openUnit(UNIT);
    const bottom = "id:scroll-bottom-idle-bottom";
    expect(app.accessibility(bottom)?.role).toBe("button");
    expect(app.accessibility(bottom)?.name).toBe("Scroll to bottom");
    await app.press(bottom);
    expect(probeCount(app, "scroll-bottom-idle:bottom")).toBe(1);
  });

  test("the pill holds only scroll to bottom, also while hidden, as React draws it", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:scroll-bottom-hidden-bottom")).toBe(1);
    expect(app.count("id:scroll-bottom-idle-reply-start")).toBe(0);
  });

  test("hidden fades out", async () => {
    const app = await openUnit(UNIT);
    await app.waitUntil(() => app.viewStyle("id:scroll-bottom-hidden")?.opacity === 0);
    expect(app.viewStyle("id:scroll-bottom-idle")?.opacity).toBe(1);
  });

  test("working without a status still scrolls to bottom", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:scroll-bottom-working-quiet-bottom");
    expect(probeCount(app, "scroll-bottom-working-quiet:bottom")).toBe(1);
    expect(app.count("id:scroll-bottom-working-quiet-label")).toBe(0);
  });
});

test("the working pill keeps the keyboard focus when its label changes", async () => {
  const app = await open("./scroll-to-bottom-label-app.tsx", { platform: "web" });
  await app.keyboard.press("tab");
  await app.keyboard.press("Enter");
  await app.waitFor("text:clicks:1");
  await app.keyboard.press("f7");
  await app.waitFor("text:Sonnet is composing");
  await app.keyboard.press("Enter");
  await app.waitFor("text:clicks:2");
});
