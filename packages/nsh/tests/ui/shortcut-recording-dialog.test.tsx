import { describe, expect, test } from "nsh/test";

import { settleShortcutRecordingState, updateShortcutRecordingState } from "../../src/ui/shortcut-recording-dialog";
import { RECORDING_UNIT, shortcutRecordingDialogInteractionStates, shortcutRecordingDialogStates, shortcutRecordingFixtureState } from "../../src/ui/shortcut-recording-dialog.states";
import { emptyRecording, modifierReleaseChord } from "../../src/ui/shortcut-recording-state";
import type { RecordingKeyboardEvent } from "../../src/ui/shortcut-recording-state";
import reactDark from "../../units/shortcut-recording-dialog/react.dark.layout.json";
import reactLight from "../../units/shortcut-recording-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

function keyEvent(key: string, fields: Partial<RecordingKeyboardEvent> = {}): RecordingKeyboardEvent {
  return {
    key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key,
    altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, repeat: false,
    ...fields,
  };
}

const other = { macModifiers: false };
const mac = { macModifiers: true };

describe("recording state", () => {
  test("shows held modifiers, then clears the preview on release", () => {
    const event = keyEvent("Control", { ctrlKey: true, shiftKey: true });
    const held = updateShortcutRecordingState(emptyRecording, event, "keydown", 2, other);
    expect(held.livePreview).toBe("mod+shift");
    expect(updateShortcutRecordingState(held, keyEvent("Control"), "keyup", 2, other)).toEqual(emptyRecording);
    expect(modifierReleaseChord(keyEvent("Shift"), 3)).toBe("shift");
  });

  test("waits for a second chord, settles on the timer, and starts over after settling", () => {
    const one = updateShortcutRecordingState(emptyRecording, keyEvent("s", { ctrlKey: true }), "keydown", 2, other);
    expect(one).toEqual({ chords: ["mod+s"], livePreview: null, settled: false });
    expect(settleShortcutRecordingState(one)).toEqual({ ...one, settled: true });
    const two = updateShortcutRecordingState(one, keyEvent("p"), "keydown");
    expect(two).toEqual({ chords: ["mod+s", "p"], livePreview: null, settled: true });
    expect(updateShortcutRecordingState(two, keyEvent("x"), "keydown"))
      .toEqual({ chords: ["x"], livePreview: null, settled: false });
  });

  test("limits simultaneous keys and ignores repeats and composition", () => {
    const previous = { chords: ["mod+k"], livePreview: null, settled: false };
    const three = keyEvent("s", { ctrlKey: true, shiftKey: true });
    expect(updateShortcutRecordingState(previous, three, "keydown", 2, other).chords).toEqual(["mod+k", "mod+shift+s"]);
    expect(updateShortcutRecordingState(previous, { ...three, metaKey: true }, "keydown", 2, other))
      .toEqual({ ...previous, livePreview: "mod+super+shift" });
    for (const ignored of [{ repeat: true }, { isComposing: true }]) {
      expect(updateShortcutRecordingState(previous, { ...three, ...ignored }, "keydown")).toEqual(previous);
    }
  });

  test("keeps the logical letter when Shift is held on a non-US keyboard", () => {
    const azerty = keyEvent("A", { code: "KeyQ", shiftKey: true });
    expect(updateShortcutRecordingState(emptyRecording, azerty, "keydown").chords).toEqual(["shift+a"]);
  });

  test("records Enter and Escape; bare Backspace removes, except while awaiting the second chord", () => {
    for (const [key, chord] of [["Enter", "enter"], ["Escape", "escape"]]) {
      expect(updateShortcutRecordingState(emptyRecording, keyEvent(key), "keydown").chords).toEqual([chord]);
    }
    const backspace = keyEvent("Backspace");
    const two = { chords: ["mod+k", "mod+p"], settled: true, livePreview: null };
    const one = updateShortcutRecordingState(two, backspace, "keydown");
    expect(one).toEqual({ ...two, chords: ["mod+k"] });
    expect(updateShortcutRecordingState(one, backspace, "keydown")).toEqual(emptyRecording);
    expect(updateShortcutRecordingState(emptyRecording, backspace, "keydown")).toEqual(emptyRecording);
    expect(updateShortcutRecordingState({ ...one, settled: false }, backspace, "keydown"))
      .toEqual({ ...two, chords: ["mod+k", "backspace"] });
    for (const [fields, chord] of [
      [{ metaKey: true }, "mod+backspace"],
      [{ metaKey: true, shiftKey: true }, "mod+shift+backspace"],
      [{ altKey: true }, "alt+backspace"],
    ] as const) {
      expect(updateShortcutRecordingState(emptyRecording, keyEvent("Backspace", fields), "keydown", 2, mac).chords).toEqual([chord]);
    }
    expect(updateShortcutRecordingState({ ...one, settled: false }, keyEvent("Backspace", { metaKey: true }), "keydown", 2, mac).chords)
      .toEqual(["mod+k", "mod+backspace"]);
  });

  test("in single-chord mode the first press settles and the next replaces it", () => {
    const one = updateShortcutRecordingState(emptyRecording, keyEvent("m", { altKey: true }), "keydown", 1, other);
    expect(one).toEqual({ chords: ["alt+m"], settled: true, livePreview: null });
    expect(updateShortcutRecordingState(one, keyEvent("k", { ctrlKey: true }), "keydown", 1, other))
      .toEqual({ ...one, chords: ["mod+k"] });
  });

  test("distinguishes Command and Control on Mac and uses Super off Mac", () => {
    const record = (fields: Partial<RecordingKeyboardEvent>, options: typeof mac & { maxKeys?: number }) =>
      updateShortcutRecordingState(emptyRecording, keyEvent("n", fields), "keydown", 1, options).chords;
    expect(record({ ctrlKey: true }, mac)).toEqual(["ctrl+n"]);
    expect(record({ metaKey: true }, mac)).toEqual(["mod+n"]);
    expect(record({ ctrlKey: true, metaKey: true }, mac)).toEqual(["mod+ctrl+n"]);
    expect(record({ ctrlKey: true }, other)).toEqual(["mod+n"]);
    expect(record({ metaKey: true }, other)).toEqual(["super+n"]);
    expect(record({ ctrlKey: true, metaKey: true, shiftKey: true }, { ...other, maxKeys: 5 })).toEqual(["mod+super+shift+n"]);
    const three = { metaKey: true, shiftKey: true, altKey: true };
    expect(record(three, mac)).toEqual([]);
    expect(record(three, { ...mac, maxKeys: 5 })).toEqual(["mod+shift+alt+n"]);
    expect(record({ ...three, ctrlKey: true }, { ...mac, maxKeys: 5 })).toEqual(["mod+ctrl+shift+alt+n"]);
  });
});

