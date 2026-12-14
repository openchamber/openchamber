import { describe, expect, test } from "nsh/test";

import { LONG_SEND_LABEL } from "../../src/ui/composer-action-buttons.states";
import interactions from "../../units/composer-action-buttons/interactions.json";
import reactDark from "../../units/composer-action-buttons/react.dark.layout.json";
import reactLight from "../../units/composer-action-buttons/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const UNIT = "composer-action-buttons";
const SEND = "Send message";
const QUEUE = "Queue message";
const STOP = "Stop generating";
const RECONNECT_SEND = "أعد الاتصال لإرسال الرسالة";
const RECONNECT_STOP = "أعد الاتصال لإيقاف التنفيذ";
const id = (name: string) => `id:${UNIT}-${name}`;

const controlCases = [
  ["send", SEND, null, "arrow-up"],
  ["empty", SEND, null, "arrow-up", true],
  ["no-session", SEND, null, "arrow-up", true],
  ["draft", SEND, null, "arrow-up"],
  ["queue", QUEUE, null, "time"],
  ["arrow-follow-up", QUEUE, null, "arrow-up"],
  ["stop", null, STOP, "stop-icon"],
  ["paired", QUEUE, STOP, "time"],
  ["queue-no-session", QUEUE, null, "time", true],
  ["small-send", SEND, null, "arrow-up"],
  ["small-queue", QUEUE, null, "time"],
  ["small-stop", null, STOP, "stop-icon"],
  ["phone-send", SEND, null, "arrow-up"],
  ["phone-empty", SEND, null, "arrow-up", true],
  ["phone-stop", null, STOP, "stop-icon"],
  ["phone-queue", QUEUE, STOP, "time"],
  ["rtl", QUEUE, STOP, "time"],
  ["long", LONG_SEND_LABEL, null, "arrow-up"],
] as const;

