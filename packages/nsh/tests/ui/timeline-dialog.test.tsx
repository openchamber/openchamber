import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { timelineDialogState, timelineDialogStates } from "../../src/ui/timeline-dialog.states";
import interactions from "../../units/timeline-dialog/interactions.json";
import reactDark from "../../units/timeline-dialog/react.dark.layout.json";
import reactLight from "../../units/timeline-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string;
};

const selector = (id: string) => `id:${id}`;
const keys = new Map([["ArrowDown", "down"], ["ArrowUp", "up"], ["Enter", "enter"], ["Escape", "escape"], ["Tab", "tab"]]);
const openState = (id?: string, colorScheme: "light" | "dark" = "light") => {
  const state = timelineDialogState(id);
  return openUnit("timeline-dialog", { colorScheme, width: state.width }, { state: state.id });
};

const calls = new Map([
  ["timeline-dialog-opened", ["open", "retain"]],
  ["timeline-dialog-keyboard-navigation", ["navigate:third", "close", "release"]],
  ["timeline-dialog-escape", ["close", "release"]],
  ["timeline-dialog-close-button", ["close", "release"]],
  ["timeline-dialog-row-click", ["navigate:first", "close"]],
  ["timeline-dialog-row-declined", ["navigate:first"]],
  ["timeline-dialog-keyboard-navigation-refused", ["navigate:third", "navigate:first"]],
  ["timeline-dialog-older-loaded", ["load"]],
  ["timeline-dialog-tab-load", ["load"]],
  ["timeline-dialog-previous-turn", ["previous", "close"]],
  ["timeline-dialog-latest-turn", ["latest", "close"]],
  ["timeline-dialog-reverted", ["revert:first", "close"]],
  ["timeline-dialog-revert-failed", ["revert:first"]],
  ["timeline-dialog-forked", ["fork:first", "close"]],
  ["timeline-dialog-forking", ["fork:first"]],
]);

function expectButton(app: App, id: string, name: string) {
  expect(app.accessibility(selector(id))).toMatchObject({ role: "button", name });
}

