import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  draftMachinePickerStates, draftMachinePickerMobileDraftMachineSheetStates, draftMachinePickerMobileDraftRemoteBranchSectionsStates,
} from "../../src/ui/draft-machine-picker.states";
import interactions from "../../units/draft-machine-picker/interactions.json";
import reactDark from "../../units/draft-machine-picker/react.dark.layout.json";
import reactLight from "../../units/draft-machine-picker/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "draft-machine-picker";
const base = `${unit}-base`;
const sheet = `${unit}-sheet`;
const branches = `${unit}-branches`;
const autoLabel = "Least busy machine";
const id = (value: string) => `id:${value}`;
/** One sample starts open, and React's open list takes the first press elsewhere to close itself.
 * The test host gives a view its keys on Linux only. */
async function open() {
  const app = await openUnit(unit, { platform: "linux" });
  await app.keyboard.press("escape");
  await app.waitFor(id("draft-machine-picker-open-popup"), { state: "gone" });
  return app;
}

function expectControl(app: App, value: string, role: string, name: string) {
  expect(app.accessibility(id(value))).toMatchObject({ role, name });
}

function expectCalls(app: App, ...names: string[]) {
  for (const name of names) expect({ name, calls: probeCount(app, name) }).toEqual({ name, calls: 1 });
}

const results = new Map(Object.entries({
  "pressed-open": (app) => {
    expectCalls(app, `${base}:open`);
    expect(app.accessibility(id(base))?.expanded).toBe(true);
    expectControl(app, `${base}-auto`, "button", autoLabel);
    expectControl(app, `${base}-item-local`, "option", "This computer");
    expectControl(app, `${base}-item-studio`, "option", "Studio");
    expectControl(app, `${base}-item-tower`, "option", "Tower Tower isn't reachable. Wait until it's back or pick another place for this session.");
    expect(app.accessibility(id(`${base}-item-local`))?.selected).toBe(true);
    expect(app.enabled(id(`${base}-item-tower`))).toBe(true);
  },
  "hover-label": (app) => {
    expect(app.texts()).toContain("This computer");
    expect(probeCount(app, `${base}:open`)).toBe(0);
  },
  "pointer-select": (app) => {
    expectCalls(app, `${base}:open`, `${base}:select:tower`, `${base}:close`);
    expectControl(app, base, "combobox", "Tower");
    expect(app.accessibility(id(base))?.expanded).toBe(false);
    expect(probeCount(app, `${base}:keyboard-close`)).toBe(0);
  },
  "keyboard-highlight": (app) => {
    expect(probeCount(app, `${base}:keydown`)).toBe(2);
    expect(probeCount(app, `${base}:select:studio`)).toBe(0);
    expect(app.accessibility(id(base))?.expanded).toBe(true);
  },
  "keyboard-select": (app) => {
    expectCalls(app, `${base}:select:studio`, `${base}:close`, `${base}:keyboard-close`);
    expectControl(app, base, "combobox", "Studio");
  },
  "keyboard-dismiss": (app) => {
    expectCalls(app, `${base}:keydown`, `${base}:close`, `${base}:keyboard-close`, `${base}:focus-return`);
    expectControl(app, base, "combobox", "This computer");
    expect(app.accessibility(id(base))?.expanded).toBe(false);
  },
  "automatic-selection": (app) => {
    expectCalls(app, `${base}:auto`, `${base}:close`);
    expectControl(app, base, "combobox", "This computer");
  },
  "rtl-menu": (app) => {
    expect(app.accessibility(id(`${unit}-rtl-item-arabic`))?.selected).toBe(true);
  },
  "only-offline-menu": (app) => {
    expect(app.count(id(`${unit}-no-auto-auto`))).toBe(0);
    expect(app.enabled(id(`${unit}-no-auto-item-tower`))).toBe(true);
  },
  "open-sheet": (app) => {
    expectControl(app, sheet, "dialog", "Machines");
    expectControl(app, "panel-close", "button", "Close");
    expectControl(app, `${sheet}-auto`, "button", autoLabel);
    expectControl(app, `${sheet}-item-local`, "button", "This computer");
    expectControl(app, `${sheet}-item-studio`, "button", "Studio");
    expectControl(app, `${sheet}-item-tower`, "button", "Tower (not reachable)");
  },
  "open-sheet-no-auto": (app) => {
    expect(app.count(id(`${sheet}-no-auto-auto`))).toBe(0);
    expect(app.enabled(id(`${sheet}-no-auto-item-tower`))).toBe(true);
  },
  "select-sheet": (app) => {
    expectCalls(app, `${sheet}:select:tower`, `${sheet}:close`);
    expect(app.count(id(`${sheet}-item-tower`))).toBe(0);
  },
  "auto-sheet": (app) => expectCalls(app, `${sheet}:auto`, `${sheet}:close`),
  "close-sheet": (app) => {
    expectCalls(app, `${sheet}:close`);
    expect(probeCount(app, `${sheet}:auto`)).toBe(0);
  },
  "create-quick": (app) => expectCalls(app, `${branches}:quick:/studio/chamber`, `${branches}:close`),
  "create-custom": (app) => expectCalls(app, `${branches}:custom:/studio/chamber`, `${branches}:close`),
  "select-branch": (app) => expectCalls(app, `${branches}-query:select:/studio/fix`),
} satisfies Record<string, (app: App) => void>));

