import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  voiceApiKeyFieldErrorID,
  voiceApiKeyFieldFixtureKey,
  voiceApiKeyFieldInteractionStates,
  voiceApiKeyFieldLongDraft,
  voiceApiKeyFieldStates,
} from "../../src/ui/voice-api-key-field.states";
import reactDark from "../../units/voice-api-key-field/react.dark.layout.json";
import reactLight from "../../units/voice-api-key-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "voice-api-key-field";
const field = (state: string) => `id:${unit}-${state}-input`;
const remove = (state: string) => `id:${unit}-${state}-remove`;
const calls = (app: App, state: string, operation: string) => probeCount(app, `${unit}-${state}:${operation}`);
const inputLabel = "مفتاح API";
const removeLabel = "إزالة المفتاح المحفوظ";

type Step =
  | { press: string }
  | { hover: string }
  | { focus: string }
  | { key: string }
  | { type: string; text: string }
  | { waitFor: string };

async function openField(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor(field("rtl"));
  return app;
}

async function play(app: App, name: string) {
  const interaction = voiceApiKeyFieldInteractionStates.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  const steps: readonly Step[] = interaction.steps;
  for (const step of steps) {
    if ("press" in step) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("focus" in step) await app.type(`id:${step.focus}`, "");
    else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
    else if ("type" in step) await app.type(`id:${step.type}`, step.text);
    else await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("VoiceApiKeyField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each field and remove control has React's height and fill, ${scheme}`, async () => {
      const app = await openField(scheme);
      const nodes: (ReferenceNode & { text?: string | null })[] = react.nodes;
      const ids = nodes.map(({ testID }) => testID);
      for (const { id, props } of voiceApiKeyFieldStates) {
        expect(ids).toContain(`${id}-frame`);
        expect(ids).toContain(id);
        expect(ids).toContain(`${id}-input`);
        expect(ids.includes(`${id}-remove`)).toBe(props.kind !== "openai");
      }
      expectHeightsAndFills(app, { nodes });
      for (const node of nodes) if (node.text) expect(app.texts()).toContain(node.text);
      await play(app, "hover-remove");
      const expected = nodes.find(({ testID }) => testID === `${unit}-rtl-remove`);
      expectReactBox({ id: `${unit}-rtl-remove`, hover: app.viewStyle(remove("rtl"))?.backgroundColor ?? null }, {
        id: `${unit}-rtl-remove`, hover: expected?.states?.hover?.background,
      });
      expect(calls(app, "rtl", "remove")).toBe(0);
    });
  }

  test("fields and remove buttons expose translated roles and names", async () => {
    const app = await openField();
    for (const { id, props } of voiceApiKeyFieldStates) {
      expect(app.accessibility(`id:${id}-input`)).toMatchObject({ name: inputLabel, disabled: false });
      expect(app.value(`id:${id}-input`)).not.toBeNull();
      const button = app.accessibility(`id:${id}-remove`);
      if (props.kind === "openai") expect(button).toBeNull();
      else expect(button).toMatchObject({ role: "button", name: removeLabel, disabled: false });
    }
  });

  test("focus stays in the input when Enter has no key to save", async () => {
    for (const [scenario, value] of [["empty-enter", "x"], ["blank-enter", "   x"]] as const) {
      const app = await openField();
      await play(app, scenario);
      expect(app.value(field("base"))).toBe(value);
      expect(calls(app, "base", "unexpected-value")).toBe(0);
      expect(calls(app, "base", "onSaved")).toBe(0);
    }
  });

  test("focus alone leaves the saved key in place; a long draft hides removal", async () => {
    const app = await openField();
    await play(app, "focused");
    expect(app.shows(remove("saved"))).toBe(true);
    await play(app, "typing-long");
    expect(app.value(field("narrow"))).toBe(voiceApiKeyFieldLongDraft);
    expect(app.shows(remove("narrow"))).toBe(false);
    expect(calls(app, "narrow", "unexpected-value")).toBe(0);
  });

  for (const [scenario, state] of [["saved-on-enter", "base"], ["saved-on-blur", "saved"]] as const) {
    test(`${scenario} trims the key, passes the kind and server through once, and clears the draft`, async () => {
      const app = await openField();
      await play(app, scenario);
      expect(app.value(field(state))).toBe("");
      expect(app.shows(remove(state))).toBe(true);
      expect(calls(app, state, "fixture-key")).toBe(1);
      expect(calls(app, state, "unexpected-value")).toBe(0);
      expect(calls(app, state, "onSaved")).toBe(1);
    });
  }

  test("saving disables editing and hides removal until the save resolves", async () => {
    const app = await openField();
    await play(app, "saving-key");
    expect(app.accessibility(field("pending"))?.disabled).toBe(true);
    await expect(app.type(field("pending"), "x")).rejects.toMatchObject({
      message: `the input \`${field("pending")}\` is not editable`,
    });
    expect(app.value(field("pending"))).toBe(voiceApiKeyFieldFixtureKey);
    expect(app.shows(remove("pending"))).toBe(false);
    expect(calls(app, "pending", "fixture-key")).toBe(1);
    expect(calls(app, "pending", "onSaved")).toBe(0);
  });

  test("removing disables both controls until the save resolves", async () => {
    const app = await openField();
    await play(app, "removing-key");
    expect(app.accessibility(field("pending"))?.disabled).toBe(true);
    expect(app.accessibility(remove("pending"))?.disabled).toBe(true);
    await expect(app.press(remove("pending"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(calls(app, "pending", "remove")).toBe(1);
    expect(calls(app, "pending", "onSaved")).toBe(0);
  });

  test("a failed save alerts the user, keeps the draft, and retries once on Enter", async () => {
    for (const [scenario, count] of [["save-failed", 1], ["retry-failed", 2]] as const) {
      const app = await openField();
      await play(app, scenario);
      await app.waitUntil(() => app.enabled(field("failure")) && calls(app, "failure", "fixture-key") === count);
      expect(app.accessibility("role:alert")?.name).toBe("تعذّر حفظ المفتاح");
      expect(app.value(field("failure"))).toBe(voiceApiKeyFieldFixtureKey);
      expect(app.shows(remove("failure"))).toBe(false);
      expect(calls(app, "failure", "onSaved")).toBe(0);
    }
  });

  test("a failed removal reports the error and keeps the existing key", async () => {
    const app = await openField();
    await play(app, "remove-failed");
    expect(app.shows(remove("failure"))).toBe(true);
    expect(app.enabled(remove("failure"))).toBe(true);
    expect(calls(app, "failure", "remove")).toBe(1);
    expect(calls(app, "failure", "onSaved")).toBe(0);
  });

  for (const [scenario, state] of [["removed", "saved"], ["removed-on-space", "saved"], ["removed-on-enter", "rtl"]] as const) {
    test(`${scenario} removes the saved key and calls onSaved once`, async () => {
      const app = await openField();
      await play(app, scenario);
      expect(app.shows(remove(state))).toBe(false);
      expect(app.value(field(state))).toBe("");
      expect(calls(app, state, "remove")).toBe(1);
      expect(calls(app, state, "onSaved")).toBe(1);
    });
  }

  test("Tab reaches removal without activating it", async () => {
    const app = await openField();
    await play(app, "focus-remove");
    expect(calls(app, "saved", "remove")).toBe(0);
    await app.keyboard.press("space");
    expect(app.shows(remove("saved"))).toBe(false);
    expect(calls(app, "saved", "remove")).toBe(1);
  });
});
