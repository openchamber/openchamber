import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sessionCostSettingsInteractionStates, sessionCostSettingsStates } from "../../src/ui/session-cost-settings.states";
import reactDark from "../../units/session-cost-settings/react.dark.layout.json";
import reactLight from "../../units/session-cost-settings/react.light.layout.json";
import { infoHintID } from "../helpers/info-hint";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "session-cost-settings";
const base = `${unit}-base`;
const enabled = `${unit}-enabled`;
const mobile = `${unit}-mobile`;
const toggleName = "Warn when a session gets expensive";
const orderError = "Yellow must be lower than red. The last amounts that fit are kept until it is.";
const hint = "The cost in Work status turns yellow, then red, once a session and its subagents pass these amounts. While a session runs, a notice appears the moment it passes one. The amounts are what OpenCode reports, which a subscription may not bill.";

function selector(state: string, part: string) {
  return `id:${state}-${part}`;
}

async function play(name: string) {
  const interaction = sessionCostSettingsInteractionStates.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown session cost interaction: ${name}`);
  const app = await openUnit(interaction.from, { platform: "linux", clock: {} });
  await app.waitFor(selector(interaction.from, "frame"));
  for (const step of interaction.steps) {
    if ("press" in step && step.press !== undefined) await app.press(`id:${infoHintID(step.press)}`);
    else if ("hover" in step && step.hover !== undefined) await app.hover(`id:${infoHintID(step.hover)}`);
    else if ("type" in step && step.type !== undefined) await app.type(`id:${step.type}`, step.text);
    else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${infoHintID(step.waitFor)}`);
  }
  return app;
}

function expectPair(app: App, state: string, warn: string, critical: string) {
  expect(app.value(selector(state, "warn-field"))).toBe(warn);
  expect(app.value(selector(state, "critical-field"))).toBe(critical);
}