function openRecording(id = RECORDING_UNIT, colorScheme?: "light" | "dark") {
  return openUnit(id, { width: shortcutRecordingFixtureState(id).width, height: 420, platform: "linux", colorScheme });
}

describe("ShortcutRecordingDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`${scheme}: matches React heights, fills and text`, async () => {
      const app = await openRecording(RECORDING_UNIT, scheme);
      await app.waitFor(`id:${RECORDING_UNIT}-recorder`);
      for (const part of ["title", "description", "recorder", "placeholder", "confirm", "cancel"]) {
        const testID = `${RECORDING_UNIT}-${part}`;
        expect(react.nodes.some((node: { testID?: string }) => node.testID === testID)).toBe(true);
        expect(app.count(`id:${testID}`)).toBe(1);
      }
      expectHeightsAndFills(app, react);
      const texts = app.texts();
      react.nodes.forEach((node: { text?: string }) => {
        if (node.text) expect(texts).toContain(node.text);
      });
    });
  }

  for (const state of shortcutRecordingDialogStates) {
    test(`mounts ${state.id} in its frame`, async () => {
      const app = await openRecording(state.id);
      const part = state.initiallyOpen ? "recorder" : "open";
      await app.waitFor(`id:${state.id}-${part}`);
      expect(app.shows(`id:${state.id}`)).toBe(state.initiallyOpen);
    });
  }

  test("names the modal, recording surface and both actions, and cannot confirm without a chord", async () => {
    const app = await openRecording();
    expect(app.accessibility("role:dialog[Edit Focus input]")).toMatchObject({ name: "Edit Focus input" });
    expect(app.accessibility(`id:${RECORDING_UNIT}-recorder`)).toMatchObject({ role: "group", name: "Press keys…" });
    expect(app.accessibility(`id:${RECORDING_UNIT}-cancel`)).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(`id:${RECORDING_UNIT}-confirm`)).toMatchObject({ role: "button", name: "Confirm", disabled: true });
    await expect(() => app.press(`id:${RECORDING_UNIT}-confirm`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${RECORDING_UNIT}:onSave`)).toBe(0);
    expect(probeCount(app, `${RECORDING_UNIT}:onOpenChange`)).toBe(0);
  });

  for (const scenario of shortcutRecordingDialogInteractionStates) {
    test(scenario.id, async () => {
      const app = await openRecording(scenario.from);
      const id = scenario.from;
      for (const step of scenario.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("focus" in step) await app.press(`id:${step.focus}`);
        if ("key" in step && step.key === "Shift") {
          await app.keyboard.down("shift");
          await app.keyboard.up("shift");
        } else if ("key" in step && step.key) {
          await app.keyboard.press(step.key.toLowerCase().replace(/^control\+/, "ctrl+"));
        }
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const saved = scenario.id === `${RECORDING_UNIT}-saved`;
      const closed = saved || scenario.id === `${RECORDING_UNIT}-cancelled`;
      expect(probeCount(app, `${id}:onSave`)).toBe(saved ? 1 : 0);
      expect(probeCount(app, `${id}:onOpenChange`)).toBe(closed ? 1 : 0);
      if (saved) expect(probeCount(app, `${id}:saved:focus_input:x:`)).toBe(1);
      if (scenario.steps.some((step) => "waitFor" in step && step.waitFor?.endsWith("-error"))) {
        expect(app.enabled(`id:${id}-confirm`)).toBe(false);
      }
      if (scenario.id === `${RECORDING_UNIT}-menu-accepted` || scenario.id === `${RECORDING_UNIT}-browser-warning`) {
        expect(app.enabled(`id:${id}-confirm`)).toBe(true);
        expect(app.texts()).toContain(scenario.id.endsWith("accepted") ? "Ctrl + X" : "Ctrl + S");
      }
    });
  }

  test("confirming an exact collision saves the replacement exactly once", async () => {
    const id = `${RECORDING_UNIT}-exact`;
    const app = await openRecording(id);
    await app.keyboard.press("x");
    await app.waitFor(`id:${id}-replacement`);
    await app.press(`id:${id}-confirm`);
    expect(probeCount(app, `${id}:saved:focus_input:x:add_selection_to_chat`)).toBe(1);
    expect(probeCount(app, `${id}:onSave`)).toBe(1);
    expect(probeCount(app, `${id}:onOpenChange`)).toBe(1);
  });
});
