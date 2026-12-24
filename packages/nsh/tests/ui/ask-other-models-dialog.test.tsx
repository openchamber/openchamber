import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { ASK_UNIT, askSession, askState, FIRST_TURN_ID, MODEL_ID, RUN_KEY } from "../../src/ui/ask-other-models-dialog.states";
import { t } from "../../src/lib/i18n";
import interactions from "../../units/ask-other-models-dialog/interactions.json";
import reactDark from "../../units/ask-other-models-dialog/react.dark.layout.json";
import reactLight from "../../units/ask-other-models-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const keyNames = new Map([["ArrowDown", "down"], ["Enter", "return"], ["Escape", "escape"], ["Space", "space"], ["Tab", "tab"]]);
const pickerParts: [RegExp, (...match: string[]) => string][] = [
  [/-picker-search$/, () => `label:${t("multirun.modelMultiSelect.search.placeholder")}`],
  [/-picker-option-0$/, () => "role:option"],
  [/^(.*-picker)-remove-(\d+)$/, (_, picker, index) => `id:${picker}-chip-${index}-remove`],
  [/-picker-variant-0-high$/, () => "role:option[high]"],
];
const selector = (id: string) => {
  for (const [pattern, find] of pickerParts) {
    const match = pattern.exec(id);
    if (match) return find(...match);
  }
  return `id:${id}`;
};
const part = (state: string, name: string) => selector(`${state}-${name}`);
const open = (state = ASK_UNIT) => openUnit(state, { width: askState(state).width });

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    else if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    else if ("key" in step && step.key) await app.keyboard.press(keyNames.get(step.key) ?? step.key);
    else if ("type" in step && step.type && step.text) await app.type(selector(step.type), step.text);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

function button(app: App, state: string, name: string, label: string, disabled = false) {
  const node = app.accessibility(part(state, name));
  expect({ role: node?.role, name: node?.name, disabled: node?.disabled }).toEqual({ role: "button", name: label, disabled });
}

async function assertClosed(app: App, state: string) {
  await app.waitFor(part(state, "popup"), { state: "gone" });
  expect(probeCount(app, `${state}:open:false`)).toBe(1);
}

function assertLaunch(app: App, state: string, ...variants: string[]) {
  const models = variants.map((variant) => `openai/${MODEL_ID}/${variant}`).join(",");
  expect(probeCount(app, `${state}:start`)).toBe(1);
  expect(probeCount(app, `${state}:request:${askSession.id}:${askSession.directory}:${FIRST_TURN_ID}:${models}`)).toBe(1);
}

const status = {
  checking: "Checking this answer…",
  "later-turn": "Only the first answer of a chat can be compared for now.",
  "no-prompt": "Only the first answer of a chat can be compared for now.",
  unavailable: "Could not ask other models.",
  eligible: "This chat becomes the first run. Each model gets the same first prompt in its own worktree.",
};

