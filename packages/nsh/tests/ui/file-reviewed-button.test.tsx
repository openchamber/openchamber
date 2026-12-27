import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fileReviewedButtonStates, longReviewShortcut, reviewShortcut } from "../../src/ui/file-reviewed-button.states";
import interactions from "../../units/file-reviewed-button/interactions.json";
import reactDark from "../../units/file-reviewed-button/react.dark.layout.json";
import reactLight from "../../units/file-reviewed-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "file-reviewed-button";
const mark = "تحديد كمراجع";
const unmark = "إزالة علامة المراجعة";
const reviewedText = "تمت المراجعة";

describe("FileReviewedButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of fileReviewedButtonStates) {
        for (const testID of [id, `${id}-frame`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect(expected).toBeDefined();
          expectReactBox({
            testID,
            count: app.count(`id:${testID}`),
            height: app.layout(`id:${testID}`)?.height,
            fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { testID, count: 1, height: expected?.bounds.height, fill: expected?.background });
        }
      }
    });
  }

  test("shows React's translated caption only on full buttons at the wide breakpoint", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).toContain(reviewedText);
    for (const node of reactLight.nodes) {
      if (node.text) expect(app.texts()).toContain(node.text);
    }
    for (const { id, props } of fileReviewedButtonStates) {
      expect(app.shows(`id:${id} >> text:${reviewedText}`)).toBe(!props.compact);
    }
    await app.setViewport(639, 800);
    expect(app.texts()).not.toContain(reviewedText);
  });

  test("each button names its action and toggles exactly once without pressing its row", async () => {
    const app = await openUnit(unit);
    for (const { id, props } of fileReviewedButtonStates) {
      const selector = `id:${id}`;
      expect(app.accessibility(selector)).toMatchObject({
        role: "button", name: props.reviewed ? unmark : mark, pressed: String(props.reviewed), disabled: false,
      });
      await app.press(selector);
      expect(probeCount(app, `${id}:onToggle`)).toBe(1);
      expect(probeCount(app, `${id}:parentPress`)).toBe(0);
      expect(app.accessibility(selector)).toMatchObject({
        role: "button", name: props.reviewed ? mark : unmark, pressed: String(!props.reviewed),
      });
    }
  });

  test("a finger's hint goes on lifting in a file row and stays elsewhere, and neither toggles", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    for (const [state, left] of [["row", false], ["compact", true]] as const) {
      const button = `${unit}-${state}`;
      await app.dragAndHold(`id:${button}`, { x: 0 }, { hold: 650 });
      expect(app.shows(`id:${button}-tooltip`)).toBe(true);
      await app.drop();
      await app.clock?.runFor(300);
      expect({ state, shown: app.shows(`id:${button}-tooltip`) }).toEqual({ state, shown: left });
      expect(probeCount(app, `${button}:onToggle`)).toBe(0);
      await app.clock?.runFor(1700);
    }
  });

  test("mirrors the button to the right edge of the RTL frame", async () => {
    const app = await openUnit(unit);
    const frame = app.layout("id:file-reviewed-button-rtl-frame");
    const button = app.layout("id:file-reviewed-button-rtl");
    expect(frame).not.toBeNull();
    expect(button).not.toBeNull();
    expect(button && frame && button.x + button.width).toBe(frame && frame.x + frame.width);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      const selector = `id:${from}`;
      const tooltip = `${selector}-tooltip`;
      expect(app.shows(tooltip)).toBe(false);
      for (const step of steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const activated = steps.some((step) => "press" in step || ("key" in step && (step.key === "Enter" || step.key === "Space")));
      const wasReviewed = from === "file-reviewed-button-reviewed";
      expect(probeCount(app, `${from}:onToggle`)).toBe(activated ? 1 : 0);
      expect(probeCount(app, `${from}:parentPress`)).toBe(0);
      expect(app.accessibility(selector)?.pressed).toBe(String(activated !== wasReviewed));

      if (activated || id === "keyboard-dismiss") {
        await app.waitFor(tooltip, { state: "gone" });
      } else {
        expect(app.count(tooltip)).toBe(1);
        expect(app.texts()).toContain(wasReviewed ? unmark : mark);
        expect(app.texts().includes(longReviewShortcut)).toBe(id === "hover-long-shortcut");
        expect(app.texts().includes(reviewShortcut)).toBe(id === "hover-rtl");
      }
    });
  }
});
