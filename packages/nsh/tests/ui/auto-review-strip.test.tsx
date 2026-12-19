import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { autoReviewStripStates } from "../../src/ui/auto-review-strip.states";
import interactions from "../../units/auto-review-strip/interactions.json";
import reactDark from "../../units/auto-review-strip/react.dark.layout.json";
import reactLight from "../../units/auto-review-strip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "auto-review-strip";
const id = (part: string) => `id:${unit}-${part}`;
const disputedLabel = "Code review stopped: the reviewer still disagrees with a declined fix, your call";
const expectedHints = new Map([
  ["auto-review-strip-hover-open", "Open the review session"],
  ["auto-review-strip-hover-stop", "Stop the review"],
  ["auto-review-strip-hover-dismiss", "Remove this result"],
  ["auto-review-strip-hover-show", "Show the disagreement"],
  ["auto-review-strip-hover-hide", "Hide the disagreement"],
]);

describe("AutoReviewStrip", () => {
  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { clock: {} }, { case: interaction.from });
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("focus" in step && step.focus) await app.keyboard.press("tab");
        if ("key" in step && step.key === "Enter") await app.keyboard.press("enter");
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const hint = expectedHints.get(interaction.id);
      if (hint) expect(app.texts()).toContain(hint);
      switch (interaction.id) {
        case "auto-review-strip-press-expand":
        case "auto-review-strip-keyboard-expand":
          expect(app.accessibility(id("disputed-disclosure"))?.expanded).toBe(true);
          await app.press(id("disputed-disclosure"));
          expect(app.count(id("disputed-dispute"))).toBe(0);
          break;
        case "auto-review-strip-press-collapse":
          expect(app.accessibility(id("expanded-disclosure"))?.expanded).toBe(false);
          expect(app.count(id("expanded-dispute"))).toBe(0);
          break;
        case "auto-review-strip-press-open":
          expect(probeCount(app, "open:/reviews:session:auto-review-strip-review-review:chat:Review session:Review session:true")).toBe(1);
          expect(app.count(id("review"))).toBe(1);
          break;
        case "auto-review-strip-press-stop":
          expect(probeCount(app, "remove:auto-review-strip-review-session:/reviews")).toBe(1);
          expect(app.count(id("review"))).toBe(0);
          break;
        case "auto-review-strip-press-dismiss":
          expect(probeCount(app, "remove:auto-review-strip-clean-session:/reviews")).toBe(1);
          expect(app.count(id("clean"))).toBe(0);
          break;
        case "auto-review-strip-translated":
          expect(app.accessibility(id("rtl-open"))?.name).toBe("فتح");
          expect(app.accessibility(id("rtl-dismiss"))?.name).toBe("إغلاق");
          break;
      }
    });
  }

  test("each visible action has a button role and its visible label", async () => {
    const app = await openUnit(unit);
    for (const { id: stateID, run, defaultUnfolded } of autoReviewStripStates) {
      if (!run) {
        expect(app.count(`id:${stateID}-open`)).toBe(0);
        expect(app.count(`id:${stateID}-stop`)).toBe(0);
        expect(app.count(`id:${stateID}-dismiss`)).toBe(0);
        continue;
      }

      expect(app.accessibility(`id:${stateID}-open`)).toMatchObject({ role: "button", name: "Open" });
      const running = run.status === "running";
      expect(app.accessibility(`id:${stateID}-${running ? "stop" : "dismiss"}`)).toMatchObject({
        role: "button",
        name: running ? "Stop" : "Dismiss",
      });
      expect(app.count(`id:${stateID}-${running ? "dismiss" : "stop"}`)).toBe(0);
      if (run.dispute) {
        expect(app.accessibility(`id:${stateID}-disclosure`)).toMatchObject({
          role: "button",
          name: disputedLabel,
          expanded: defaultUnfolded === true,
        });
      } else {
        expect(app.count(`id:${stateID}-disclosure`)).toBe(0);
      }
    }
  });

  test("without a selected run the strip cannot dispatch actions", async () => {
    const app = await openUnit(unit, {}, { case: `${unit}-empty` });
    await expect(app.press(id("empty-open"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    await expect(app.press(id("empty-stop"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    await expect(app.press(id("empty-dismiss"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
  });

  test("Space toggles the focused disclosure and keeps it focused", async () => {
    const app = await openUnit(unit, {}, { case: `${unit}-disputed` });
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.count(id("disputed-dispute"))).toBe(1);
    await app.keyboard.press("space");
    expect(app.count(id("disputed-dispute"))).toBe(0);
  });

  test("long-pressing Stop shows its tooltip without stopping the review", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} }, { case: `${unit}-review` });
    await app.longPress(id("review-stop"));
    expect(app.shows(id("review-stop-tooltip"))).toBe(true);
    expect(probeCount(app, "remove:auto-review-strip-review-session:/reviews")).toBe(0);
    await app.clock?.runFor(1900);
    expect(app.shows(id("review-stop-tooltip"))).toBe(false);
  });

  test("a failed removal leaves the result available and reports the error", async () => {
    const app = await openUnit(unit, {}, { case: `${unit}-clean`, removeFails: "true" });
    await app.press(id("clean-dismiss"));
    await app.waitFor("text:Could not reach the server to change the code review. Try again.");
    expect(probeCount(app, "remove:auto-review-strip-clean-session:/reviews")).toBe(1);
    expect(app.shows(id("clean"))).toBe(true);
  });

  test("a long dispute scrolls within the cap and starts at the top after reopening", async () => {
    const app = await openUnit(unit, {}, { case: `${unit}-long-dispute` });
    const viewport = id("long-dispute-dispute");
    const trigger = id("long-dispute-disclosure");
    const body = autoReviewStripStates.find(({ id: stateID }) => stateID === `${unit}-long-dispute`)?.run?.dispute;
    const text = `${viewport} >> text:${body}`;
    const initial = app.layout(text);
    expect(app.layout(viewport)?.height).toBe(192);
    await app.scroll(viewport, 60);
    expect(app.layout(text)?.y).toBe((initial?.y ?? 0) - 60);
    await app.press(trigger);
    expect(app.count(viewport)).toBe(0);
    await app.press(trigger);
    expect(app.layout(text)?.y).toBe(initial?.y);
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of autoReviewStripStates) {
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
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});
