import { describe, expect, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { assistantCopyButtonIds } from "../../src/ui/assistant-copy-button.states";
import absentDark from "../../units/assistant-copy-button/react.absent-text.dark.layout.json";
import absentLight from "../../units/assistant-copy-button/react.absent-text.light.layout.json";
import focusDark from "../../units/assistant-copy-button/react.focus.dark.layout.json";
import focusLight from "../../units/assistant-copy-button/react.focus.light.layout.json";
import hoverDark from "../../units/assistant-copy-button/react.hover.dark.layout.json";
import hoverLight from "../../units/assistant-copy-button/react.hover.light.layout.json";
import idleDark from "../../units/assistant-copy-button/react.dark.layout.json";
import idleLight from "../../units/assistant-copy-button/react.light.layout.json";
import successDark from "../../units/assistant-copy-button/react.success.dark.layout.json";
import successLight from "../../units/assistant-copy-button/react.success.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "assistant-copy-button";
const away = "id:assistant-copy-away";
const fixture = "id:fixture";
const copyLabel = "Copy message text";
const tooltipLabel = "Copy answer";

async function openCopy(state: string, options: Omit<OpenOptions, "host"> = {}) {
  const id = `assistant-copy-${state}`;
  const ids = assistantCopyButtonIds(id);
  const app = await openUnit(unit, { platform: "linux", clock: {}, ...options }, { state: id });
  return { app, button: `id:${ids.button}`, icon: `id:${ids.icon}`, tooltip: `id:${ids.tooltip}` };
}

function expectBounds(app: App, reference: ReferenceDump & { root: { width: number; height: number } }) {
  expect(app.layout(fixture)).toMatchObject({ x: 0, y: 0, width: reference.root.width, height: reference.root.height });
  expectReferenceBoxes(app, reference);
  for (const { testID, bounds } of reference.nodes) {
    const layout = app.layout(`id:${testID}`);
    expect(layout?.y).toBe(bounds.y);
    if (testID.endsWith("-tooltip")) {
      expect(Math.abs((layout!.x + layout!.width / 2) - (bounds.x + bounds.width / 2))).toBeLessThanOrEqual(1);
    } else {
      expect(layout).toMatchObject(bounds);
    }
  }
}

function expectReveal(app: App, expected: boolean) {
  expect(probeCount(app, "copy-hidden") - probeCount(app, "copy-visible")).toBe(expected ? 0 : 1);
}

describe("AssistantCopyButton", () => {
  for (const [colorScheme, idle, absent, hover, focus, success] of [
    ["light", idleLight, absentLight, hoverLight, focusLight, successLight],
    ["dark", idleDark, absentDark, hoverDark, focusDark, successDark],
  ] as const) {
    test(`idle and absent text keep the frozen button and icon bounds (${colorScheme})`, async () => {
      const ready = await openCopy("idle", { colorScheme });
      expectBounds(ready.app, idle);
      expect(ready.app.accessibility(ready.button)).toMatchObject({ role: "button", name: copyLabel });
      expect(ready.app.shows(ready.tooltip)).toBe(false);

      const { app, button, tooltip } = await openCopy("absent-text", { colorScheme });
      expectBounds(app, absent);
      expect(app.accessibility(button)).toBeNull();
      expect(app.enabled(button)).toBe(false);
      await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      await app.hover(button);
      await app.wait(600);
      expect(app.shows(tooltip)).toBe(false);
      expect(probeCount(app, "copy-message")).toBe(0);
    });

    test(`a keyboard copy dismisses the tooltip and keeps the focused bounds (${colorScheme})`, async () => {
      const { app, tooltip } = await openCopy("success", { colorScheme });
      await app.keyboard.press("tab");
      await app.wait(300);
      expect(app.shows(tooltip)).toBe(true);
      await app.keyboard.press("return");
      await app.wait(300);
      expect(app.shows(tooltip)).toBe(false);
      expect(probeCount(app, "copy-message")).toBe(1);
      expectBounds(app, success);
    });

    test(`hover, focus and blur drive the real tooltip (${colorScheme})`, async () => {
      const mouse = await openCopy("hover", { colorScheme });
      await mouse.app.hover(mouse.button);
      await mouse.app.wait(200);
      expect(mouse.app.shows(mouse.tooltip)).toBe(false);
      await mouse.app.wait(400);
      expectBounds(mouse.app, hover);
      expect(mouse.app.texts()).toContain(tooltipLabel);
      await mouse.app.hover(away);
      await mouse.app.wait(300);
      expect(mouse.app.shows(mouse.tooltip)).toBe(false);
      expectReveal(mouse.app, false);

      const { app, button, tooltip } = await openCopy("focus", { colorScheme });
      await app.keyboard.press("tab");
      await app.wait(300);
      expectBounds(app, focus);
      expect(app.texts()).toContain(tooltipLabel);
      expectReveal(app, true);
      await app.keyboard.press("tab");
      await app.wait(300);
      expect(app.shows(tooltip)).toBe(false);
      expect(app.viewStyle(button)?.backgroundColor ?? null).toBeNull();
      expectReveal(app, false);
      expect(probeCount(app, "copy-message")).toBe(0);
    });
  }

  test("true shows feedback through two seconds while false leaves the button unchanged", async () => {
    const { app, button, tooltip } = await openCopy("feedback-timeout");
    await app.press(button);
    expect(probeCount(app, "copy-message")).toBe(1);
    expectReveal(app, true);
    expect(app.shows(tooltip)).toBe(false);
    await app.wait(1900);
    expectReveal(app, true);
    await app.wait(100);
    expectReveal(app, false);

    const failed = await openCopy("false");
    await failed.app.press(failed.button);
    expect(probeCount(failed.app, "copy-message")).toBe(1);
    expect(probeCount(failed.app, "copy-visible")).toBe(0);
    expectReveal(failed.app, false);
  });

  test("a held touch opens the tooltip, releasing does not copy, and a tap shows copy feedback", async () => {
    const { app, button, tooltip } = await openCopy("touch-tooltip", { platform: "ios" });
    await app.dragAndHold(button, { x: 0 }, { hold: 650 });
    await app.wait(1800);
    expect(app.shows(tooltip)).toBe(true);
    expect(app.texts()).toContain(tooltipLabel);
    expectReveal(app, false);
    await app.drop();
    await app.wait(1000);
    expect(app.shows(tooltip)).toBe(true);
    expect(probeCount(app, "copy-message")).toBe(0);
    await app.wait(900);
    expect(app.shows(tooltip)).toBe(false);

    await app.press(button);
    expect(probeCount(app, "copy-message")).toBe(1);
    expectReveal(app, true);
    expect(app.shows(tooltip)).toBe(false);
    await app.wait(1900);
    expectReveal(app, true);
    await app.wait(100);
    expectReveal(app, false);
  });

  test("clearing text and unmounting each discard active feedback on the same fixture", async () => {
    const { app, button, icon, tooltip } = await openCopy("text-cleared", { platform: "ios" });
    await app.press(button);
    expectReveal(app, true);
    await app.host.send("assistant-copy.phase", "no-text");
    expectReveal(app, false);
    expect(app.enabled(button)).toBe(false);
    expect(app.viewStyle(icon)?.effectiveOpacity).toBe(0.5);
    await app.host.send("assistant-copy.phase", "ready");
    expect(app.enabled(button)).toBe(true);
    expectReveal(app, false);

    await app.press(button);
    expectReveal(app, true);
    await app.host.send("assistant-copy.phase", "unmounted");
    expect(app.shows(button)).toBe(false);
    expect(app.shows(tooltip)).toBe(false);
    await app.wait(1000);
    await app.host.send("assistant-copy.phase", "ready");
    expect(app.enabled(button)).toBe(true);
    expect(probeCount(app, "copy-visible")).toBe(2);
    expect(probeCount(app, "copy-hidden")).toBe(3);

    await app.press(button);
    expect(probeCount(app, "copy-message")).toBe(3);
    await app.wait(1900);
    expect(probeCount(app, "copy-hidden")).toBe(3);
    await app.wait(100);
    expect(probeCount(app, "copy-hidden")).toBe(4);
  });
});
