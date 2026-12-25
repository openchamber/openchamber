import { describe, expect, test } from "nsh/test";

import { SESSION_WARMING_FIELD_ID } from "../../src/ui/session-warming-mode-field.states";
import reactDark from "../../units/session-warming-mode-field/react.dark.layout.json";
import reactLight from "../../units/session-warming-mode-field/react.light.layout.json";
import { withoutTriggerSheen } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const duration = `id:${SESSION_WARMING_FIELD_ID}-duration`;

describe("SessionWarmingModeField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark, (id) => id.endsWith("-duration"))]] as const) {
    test(`every part has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-warming-mode-field", { colorScheme: scheme });
      expect(react.nodes.some((node: { testID: string }) => node.testID === `${SESSION_WARMING_FIELD_ID}-frame`)).toBe(true);
      expect(app.layout(`id:${SESSION_WARMING_FIELD_ID}-frame`)?.width).toBe(720);
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-warming-mode-field");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("with warming off the duration is disabled", async () => {
    const app = await openUnit("session-warming-mode-field");
    await app.waitUntil(() => app.enabled("label:Chosen sessions"));
    expect(app.enabled(duration)).toBe(false);
    expect(app.accessibility(duration)?.role).toBe("combobox");
    expect(app.accessibility(duration)?.label).toBe("How long a session stays warm after a reply");
    expect(app.accessibility("label:Chosen sessions")?.role).toBe("button");
  });

  test("choosing per session saves the mode once and enables the duration", async () => {
    const app = await openUnit("session-warming-mode-field");
    await app.waitUntil(() => app.enabled("label:Chosen sessions"));
    await app.press("label:Chosen sessions");
    await app.waitUntil(() => app.enabled(duration));
    expect(probeCount(app, "setMode:session")).toBe(1);
  });

  test("a new duration is saved for the current scope", async () => {
    const app = await openUnit("session-warming-mode-field");
    await app.waitUntil(() => app.enabled("label:Chosen sessions"));
    await app.press("label:Chosen sessions");
    await app.waitUntil(() => app.enabled(duration));
    await app.press(duration);
    await app.press(`id:${SESSION_WARMING_FIELD_ID}-duration-item-120`);
    expect(probeCount(app, "setMinutes:session:120")).toBe(1);
    expect(app.texts()).toContain("2 hours");
  });

  for (const state of ["loading", "reading", "read-error"]) {
    test(`${state} keeps the chips and duration disabled`, async () => {
      const app = await openUnit(`${SESSION_WARMING_FIELD_ID}-${state}`);
      for (const label of ["Off", "All sessions", "Chosen sessions"]) {
        expect(app.accessibility(`label:${label}`)?.disabled).toBe(true);
      }
      expect(app.enabled(duration)).toBe(false);
      expect(probeCount(app, "setMode:off")).toBe(0);
    });
  }

  test("unavailable per-session settings still allow turning global warming off", async () => {
    const app = await openUnit(`${SESSION_WARMING_FIELD_ID}-unavailable`);
    await app.waitUntil(() => app.enabled("label:Off"));
    expect(app.accessibility("label:All sessions")?.pressed).toBe("true");
    expect(app.accessibility("label:Chosen sessions")?.disabled).toBe(true);
    expect(app.enabled(duration)).toBe(false);
    await app.press("label:Off");
    expect(probeCount(app, "setMode:off")).toBe(1);
  });

  test("an unsupported global duration shows the placeholder; a picked value saves in global scope", async () => {
    const app = await openUnit(`${SESSION_WARMING_FIELD_ID}-placeholder`);
    await app.waitUntil(() => app.enabled(duration));
    expect(app.texts()).toContain("Keep warm for");
    await app.press(duration);
    await app.press(`id:${SESSION_WARMING_FIELD_ID}-duration-item-180`);
    expect(probeCount(app, "setMinutes:all:180")).toBe(1);
    expect(app.texts()).toContain("3 hours");
  });

  test("the enabled choices and select can be reached by keyboard", async () => {
    const app = await openUnit(`${SESSION_WARMING_FIELD_ID}-session`);
    if (headless(app)) return;
    await app.waitUntil(() => app.enabled(duration));
    // The row's info button is the first stop; the mode chips precede the select.
    for (let index = 0; index < 5; index += 1) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(`id:${SESSION_WARMING_FIELD_ID}-duration-item-120`);
    await app.keyboard.press("escape");
    expect(app.count(`id:${SESSION_WARMING_FIELD_ID}-duration-item-120`)).toBe(0);
    await app.keyboard.press("space");
    await app.waitFor(`id:${SESSION_WARMING_FIELD_ID}-duration-item-120`);
  });
});