describe("ComposerActionButtons", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`controls have React's height, fill, opacity, and text in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      expectReferenceBoxes(app, reference);
      for (const node of reference.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("Send, Queue and Stop keep one desktop disc slot across both footer icon sizes", async () => {
    const app = await openUnit(UNIT);
    for (const state of ["send-send", "queue-send", "stop-stop", "small-send-send", "small-queue-send", "small-stop-stop"]) {
      expect(app.layout(id(state))).toMatchObject({ width: 28, height: 28 });
      expect(app.layout(id(`${state}-disc`))).toMatchObject({ width: 28, height: 28 });
    }
    const ready = app.viewStyle(id("send-send-disc"));
    const quiet = app.viewStyle(id("empty-send-disc"));
    expect(ready?.backgroundColor).not.toBe(quiet?.backgroundColor);
    expect(quiet?.backgroundColor).toBe(app.viewStyle(id("stop-stop-disc"))?.backgroundColor);
    expect(quiet?.effectiveOpacity).toBe(1);
    for (const state of ["phone-send-send", "phone-stop-stop", "phone-queue-send"]) {
      const slot = app.layout(id(state));
      const disc = app.layout(id(`${state}-disc`));
      if (!slot || !disc) throw new Error(`Missing phone action ${state}`);
      expect(slot).toMatchObject({ width: 32, height: 32 });
      expect(disc).toMatchObject({ width: 28, height: 28, x: slot.x + 4, y: slot.y + 2 });
    }
  });

  test("each accessible control calls only its own handler once when enabled", async () => {
    const app = await openUnit(UNIT);
    for (const [state, send, stop, icon, disabled = false] of controlCases) {
      expect(app.shows(id(`${state}-${icon}`))).toBe(true);
      for (const [action, label, handler] of [["send", send, "onPrimaryAction"], ["stop", stop, "onAbort"]] as const) {
        const selector = id(`${state}-${action}`);
        if (label === null) {
          expect(app.shows(selector)).toBe(false);
          continue;
        }
        const unavailable = action === "send" && disabled;
        expect(app.accessibility(selector)).toMatchObject({ role: "button", label, disabled: unavailable });
        if (unavailable) {
          await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        } else {
          await app.press(selector);
        }
        expect(probeCount(app, `${UNIT}-${state}:${handler}`)).toBe(unavailable ? 0 : 1);
      }
      if (stop && send) expect(app.shows(id(`${state}-stop-disc`))).toBe(false);
      if (!stop) expect(probeCount(app, `${UNIT}-${state}:onAbort`)).toBe(0);
      if (!send) expect(probeCount(app, `${UNIT}-${state}:onPrimaryAction`)).toBe(0);
    }
  });

  test("Steer keeps the arrow and can show a Send hint", async () => {
    const app = await openUnit(`${UNIT}-steer`);
    await app.waitFor(id("steer-open-send-tooltip"));
    expect(app.texts()).toContain(SEND);
    expect(app.shows(id("steer-arrow-up"))).toBe(true);
    expect(app.shows(id("steer-stop"))).toBe(false);
    for (const state of ["steer", "steer-open"]) {
      expect(app.accessibility(id(`${state}-send`))).toMatchObject({ role: "button", label: SEND, disabled: false });
      await app.press(id(`${state}-send`));
      expect(probeCount(app, `${UNIT}-${state}:onPrimaryAction`)).toBe(1);
      expect(probeCount(app, `${UNIT}-${state}:onAbort`)).toBe(0);
    }
    expect(app.accessibility(id("steer-open-stop"))).toMatchObject({ role: "button", label: STOP, disabled: false });
    await app.press(id("steer-open-stop"));
    expect(probeCount(app, `${UNIT}-steer-open:onAbort`)).toBe(1);
  });

  test("offline controls give their translated reason and refuse both actions", async () => {
    const app = await openUnit(`${UNIT}-offline`);
    await app.waitFor(id("offline-send-reason"));
    for (const text of [RECONNECT_SEND, RECONNECT_STOP]) expect(app.texts()).toContain(text);
    for (const [state, action, label] of [
      ["offline-send", "send", RECONNECT_SEND],
      ["offline-stop", "stop", RECONNECT_STOP],
      ["offline-pair", "stop", RECONNECT_STOP],
      ["offline-pair", "send", RECONNECT_SEND],
      ["offline-phone-pair", "stop", RECONNECT_STOP],
      ["offline-phone-pair", "send", RECONNECT_SEND],
    ] as const) {
      const selector = id(`${state}-${action}`);
      expect(app.accessibility(selector)).toMatchObject({ role: "button", label, disabled: true });
      await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${UNIT}-${state}:onPrimaryAction`)).toBe(0);
      expect(probeCount(app, `${UNIT}-${state}:onAbort`)).toBe(0);
    }
    expect(app.shows(id("offline-pair-arrow-up"))).toBe(true);
    expect(app.shows(id("offline-pair-time"))).toBe(false);
  });

  test("VS Code keeps the footer's smaller controls", async () => {
    const app = await openUnit(`${UNIT}-vscode`);
    for (const [action, label, handler] of [["send", QUEUE, "onPrimaryAction"], ["stop", STOP, "onAbort"]] as const) {
      const selector = id(`vscode-${action}`);
      expect(app.layout(selector)).toMatchObject({ width: 20, height: 20 });
      expect(app.accessibility(selector)).toMatchObject({ role: "button", label, disabled: false });
      await app.press(selector);
      expect(probeCount(app, `${UNIT}-vscode:${handler}`)).toBe(1);
    }
    expect(app.layout(id("vscode-time"))).toMatchObject({ width: 14, height: 14 });
    expect(app.layout(id("vscode-stop-icon"))).toMatchObject({ width: 14, height: 14 });
  });

  for (const { id: scenario, from, steps } of interactions) {
    test(scenario, async () => {
      const app = await openUnit(UNIT, { clock: {} });
      expect(app.shows(`id:${from}`)).toBe(true);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          if (step.waitFor === `${UNIT}-queue-send-tooltip`) {
            for (const text of [QUEUE, STOP, "Esc Esc"]) expect(app.texts()).toContain(text);
          }
          if (step.waitFor === `${UNIT}-stop-stop-tooltip`) {
            for (const text of [STOP, "Esc Esc"]) expect(app.texts()).toContain(text);
          }
        }
      }
      if (scenario.endsWith("disabled-hover")) expect(app.texts()).toContain(SEND);
      if (scenario.endsWith("long-hover")) expect(app.texts()).toContain(LONG_SEND_LABEL);
      if (scenario.endsWith("bare-stop-hover")) {
        expect(app.texts()).toContain(STOP);
        expect(app.texts()).not.toContain("Esc Esc");
      }
      if (scenario === `${UNIT}-queue-hover`) {
        await app.waitUntil(() => !app.shows(id("queue-send-tooltip")));
        expect(probeCount(app, `${from}:onAbort`)).toBe(0);
      }
      if (scenario === `${UNIT}-stop-hover`) {
        await app.waitUntil(() => !app.shows(id("stop-stop-tooltip")));
        expect(probeCount(app, `${from}:onAbort`)).toBe(0);
      }
      if (scenario.endsWith("keyboard-dismiss")) {
        await app.waitUntil(() => !app.shows(id("send-send-tooltip")));
        expect(probeCount(app, `${from}:onAbort`)).toBe(0);
      }
      if (scenario.endsWith("keyboard-send")) expect(probeCount(app, `${from}:onPrimaryAction`)).toBe(1);
      if (scenario.endsWith("pointer-stop")) expect(probeCount(app, `${from}:onAbort`)).toBe(1);
    });
  }

  test("a long press on phone Stop gives a temporary hint without stopping", async () => {
    const app = await openUnit(UNIT, { platform: "ios", clock: {} });
    await app.longPress(id("phone-stop-stop"));
    await app.waitFor(id("phone-stop-stop-tooltip"));
    expect(app.texts()).toContain(STOP);
    expect(probeCount(app, `${UNIT}-phone-stop:onAbort`)).toBe(0);
    await app.waitUntil(() => !app.shows(id("phone-stop-stop-tooltip")));
    await app.press(id("phone-stop-stop"));
    expect(probeCount(app, `${UNIT}-phone-stop:onAbort`)).toBe(1);
  });
});
