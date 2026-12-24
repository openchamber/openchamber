import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { buildFooterSheetActions } from "../../src/ui/use-footer-sheet-actions";
import { footerLongLabel, footerSheetStates, footerSpeechText } from "../../src/ui/use-footer-sheet-actions.states";
import interactions from "../../units/use-footer-sheet-actions/interactions.json";
import reactDark from "../../units/use-footer-sheet-actions/react.dark.layout.json";
import reactLight from "../../units/use-footer-sheet-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "use-footer-sheet-actions";
const rows = new Set(footerSheetStates.flatMap((state) => state.rows));
const selector = (state: string, action: string) => `id:${unit}-${state}-${action}`;
const calls = (app: App, state: string, action: string) => probeCount(app, `${unit}-${state}:${action}`);
const name = (app: App, state: string, action: string) => app.accessibility(selector(state, action))?.name;
const copied = "text:Copied to clipboard";

async function play(app: App, id: string, afterFirst?: () => Promise<void>) {
  const interaction = interactions.find((entry) => entry.id === `${unit}-${id}`);
  if (!interaction) throw new Error(`Unknown interaction: ${id}`);
  const keys = { Tab: "tab", Enter: "return", Space: "space" };
  for (const [index, step] of interaction.steps.entries()) {
    if (index === 1) await afterFirst?.();
    if ("press" in step) await app.press(`id:${step.press}`);
    else {
      const key = Object.entries(keys).find(([input]) => input === step.key)?.[1];
      if (!key) throw new Error(`Unknown key: ${step.key}`);
      await app.keyboard.press(key);
    }
  }
}

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`draws every action in React order and matches its layout, fill and label in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    await app.waitUntil(() => name(app, "rtl", "copy") === "نسخ الإجابة");
    const nodes = new Map<string, { bounds: { y: number; height: number }; background: string | null; text: string | null }>();
    for (const node of reference.nodes) if (node.testID) nodes.set(node.testID, node);
    const fixture = app.layout("id:fixture");
    if (!fixture) throw new Error("Missing fixture root");

    for (const state of footerSheetStates) {
      const expectedFrame = nodes.get(state.id);
      if (!expectedFrame) throw new Error(`Reference is missing ${state.id}`);
      expect(app.count(`id:${state.id}`)).toBe(1);
      expectReactBox({ id: state.id, height: app.layout(`id:${state.id}`)?.height }, { id: state.id, height: expectedFrame.bounds.height });
      expectReactBox({ id: state.id, fill: app.viewStyle(`id:${state.id}`)?.backgroundColor ?? null }, {
        id: state.id, fill: expectedFrame.background,
      });

      for (const row of state.rows) {
        const id = `${state.id}-${row}`;
        const expected = nodes.get(id);
        if (!expected?.text) throw new Error(`Reference is missing the label of ${id}`);
        const box = app.layout(`id:${id}`);
        if (!box) throw new Error(`Fixture is missing ${id}`);
        expect(Math.abs(box.y - fixture.y - expected.bounds.y)).toBeLessThanOrEqual(1);
        const disabled = state.disabled.includes(row);
        expectReactBox({
          id,
          count: app.count(`id:${id}`),
          height: box.height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
          enabled: app.enabled(`id:${id}`),
          opacity: app.viewStyle(`id:${id}`)?.opacity,
        }, { id, count: 1, height: expected.bounds.height, fill: expected.background, enabled: !disabled, opacity: disabled ? 0.5 : 1 });
        const control = app.accessibility(`id:${id}`);
        expect(control).toMatchObject({ role: "button", name: expected.text });
        expect(Boolean(control?.disabled)).toBe(disabled);
        expect(app.texts()).toContain(expected.text);
      }

      for (const hidden of rows) {
        if (state.rows.includes(hidden)) continue;
        expect(app.count(`id:${state.id}-${hidden}`)).toBe(0);
        expect(nodes.has(`${state.id}-${hidden}`)).toBe(false);
      }
    }
    expect(name(app, "narrow", "review-transfer")).toBe(footerLongLabel);
  });
}

test("each enabled action invokes its own handler once; pin switches to Unpin", async () => {
  const app = await openUnit(unit, {}, { observeCopy: "true" });
  await play(app, "base-activated", async () => { await app.waitFor(copied); });
  for (const action of ["copy", "copy-link", "review-transfer", "share-image", "select-messages", "save-as-plan", "pin-context", "fork-from-here", "fork", "extra", "extra-second"]) {
    expect({ action, count: calls(app, "base", action) }).toEqual({ action, count: 1 });
  }
  expect(name(app, "base", "pin-context")).toBe("Unpin from context (will not survive compaction)");
});

test("pin can be removed and reverts to the Pin label", async () => {
  const app = await openUnit(unit);
  await play(app, "unpinned");
  expect(calls(app, "playing", "pin-context")).toBe(1);
  expect(name(app, "playing", "pin-context")).toBe("Pin into context (survives compaction)");
});

test("read aloud passes the original text, Stop stops once, and blank text does neither", async () => {
  const app = await openUnit(unit);
  await play(app, "started");
  expect(calls(app, "base", `tts:play:${footerSpeechText}`)).toBe(1);
  expect(calls(app, "base", "tts:stop")).toBe(0);
  expect(name(app, "base", "tts")).toBe("Stop speaking");

  await play(app, "stopped");
  expect(calls(app, "playing", `tts:play:${footerSpeechText}`)).toBe(0);
  expect(calls(app, "playing", "tts:stop")).toBe(1);
  expect(name(app, "playing", "tts")).toBe("Read aloud");

  await play(app, "blank-unchanged");
  expect(calls(app, "blank-speech", "tts:play: \t ")).toBe(0);
  expect(calls(app, "blank-speech", "tts:stop")).toBe(0);
  expect(name(app, "blank-speech", "tts")).toBe("Read aloud");
});

test("copy returning false suppresses the confirmation, while void confirms", async () => {
  const app = await openUnit(unit, {}, { observeCopy: "true" });
  await play(app, "copy-returned-false");
  expect(calls(app, "copy-declined", "copy")).toBe(1);
  expect(app.shows(copied)).toBe(false);

  await play(app, "copy-returned-void");
  expect(calls(app, "copy-void", "copy")).toBe(1);
  await app.waitFor(copied);
  expect(app.texts().filter((text) => text === "Copied to clipboard")).toHaveLength(1);
});

test("disabled rows cannot run their actions", async () => {
  const app = await openUnit(unit);
  for (const state of footerSheetStates) {
    for (const row of state.disabled) {
      await expect(app.press(`id:${state.id}-${row}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${state.id}:${row}`)).toBe(0);
    }
  }
});

test("Tab moves in row order and Enter and Space activate the focused row once", async () => {
  const app = await openUnit(unit);
  await play(app, "keyboard-activated");
  expect(calls(app, "base", "copy")).toBe(1);
  expect(calls(app, "base", "copy-link")).toBe(1);
  expect(calls(app, "base", "review-transfer")).toBe(0);
});

test("Tab skips the disabled copy row and reaches the enabled copy link", async () => {
  const app = await openUnit(unit);
  await play(app, "keyboard-skipped-disabled");
  expect(calls(app, "no-text", "copy")).toBe(0);
  expect(calls(app, "no-text", "copy-link")).toBe(1);
});

test("the image action is named after where the image goes", () => {
  const label = (imageExportTarget?: "file" | "clipboard" | "both") => buildFooterSheetActions({
    assistantPlanText: "",
    canUseProjectPlanActions: false,
    currentProjectRef: null,
    onCopyLink: undefined,
    onSelectMessages: undefined,
    handleSaveAsPlanClick: () => {},
    hasCopyableText: true,
    imageExportTarget,
    isFooterTTSPlaying: false,
    isMiniChatSurface: false,
    isReviewSessionView: false,
    showMessageTTSButtons: false,
  }, (key) => key).find(({ id }) => id === "share-image")?.label;
  expect([label(), label("file"), label("clipboard"), label("both")]).toEqual([
    "chat.messageBody.actions.saveAsImage",
    "chat.messageBody.actions.saveAsImage",
    "chat.messageBody.actions.copyAsImage",
    "chat.messageBody.actions.saveAndCopyAsImage",
  ]);
});