describe("AskOtherModelsDialog", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's dialog boxes, fills and text in ${scheme}`, async () => {
      const app = await openUnit(ASK_UNIT, { colorScheme: scheme });
      const ids = ["popup", "header", "description", "picker", "footer", "start", "cancel", "close"].map((name) => `${ASK_UNIT}-${name}`);
      for (const id of ids) expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
      expectHeightsAndFills(app, reference, ids);
      for (const node of reference.nodes) {
        if (node.text && ids.includes(node.testID) && node.testID !== `${ASK_UNIT}-close`) expect(app.texts()).toContain(node.text);
      }
    });
  }

  for (const branch of ["checking", "later-turn", "no-prompt", "unavailable"] as const) {
    test(`${branch} explains eligibility and prevents launch`, async () => {
      const state = `${ASK_UNIT}-${branch}`;
      const app = await open(state);
      expect(app.accessibility("role:dialog")?.description).toBe(status[branch]);
      expect(app.shows(part(state, "picker"))).toBe(false);
      button(app, state, "start", "Run 0 more", true);
      await expect(app.press(part(state, "start"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${state}:start`)).toBe(0);
    });
  }

  test("names the dialog and every dialog button; zero selections cannot launch", async () => {
    const app = await open();
    expect(app.accessibility("role:dialog")?.name).toBe("Ask other models");
    expect(app.accessibility("role:dialog")?.description).toBe(status.eligible);
    button(app, ASK_UNIT, "close", "Close");
    button(app, ASK_UNIT, "cancel", "Cancel");
    button(app, ASK_UNIT, "picker-add", "Add model");
    button(app, ASK_UNIT, "start", "Run 0 more", true);
    await expect(app.press(part(ASK_UNIT, "start"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${ASK_UNIT}:start`)).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const { from, id, steps } = interaction;
      const app = await open(from);
      const hovered = id === "cancel-hovered" ? "cancel" : "start";
      const restFill = app.viewStyle(part(from, hovered))?.backgroundColor;
      await play(app, steps);
      switch (id) {
        case "opened":
          expect(app.shows(part(from, "popup"))).toBe(true);
          expect(probeCount(app, `${from}:open:true`)).toBe(1);
          expect(probeCount(app, `${from}:open:false`)).toBe(0);
          break;
        case "cancelled":
        case "closed-with-cross":
        case "escaped":
        case "keyboard-cancel":
        case "keyboard-close":
          await assertClosed(app, from);
          expect(probeCount(app, `${from}:start`)).toBe(0);
          break;
        case "cancel-hovered":
        case "start-hovered":
          expect(app.viewStyle(part(from, hovered))?.backgroundColor).not.toBe(restFill);
          expect(probeCount(app, `${from}:start`)).toBe(0);
          break;
        case "picker-opened":
          expect(app.shows(part(from, "picker-search"))).toBe(true);
          expect(app.accessibility(part(from, "picker-option-0"))?.role).toBe("option");
          break;
        case "picker-keyboard-selected":
          button(app, from, "start", "Run 1 more");
          expect(app.shows(part(from, "picker-chip-1"))).toBe(false);
          break;
        case "picker-escaped":
          expect(app.shows(part(from, "picker-search"))).toBe(false);
          expect(app.shows(part(from, "popup"))).toBe(true);
          button(app, from, "start", "Run 0 more", true);
          break;
        case "model-removed":
          button(app, from, "start", "Run 0 more", true);
          expect(app.shows(part(from, "picker-chip-0"))).toBe(false);
          break;
        case "model-variant-updated":
          button(app, from, "start", "Run 1 more");
          await app.press(part(from, "start"));
          await assertClosed(app, from);
          assertLaunch(app, from, "high");
          expect(probeCount(app, `${from}:overview:${RUN_KEY}`)).toBe(1);
          expect(app.shows(part(from, "toast"))).toBe(false);
          break;
        case "launch-pending":
          button(app, from, "start", "Starting...", true);
          await expect(app.press(part(from, "start"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          assertLaunch(app, from, "default");
          expect(probeCount(app, `${from}:open:false`)).toBe(0);
          break;
        case "launch-failed":
        case "launch-no-longer-first":
          expect(app.texts()).toContain(id === "launch-failed" ? status.unavailable : status["later-turn"]);
          button(app, from, "start", "Run 1 more");
          assertLaunch(app, from, "default");
          expect(probeCount(app, `${from}:open:false`)).toBe(0);
          expect(probeCount(app, `${from}:overview:${RUN_KEY}`)).toBe(0);
          break;
        case "launch-some-lanes-failed":
          await assertClosed(app, from);
          assertLaunch(app, from, "default", "default");
          expect(app.texts()).toContain("Some sessions could not be created. Failed: 2.");
          expect(probeCount(app, `${from}:overview:${RUN_KEY}`)).toBe(1);
          break;
        default:
          throw new Error(`Unknown interaction: ${id}`);
      }
    });
  }

  test("backdrop presses dismiss once", async () => {
    const app = await open();
    await app.press(part(ASK_UNIT, "backdrop"), { position: { x: 8, y: 8 } });
    await assertClosed(app, ASK_UNIT);
  });

  test("one successful launch closes the dialog and opens the returned run", async () => {
    const state = `${ASK_UNIT}-one`;
    const app = await open(state);
    button(app, state, "start", "Run 1 more");
    await app.press(part(state, "start"));
    await assertClosed(app, state);
    assertLaunch(app, state, "default");
    expect(probeCount(app, `${state}:overview:${RUN_KEY}`)).toBe(1);
    expect(app.shows(part(state, "toast"))).toBe(false);
  });

  test("a launch already in progress allows dismissal and cannot be started again", async () => {
    const state = `${ASK_UNIT}-starting`;
    const app = await open(state);
    button(app, state, "start", "Starting...", true);
    await expect(app.press(part(state, "start"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.press(part(state, "cancel"));
    await assertClosed(app, state);
    expect(probeCount(app, `${state}:start`)).toBe(0);
  });

  test("dismissing and reopening clears the user's selections", async () => {
    const app = await open();
    const selection = interactions.find(({ id }) => id === "picker-keyboard-selected");
    if (!selection) throw new Error("Missing picker selection interaction");
    await play(app, selection.steps);
    await app.press(part(ASK_UNIT, "cancel"));
    await assertClosed(app, ASK_UNIT);
    await app.press(part(ASK_UNIT, "open"));
    button(app, ASK_UNIT, "start", "Run 0 more", true);
    expect(app.shows(part(ASK_UNIT, "picker-chip-0"))).toBe(false);
  });

  test("the narrow desktop dialog keeps the plural action and stacks the footer", async () => {
    const state = `${ASK_UNIT}-narrow`;
    const app = await open(state);
    button(app, state, "start", "Run 2 more");
    expect(app.layout(part(state, "popup"))?.width).toBe(358);
    expect((app.layout(part(state, "cancel"))?.y ?? 0) > (app.layout(part(state, "start"))?.y ?? 0)).toBe(true);
  });

  test("Arabic translates the dialog, mirrors the close button and keeps its accessible name", async () => {
    const state = `${ASK_UNIT}-rtl`;
    const app = await open(state);
    await app.waitFor(part(state, "close"));
    button(app, state, "close", "إغلاق");
    button(app, state, "cancel", "إلغاء");
    expect(app.accessibility("role:dialog")?.name).toBe("سؤال نماذج أخرى");
    expect((app.layout(part(state, "close"))?.x ?? 0) - (app.layout(part(state, "popup"))?.x ?? 0)).toBe(10);
  });
});