describe("SessionCostSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's default height, fill and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      expect(app.count(`id:${base}`)).toBe(1);
      for (const part of ["frame", "enabled", "warn-row", "warn", "critical-row", "critical"]) {
        expect(react.nodes.some((node: { testID: string }) => node.testID === `${base}-${part}`)).toBe(true);
      }
      expectHeightsAndFills(app, {
        nodes: react.nodes.map((node: { testID: string }) => ({ ...node, testID: infoHintID(node.testID) })),
      });
      for (const node of react.nodes) {
        if (node.text) expect(app.texts()).toContain(node.text);
      }
    });
  }

  for (const state of sessionCostSettingsStates) {
    test(`draws the configured values in ${state.id}`, async () => {
      const app = await openUnit(state.id);
      await app.waitFor(selector(state.id, "frame"));
      expect(app.layout(selector(state.id, "frame"))?.width).toBe(state.width);
      expect(app.count(`id:${state.id}`)).toBe(1);
      const settings = "settings" in state ? state.settings : undefined;
      const warn = String(settings?.sessionCostWarnThreshold ?? 5);
      const critical = String(settings?.sessionCostCriticalThreshold ?? 20);
      const checked = settings?.sessionCostAlertsEnabled ?? false;
      expect(app.accessibility(selector(state.id, "enabled-checkbox"))?.checked).toBe(String(checked));
      if ("isMobile" in state && state.isMobile) {
        expect(app.count(selector(state.id, "warn-field"))).toBe(0);
        expect(app.texts()).toContain(warn);
        expect(app.texts()).toContain(critical);
        expect(app.enabled(selector(state.id, "critical-increase"))).toBe(checked);
      } else {
        expectPair(app, state.id, warn, critical);
      }
      if (state.direction === "rtl") {
        expect(app.texts()).toContain("تكلفة الجلسة");
        const decrease = app.layout(selector(state.id, "warn-decrease"));
        const increase = app.layout(selector(state.id, "warn-increase"));
        expect(decrease?.x ?? 0).toBeGreaterThan(increase?.x ?? 0);
      }
    });
  }

  test("names the row, checkbox, hint button, fields and step buttons", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(selector(base, "enabled"))).toMatchObject({ role: "button", name: toggleName, pressed: "false" });
    expect(app.accessibility(selector(base, "enabled-checkbox"))).toMatchObject({ role: "checkbox", name: toggleName, checked: "false" });
    expect(app.accessibility(selector(base, "enabled-info-trigger"))).toMatchObject({ role: "button", name: "More information" });
    for (const [kind, color] of [["warn", "yellow"], ["critical", "red"]] as const) {
      const field = selector(base, `${kind}-field`);
      expect(app.accessibility(field)).toMatchObject({ name: `Session cost that turns ${color}, in US dollars`, disabled: true });
      expect(app.enabled(field)).toBe(false);
      for (const [step, name] of [["decrease", "Decrease value"], ["increase", "Increase value"]] as const) {
        expect(app.accessibility(selector(base, `${kind}-${step}`))).toMatchObject({ role: "button", name, disabled: true });
      }
    }
  });

  test("disabled fields and steps keep the last values and make no writes", async () => {
    const app = await openUnit(unit);
    for (const kind of ["warn", "critical"]) {
      await expect(app.type(selector(base, `${kind}-field`), "9")).rejects.toThrow();
      for (const step of ["increase", "decrease"]) {
        await expect(app.press(selector(base, `${kind}-${step}`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      }
    }
    expectPair(app, base, "5", "20");
    expect(probeCount(app, "save")).toBe(0);
  });

  for (const action of ["row", "checkbox"]) {
    test(`clicking the ${action} enables both thresholds with one write`, async () => {
      const app = await play(`enabled-by-${action}`);
      expect(app.enabled(selector(base, "warn-field"))).toBe(true);
      expect(app.enabled(selector(base, "critical-field"))).toBe(true);
      expect(probeCount(app, "enabled:true")).toBe(1);
      expect(probeCount(app, "save")).toBe(1);
    });
  }

  test("Enter toggles the focused row and Space toggles the focused checkbox", async () => {
    const app = await play("keyboard-toggle");
    expect(app.accessibility(selector(base, "enabled-checkbox"))?.checked).toBe("false");
    expect(probeCount(app, "enabled:true")).toBe(1);
    expect(probeCount(app, "enabled:false")).toBe(1);
    expect(probeCount(app, "save")).toBe(2);
  });

  test("Enter activates a step reached by Tab", async () => {
    const app = await play("keyboard-step");
    expectPair(app, enabled, "18", "20");
    expect(probeCount(app, "pair:18:20")).toBe(1);
    expect(probeCount(app, "save")).toBe(1);
  });

  test("decrease is unavailable at the minimum while increase still works", async () => {
    const minimum = `${unit}-minimum`;
    const app = await openUnit(minimum);
    await expect(app.press(selector(minimum, "warn-decrease"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "save")).toBe(0);
    await app.press(selector(minimum, "warn-increase"));
    expectPair(app, minimum, "2", "20");
    expect(probeCount(app, "pair:2:20")).toBe(1);
    expect(probeCount(app, "save")).toBe(1);
  });

  for (const [state, expectedAlert] of [["invalid", true], ["invalid-hidden", false], ["invalid-restored", true]] as const) {
    test(`preserves the unsaved pair in the ${state} state`, async () => {
      const app = await play(state);
      expectPair(app, enabled, "20", "20");
      expect(app.shows(selector(enabled, "error"))).toBe(expectedAlert);
      if (expectedAlert) {
        expect(app.accessibility(selector(enabled, "error"))?.role).toBe("alert");
        expect(app.texts()).toContain(orderError);
      }
      expect(probeCount(app, "pair:20:20")).toBe(0);
      expect(probeCount(app, "save")).toBe(state === "invalid" ? 0 : state === "invalid-hidden" ? 1 : 2);
    });
  }

  test("fixing the order from either field saves the pair together once", async () => {
    const app = await play("repaired");
    expectPair(app, enabled, "19", "20");
    expect(app.shows(selector(enabled, "error"))).toBe(false);
    expect(probeCount(app, "pair:20:21")).toBe(1);
    expect(probeCount(app, "pair:19:20")).toBe(1);
    expect(probeCount(app, "save")).toBe(2);
  });

  test("typing shows the decimal draft before any save", async () => {
    const app = await play("typing");
    expectPair(app, enabled, "19", "20.5");
    expect(probeCount(app, "save")).toBe(0);
  });

  for (const action of ["enter", "blur"]) {
    test(`${action} commits the full decimal pair exactly once`, async () => {
      const app = await play(`${action}-commit`);
      expectPair(app, enabled, "19", "20.5");
      expect(probeCount(app, "pair:19:20.5")).toBe(1);
      expect(probeCount(app, "save")).toBe(1);
      if (action === "enter") {
        await app.keyboard.press("tab");
        expect(probeCount(app, "save")).toBe(1);
      }
    });
  }

  test("an empty or nonnumeric draft restores the saved value", async () => {
    const app = await openUnit(enabled);
    const field = selector(enabled, "warn-field");
    await app.clear(field);
    await app.submit(field);
    expect(app.value(field)).toBe("19");
    await app.type(field, "x");
    await app.keyboard.press("tab");
    expect(app.value(field)).toBe("19");
    expect(probeCount(app, "save")).toBe(0);
  });

  test("hover highlights a step without changing the amount", async () => {
    const app = await play("hover-step");
    const step = selector(enabled, "warn-decrease");
    await app.waitUntil(() => Boolean(app.viewStyle(step)?.backgroundColor));
    expectPair(app, enabled, "19", "20");
    expect(probeCount(app, "save")).toBe(0);
  });

  test("hover displays the full translated hint", async () => {
    const app = await play("translated-hint");
    expect(app.texts()).toContain("تتحول التكلفة في حالة العمل إلى الأصفر ثم الأحمر عندما تتجاوز الجلسة مع وكلائها الفرعيين هذه المبالغ. أثناء تشغيل الجلسة، يظهر إشعار لحظة تجاوزها أحد المبالغ. المبالغ هي ما يبلّغ عنه OpenCode، وقد لا يحتسبها الاشتراك.");
    expect(probeCount(app, "save")).toBe(0);
  });

  test("the hint opens on keyboard focus and Escape dismisses it without toggling alerts", async () => {
    const focused = await play("focused-hint");
    expect(focused.texts()).toContain(hint);
    expect(probeCount(focused, "save")).toBe(0);
    const dismissed = await play("dismissed-hint");
    await dismissed.waitFor(selector(base, "enabled-info-popup"), { state: "gone" });
    expect(probeCount(dismissed, "save")).toBe(0);
  });

  test("a mobile press opens the hint and a press outside dismisses it", async () => {
    const tapped = await play("tapped-hint");
    expect(tapped.texts()).toContain(hint);
    expect(probeCount(tapped, "save")).toBe(0);
    const outside = await play("outside-hint");
    await outside.waitFor(selector(mobile, "enabled-info-popup"), { state: "gone" });
    expect(probeCount(outside, "pair:19:21")).toBe(1);
    expect(probeCount(outside, "save")).toBe(1);
  });

  test("the mobile step saves once and shows the new read-only amount", async () => {
    const app = await play("mobile-step");
    expect(app.texts()).toContain("18");
    expect(app.count(selector(mobile, "warn-field"))).toBe(0);
    expect(probeCount(app, "pair:18:20")).toBe(1);
    expect(probeCount(app, "save")).toBe(1);
  });
});
