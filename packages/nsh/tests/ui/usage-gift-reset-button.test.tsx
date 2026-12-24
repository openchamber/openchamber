import { expectReactBox, matchesReactColor } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { GIFT_RESET_FIXTURE_ERROR, usageGiftResetButtonStates } from "../../src/ui/usage-gift-reset-button.states";
import interactions from "../../units/usage-gift-reset-button/interactions.json";
import reactDark from "../../units/usage-gift-reset-button/react.dark.layout.json";
import reactLight from "../../units/usage-gift-reset-button/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";

const unit = "usage-gift-reset-button";
const id = (name: string) => `id:${unit}-${name}`;
const activateFiveHour = "activate:zai-coding-plan:1:FIVE_HOUR:fixture-grant:null";
const refreshWeek = "refresh:zai-coding-plan:false:fixture-node";
const resetLabel = "إعادة تعيين الحد كهدية";
const freshReason = "لا حاجة إلى إعادة التعيين كهدية الآن";

async function fixture() {
  const app = await openUnit(unit, { clock: {} });
  await app.waitFor(id("base"));
  return app;
}

async function play(app: App, name: string) {
  const script = interactions.find((interaction) => interaction.id === `${unit}-${name}`);
  if (!script) throw new Error(`Missing interaction: ${name}`);
  for (const step of script.steps) {
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("UsageGiftResetButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(id("rtl-tooltip"));
      for (const { id: stateId, shown, tooltipOpen, pending } of usageGiftResetButtonStates) {
        const frame = react.nodes.find((node: { testID: string }) => node.testID === `${stateId}-frame`);
        expect(frame && frame.bounds.height > 0).toBe(shown);
        expect(app.count(`id:${stateId}-frame`)).toBe(shown ? 1 : 0);
        const expectedIds: string[] = [];
        if (shown) expectedIds.push(stateId, `${stateId}-trigger`, `${stateId}-${pending ? "spinner" : "gift"}`);
        if (tooltipOpen) expectedIds.push(`${stateId}-tooltip`);
        for (const expected of expectedIds) {
          expect(react.nodes.some((node: { testID: string }) => node.testID === expected)).toBe(true);
          expect(app.count(`id:${expected}`)).toBe(1);
        }
        if (!shown) {
          expect(react.nodes.some((node: { testID: string }) => node.testID === stateId)).toBe(false);
          expect(app.count(`id:${stateId}`)).toBe(0);
        }
      }
      expectReferenceBoxes(app, react);
      const texts = app.texts().join("");
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
      await play(app, "hovered");
      await app.hover(id("base"));
      const expectedHover = referenceState(react, `${unit}-base`, "hover");
      expect(expectedHover).not.toBeNull();
      await app.waitUntil(() => matchesReactColor(app.viewStyle(id("base"))?.backgroundColor, expectedHover));
      expectReactBox({ id: `${unit}-base`, hover: app.viewStyle(id("base"))?.backgroundColor ?? null }, { id: `${unit}-base`, hover: expectedHover });
    });
  }

  test("all gift controls have their translated button name and disabled state", async () => {
    const app = await fixture();
    for (const state of usageGiftResetButtonStates.filter((entry) => entry.shown)) {
      expect(app.accessibility(`id:${state.id}`)).toMatchObject({
        role: "button",
        name: state.fresh ? `${resetLabel}. ${freshReason}` : resetLabel,
        disabled: state.fresh || state.pending,
      });
    }
    for (const state of ["pending", "fresh", "rtl"]) {
      await expect(app.press(id(state))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(probeCount(app, "activate:zai-coding-plan:4:FIVE_HOUR:fixture-grant:fixture-node")).toBe(0);
    expect(probeCount(app, "activate:zai-coding-plan:5:FIVE_HOUR:fixture-grant:fixture-node")).toBe(0);
    expect(probeCount(app, "activate:zai-coding-plan:9:FIVE_HOUR:fixture-grant:fixture-node")).toBe(0);
  });

  test("hover explains a fresh limit and opens the date at narrow widths", async () => {
    const app = await fixture();
    await play(app, "disabled-hovered");
    expect(app.texts()).toContain(freshReason);
    expect(app.enabled(id("fresh"))).toBe(false);
    await play(app, "narrow-hovered");
    expect(app.texts().some((line) => line.includes("إعادة تعيين الحد كهدية متاحة حتى"))).toBe(true);
    await app.waitFor(id("fresh-tooltip"), { state: "gone" });
  });

  test("Tab opens the tooltip; Escape closes it without taking focus off the button", async () => {
    const app = await fixture();
    await play(app, "dismissed");
    await app.waitFor(id("base-tooltip"), { state: "gone" });
    expect(probeCount(app, activateFiveHour)).toBe(0);
    await app.keyboard.press("enter");
    await app.waitFor(id("base-spinner"));
    expect(probeCount(app, activateFiveHour)).toBe(1);
  });

  test("the keyboard skips fresh or pending controls when tabbing to the weekly reset", async () => {
    const app = await fixture();
    await play(app, "focused");
    await app.keyboard.press("tab");
    await app.waitFor(id("success-tooltip"));
    await app.waitFor(id("base-tooltip"), { state: "gone" });
    expect(probeCount(app, refreshWeek)).toBe(0);
  });

  for (const action of ["press", "enter", "space"] as const) {
    test(`${action} submits the five-hour gift once and blocks a second press while in flight`, async () => {
      const app = await fixture();
      await play(app, action);
      await app.waitUntil(() => probeCount(app, activateFiveHour) === 1);
      expect(app.enabled(id("base"))).toBe(false);
      await expect(app.press(id("base"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.shows(id("base-gift"))).toBe(false);
      expect(probeCount(app, activateFiveHour)).toBe(1);
      expect(probeCount(app, "refresh:zai-coding-plan:false:null")).toBe(0);
    });
  }

  test("success activates the weekly gift, restores the button, and refreshes the same provider and machine", async () => {
    const app = await fixture();
    await play(app, "succeeded");
    await app.waitUntil(() => probeCount(app, refreshWeek) === 1);
    expect(probeCount(app, "activate:zai-coding-plan:6:WEEK:undefined:fixture-node")).toBe(1);
    expect(app.texts()).toContain("تم تفعيل إعادة تعيين الحد كهدية");
    expect(app.enabled(id("success"))).toBe(true);
    expect(app.shows(id("success-gift"))).toBe(true);
  });

  test("failure displays the provider error, restores the button, and does not refresh", async () => {
    const app = await fixture();
    await play(app, "failed");
    expect(probeCount(app, "activate:zai-coding-plan:7:FIVE_HOUR:fixture-grant:fixture-node")).toBe(1);
    expect(probeCount(app, refreshWeek)).toBe(0);
    expect(app.texts()).toContain("تعذّر تفعيل إعادة تعيين الحد كهدية");
    expect(app.texts()).toContain(GIFT_RESET_FIXTURE_ERROR);
    expect(app.enabled(id("error"))).toBe(true);
    expect(app.shows(id("error-gift"))).toBe(true);
  });

  test("a touch hold opens the hint without redeeming the gift and closes it after release", async () => {
    const app = await fixture();
    if (!headless(app)) return;
    await app.touch([{ id: 1, actions: [{ type: "down", target: id("base") }, { type: "pause", duration: 610 }] }]);
    await app.waitFor(id("base-tooltip"));
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    expect(app.shows(id("base-tooltip"))).toBe(true);
    await app.waitFor(id("base-tooltip"), { state: "gone" });
    expect(probeCount(app, activateFiveHour)).toBe(0);
  });
});
