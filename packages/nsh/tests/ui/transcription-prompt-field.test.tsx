import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { transcriptionPromptFieldStates } from "../../src/ui/transcription-prompt-field.states";
import rtlDark from "../../units/transcription-prompt-field-rtl/react.dark.layout.json";
import rtlLight from "../../units/transcription-prompt-field-rtl/react.light.layout.json";
import interactions from "../../units/transcription-prompt-field/interactions.json";
import reactDark from "../../units/transcription-prompt-field/react.dark.layout.json";
import reactLight from "../../units/transcription-prompt-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "transcription-prompt-field";
const base = `${unit}-base`;
const field = `id:${base}-field`;
/** The shared info hint names its button and its popup after the row's info id. */
const nshID = (id: string) => id.replace(/-section-info-tooltip$/, "-section-info-popup").replace(/-section-info$/, "-section-info-trigger");
const hint = `id:${nshID(`${base}-section-info`)}`;
const tooltip = `id:${nshID(`${base}-section-info-tooltip`)}`;
const rtl = `${unit}-rtl`;

const references: ReadonlyArray<{
  fixture: string;
  locale: "en" | "ar";
  scheme: "light" | "dark";
  dump: ReferenceDump & { nodes: Array<{ testID: string; text?: string | null }> };
}> = [
  { fixture: unit, locale: "en", scheme: "light", dump: reactLight },
  { fixture: unit, locale: "en", scheme: "dark", dump: reactDark },
  { fixture: rtl, locale: "ar", scheme: "light", dump: rtlLight },
  { fixture: rtl, locale: "ar", scheme: "dark", dump: rtlDark },
];

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown transcription prompt interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("type" in step && step.type !== undefined) await app.type(`id:${step.type}`, step.text);
    if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
    if ("hover" in step && step.hover !== undefined) await app.hover(`id:${nshID(step.hover)}`);
    if ("press" in step && step.press !== undefined) await app.press(`id:${nshID(step.press)}`);
    if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${nshID(step.waitFor)}`);
  }
}

describe("TranscriptionPromptField", () => {
  for (const { fixture, locale, scheme, dump } of references) {
    test(`matches React's layout and text in ${fixture}, ${scheme}`, async () => {
      const app = await openUnit(fixture, { colorScheme: scheme });
      for (const state of transcriptionPromptFieldStates.filter((state) => state.locale === locale)) {
        await app.waitFor(`id:${state.id}-field`);
        for (const part of ["", "-frame", "-field", "-resize", "-section", "-section-info"]) {
          expect(dump.nodes.filter((node) => node.testID === state.id + part)).toHaveLength(1);
        }
        expect(app.value(`id:${state.id}-field`)).toBe(state.props.sttPrompt ?? "");
      }
      expectReferenceBoxes(app, { nodes: dump.nodes.map((node) => ({ ...node, testID: nshID(node.testID) })) });
      for (const node of dump.nodes) {
        if (!node.text) continue;
        if (node.testID.endsWith("-field")) expect(app.value(`id:${node.testID}`)).toBe(node.text);
        else expect(app.texts()).toContain(node.text);
      }
    });
  }

  test("names the editable textbox, info button and resize handle", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(field)?.name).toBe("Transcription prompt");
    expect(app.enabled(field)).toBe(true);
    expect(app.accessibility(hint)).toMatchObject({ role: "button", name: "More information", expanded: false });
    expect(app.accessibility(`id:${base}-resize`)).toMatchObject({ role: "adjustable", name: "Resize textarea" });
  });

  test("reports each edit once with its exact text, including newlines and Unicode, and accepts clearing", async () => {
    const app = await openUnit(unit);
    await play(app, "edited");
    const expected = "é\n東京";
    expect(app.value(field)).toBe(expected);
    expect(app.value(`id:${unit}-narrow-field`)).toBe(expected);
    for (const value of ["é", "é\n", "é\n東", expected]) {
      expect(probeCount(app, `value:${base}:${JSON.stringify(value)}`)).toBe(1);
    }
    expect(probeCount(app, `change:${base}`)).toBe(4);
    await app.clear(field);
    expect(app.value(field)).toBe("");
    expect(probeCount(app, `value:${base}:""`)).toBe(1);
  });

  test("caps a paste at 4096 UTF-16 units without splitting a character", async () => {
    const app = await openUnit(unit);
    const expected = "a".repeat(4095);
    await app.paste(field, { text: `${expected}😀` });
    expect(app.value(field)).toBe(expected);
    expect(probeCount(app, `value:${base}:${JSON.stringify(expected)}`)).toBe(1);
    expect(probeCount(app, `change:${base}`)).toBe(1);
  });

  test("preserves the saved prompt when an oversized edit has ambiguous insertion boundaries", async () => {
    const app = await openUnit(unit);
    const original = "a".repeat(4095);
    await app.paste(field, { text: original });
    await app.paste(field, { text: "ba" });
    expect(probeCount(app, `change:${base}`)).toBe(1);
    expect(app.value(`id:${unit}-narrow-field`)).toBe(original);
  });

  test("hover takes React's fill and keyboard focus takes text without moving the field", async () => {
    const app = await openUnit(unit, { colorScheme: "light" });
    const before = app.layout(field);
    await play(app, "field-hover");
    expectReactBox({ id: base, hover: app.viewStyle(`id:${base}`)?.backgroundColor }, {
      id: base, hover: referenceState(reactLight, base, "hover"),
    });

    const keyboardApp = await openUnit(unit);
    await play(keyboardApp, "field-focus");
    await keyboardApp.keyboard.press("enter");
    expect(keyboardApp.value(field)).toBe("\n");
    expect(keyboardApp.layout(field)).toEqual(before);
  });

  for (const name of ["hint-press", "hint-hover", "hint-keyboard"]) {
    test(`${name} opens the hint and leaves the prompt untouched`, async () => {
      const app = await openUnit(unit);
      await play(app, name);
      expect(app.accessibility(hint)?.expanded).toBe(true);
      expect(app.texts()).toContain("Words, names and spoken languages that guide the transcription, sent with every request. Only models that accept a prompt use it; some servers ignore it or reject the request.");
      expect(probeCount(app, `change:${base}`)).toBe(0);
    });
  }

  test("pressing the hint a second time closes it", async () => {
    const app = await openUnit(unit);
    await play(app, "hint-toggle");
    await app.waitUntil(() => !app.shows(tooltip));
    expect(app.accessibility(hint)?.expanded).toBe(false);
  });

  test("pressing another hint dismisses the first one", async () => {
    const app = await openUnit(unit);
    await play(app, "hint-outside");
    await app.waitUntil(() => !app.shows(tooltip));
    expect(app.accessibility(hint)?.expanded).toBe(false);
    expect(app.accessibility(`id:${unit}-narrow-section-info-trigger`)?.expanded).toBe(true);
  });

  test("Escape dismisses the hint and Tab moves from it to the textbox", async () => {
    const app = await openUnit(unit);
    await play(app, "hint-dismiss");
    await app.waitUntil(() => !app.shows(tooltip));
    expect(app.accessibility(hint)?.expanded).toBe(false);
    expect(app.value(field)).toBe("\n");
  });

  test("dragging the resize handle changes height without editing the prompt", async () => {
    const app = await openUnit(unit);
    const height = app.layout(`id:${base}`)!.height;
    await app.drag(`id:${base}-resize`, { y: 40 });
    expect(app.layout(`id:${base}`)?.height).toBe(height + 40);
    await app.drag(`id:${base}-resize`, { y: -80 });
    expect(app.layout(`id:${base}`)?.height).toBe(height);
    expect(probeCount(app, `change:${base}`)).toBe(0);
  });
});