describe("DraftMachinePicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws React's heights and fills in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const frame of ["draft-machine-picker-empty-frame", `${sheet}-empty-frame`]) expect(app.layout(id(frame))?.height ?? 0).toBe(0);
      // Without machines both apps draw nothing, and a box of no height has no style to read.
      expectReferenceBoxes(app, react, ["draft-machine-picker-empty-frame", `${sheet}-empty-frame`]);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts().join("").toLowerCase();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text.toLowerCase());
  });

  test("Enter picks the machine under the pointer, not the button that had the focus", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    const list = "draft-machine-picker-open";
    await app.hover(id(`${list}-item-studio`));
    await app.keyboard.press("enter");
    expectCalls(app, `${list}:select:studio`);
    expect(probeCount(app, `${list}:auto`)).toBe(0);
  });

  test("each trigger has the machine's name even when its visible label is folded", async () => {
    const app = await open();
    for (const state of draftMachinePickerStates) {
      const option = state.props.options.find(({ id: value }) => value === state.props.selectedValue);
      if (option) expectControl(app, state.id, "combobox", option.label);
      else expect(app.count(id(state.id))).toBe(0);
    }
    for (const state of draftMachinePickerMobileDraftMachineSheetStates) {
      if (state.props.options.length) expectControl(app, `${state.id}-launch`, "button", "Machines");
      else expect(app.count(id(state.id))).toBe(0);
    }
  });

  test("a query filters root and worktrees; missing or unreachable roots cannot start a worktree", async () => {
    const app = await open();
    for (const state of draftMachinePickerMobileDraftRemoteBranchSectionsStates) {
      expectControl(app, `${state.id}-worktrees`, "group", "Worktrees");
    }
    expectControl(app, `${branches}-root`, "group", "Project root");
    expectControl(app, `${branches}-checkout`, "button", "Chamber checkout Starts in a new worktree on Studio");
    expectControl(app, `${branches}-quick`, "button", "Quick worktree");
    expectControl(app, `${branches}-custom`, "button", "New worktree…");
    expectControl(app, `${branches}-query-branch-feature`, "button", "feature/draft-picker");
    expectControl(app, `${branches}-query-branch-fix`, "button", "fix/draft-state");
    expect(app.count(id(`${branches}-query-checkout`))).toBe(0);
    expect(app.count(id(`${branches}-query-branch-docs`))).toBe(0);
    expectControl(app, `${branches}-unavailable-checkout`, "button", "Studio");
    for (const state of ["unavailable", "empty", "no-create"]) {
      for (const action of ["quick", "custom"]) {
        await expect(app.press(id(`${branches}-${state}-${action}`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
      }
    }
  });

  test("Ctrl+N and Ctrl+P move the highlight, and pressing the selected machine still reports it", async () => {
    const app = await open();
    await app.press(id(base));
    await app.keyboard.press("home");
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("enter");
    expectCalls(app, `${base}:select:local`, `${base}:close`);
    expect(probeCount(app, `${base}:select:studio`)).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await open();
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(id(step.press));
        if ("hover" in step && step.hover) await app.hover(id(step.hover));
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(id(step.waitFor));
      }
      const check = results.get(interaction.id.slice(unit.length + 1));
      if (!check) throw new Error(`Missing assertion for ${interaction.id}`);
      if (interaction.id === `${unit}-keyboard-dismiss`) {
        await app.waitUntil(() => probeCount(app, `${base}:focus-return`) === 1);
      }
      check(app);
    });
  }

  test("a failed typeahead prefix does not block the next search", async () => {
    const app = await open();
    if (headless(app)) return;
    await app.press(id(base));
    await app.keyboard.press("z");
    await app.keyboard.press("s");
    await app.keyboard.press("enter");
    expectCalls(app, `${base}:select:studio`);
    expect(probeCount(app, `${base}:select:local`)).toBe(0);
  });
});