describe("TimelineDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's dialog height, fill and text in ${scheme}`, async () => {
      const nodes: ReferenceNode[] = react.nodes;
      const app = await openState(undefined, scheme);
      for (const { id } of timelineDialogStates) {
        const expected = nodes.find((node) => node.testID === id);
        if (!expected) {
          expect(app.count(selector(id))).toBe(0);
          continue;
        }
        expectReactBox({ id, height: app.layout(selector(id))?.height, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      const texts = app.texts().map((text) => text.toLowerCase());
      for (const node of nodes) {
        if (!node.text) continue;
        if (node.testID?.endsWith("-close")) {
          expect(app.accessibility(selector(node.testID))?.name).toBe(node.text);
        } else {
          expect(texts).toContain(node.text.toLowerCase());
        }
      }
    });
  }

  test("does not read updated prompts or retain history while closed; opening reads the current history", async () => {
    const app = await openState("timeline-dialog-closed");
    const id = "timeline-dialog-closed";
    await app.press(selector(`${id}-stage`));
    expect(probeCount(app, "stage")).toBe(1);
    expect(probeCount(app, "prompts")).toBe(0);
    expect(probeCount(app, "retain")).toBe(0);
    expect(app.count(selector(`${id}-row-first`))).toBe(0);
    await app.press(selector(`${id}-trigger`));
    await app.waitFor(selector(`${id}-row-third`));
    expect(probeCount(app, "prompts")).toBeGreaterThan(0);
    expect(app.texts()).toContain("Review the release notes");
    expect(app.texts()).toContain("Summarize the changes");
    expect(probeCount(app, "retain")).toBe(1);
    expect(probeCount(app, "release")).toBe(0);
    await app.keyboard.press("escape");
    await app.waitFor(selector(`${id}-trigger`));
    expect(probeCount(app, "release")).toBe(1);
  });

  test("without a selected session the dialog does not mount", async () => {
    const app = await openState("timeline-dialog-no-session");
    expect(app.accessibility("role:dialog")).toBeNull();
    expect(probeCount(app, "retain")).toBe(0);
  });

  test("an empty session and a file-only prompt have distinct messages", async () => {
    const empty = await openState("timeline-dialog-empty");
    expect(empty.texts()).toContain("No messages in this session yet");
    const file = await openState("timeline-dialog-no-text");
    expect(file.texts()).toContain("[No text content]");
  });

  test("phone rows expose their actions without hover and omit desktop guidance", async () => {
    const app = await openState("timeline-dialog-narrow");
    const id = "timeline-dialog-narrow";
    expect(app.count(selector(`${id}-description`))).toBe(0);
    expect(app.count(selector(`${id}-help-jump`))).toBe(0);
    expectButton(app, `${id}-row-first-revert-conversation`, "Rewind conversation only");
    expectButton(app, `${id}-row-first-revert-files`, "Rewind conversation and files");
    expectButton(app, `${id}-row-first-fork`, "Fork from here");
  });

  test("Arabic uses the translated dialog and mirrors the time and prompt columns", async () => {
    const app = await openState("timeline-dialog-rtl");
    const id = "timeline-dialog-rtl";
    await app.waitFor(selector(`${id}-row-first`));
    expect(app.accessibility("role:dialog")?.name).toBe("المخطط الزمني للمحادثة");
    const time = app.layout(selector(`${id}-row-first-time`));
    const preview = app.layout(selector(`${id}-row-first-preview`));
    expect(time?.x ?? 0).toBeGreaterThan(preview?.x ?? 0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openState(interaction.from);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("type" in step && step.type) await app.type(selector(step.type), step.text);
        if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
      }
      const expected = calls.get(interaction.id) ?? [];
      for (const call of expected) expect(probeCount(app, call)).toBe(1);
      if (!expected.includes("close")) expect(probeCount(app, "close")).toBe(0);
      if (!expected.includes("navigate:first")) expect(probeCount(app, "navigate:first")).toBe(0);
      const from = interaction.from;
      switch (interaction.id) {
        case "timeline-dialog-filtered":
          expect(app.count(selector(`${from}-row-second`))).toBe(1);
          expect(app.count(selector(`${from}-row-third`))).toBe(0);
          expect(app.texts().some((text) => text.startsWith("Review the layout of the new panel"))).toBe(true);
          break;
        case "timeline-dialog-search-empty":
          expect(app.texts()).toContain("No messages found");
          break;
        case "timeline-dialog-highlight-wrapped":
        case "timeline-dialog-hovered":
          expect(app.accessibility(selector(`${from}-row-first`))?.selected).toBe(true);
          break;
        case "timeline-dialog-tooltip":
          expect(app.texts()).toContain("Rewind conversation and files");
          break;
        case "timeline-dialog-forking":
          expect(app.accessibility(selector(`${from}-row-first-fork`))?.disabled).toBe(true);
          await expect(app.press(selector(`${from}-row-first-fork`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, "fork:first")).toBe(1);
          break;
        case "timeline-dialog-older-loaded":
        case "timeline-dialog-tab-load":
          expect(app.count(selector(`${from}-load`))).toBe(0);
          break;
      }
    });
  }

  test("loading history disables the action", async () => {
    const app = await openState("timeline-dialog-loading");
    const load = selector("timeline-dialog-loading-load");
    expect(app.accessibility(load)).toMatchObject({ role: "button", name: "Load older messages", disabled: true });
    await expect(app.press(load)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "load")).toBe(0);
  });

  test("exposes the dialog and all its controls by their labels", async () => {
    const id = "timeline-dialog-load";
    const app = await openState(id);
    expect(app.accessibility("role:dialog")?.name).toBe("Conversation Timeline");
    // The test host names no role for a field. In the browser it is an <input>, which has one.
    expect(app.accessibility("label:Search messages...")).toMatchObject({ name: "Search messages...", disabled: false });
    expectButton(app, `${id}-close`, "Close");
    expectButton(app, `${id}-load`, "Load older messages");
    expectButton(app, `${id}-previous`, "Previous turn");
    expectButton(app, `${id}-latest`, "Latest");
    expectButton(app, `${id}-row-first`, "Review the release notes");
    await app.hover(selector(`${id}-row-first`));
    expectButton(app, `${id}-row-first-revert-conversation`, "Rewind conversation only");
    expectButton(app, `${id}-row-first-revert-files`, "Rewind conversation and files");
    expectButton(app, `${id}-row-first-fork`, "Fork from here");
  });
});
