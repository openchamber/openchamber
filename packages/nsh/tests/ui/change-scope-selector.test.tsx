import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { changeScopeFixtureStates } from "../../src/ui/change-scope-selector.states";
import interactions from "../../units/change-scope-selector/interactions.json";
import reactDark from "../../units/change-scope-selector/react.dark.layout.json";
import reactLight from "../../units/change-scope-selector/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "change-scope-selector";
const base = `${unit}-base`;
const historical = `${unit}-historical`;
const id = (value: string) => `id:${value}`;

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  states: { hover: { background: string | null } };
};
function referenceNodes(scheme: "light" | "dark"): readonly ReferenceNode[] {
  return (scheme === "light" ? reactLight : reactDark).nodes;
}

const shownText = (app: App, node: string) => app.shows(id(node)) ? app.accessibility(id(node))?.name : undefined;
const fill = (app: App, node: string) => app.viewStyle(id(node))?.backgroundColor ?? null;
const expanded = (app: App, trigger: string) => app.accessibility(id(trigger))?.expanded === true;
const callback = (trigger: string) => `${trigger}:onScopeChange`;

const choices = new Map([
  ["keyboard-select", { scope: "staged", label: "Staged: 1" }],
  ["keyboard-last", { scope: "pr", label: "Pull Requests: 3" }],
  ["ctrl-navigation", { scope: "working", label: "Changed: 4" }],
  ["typeahead", { scope: "branch", label: "Branch: 6" }],
  ["same-scope", { scope: "working", label: "Changed: 4" }],
  ["select-commit", { scope: "commit", label: "Commit: 7" }],
  ["select-branch", { scope: "branch", label: "Branch: 6" }],
  ["leave-historical", { scope: "turn", label: "Last turn: 5" }],
]);

const fullMenu = [
  ["turn", "Last turn 5"],
  ["working", "Changed 4"],
  ["staged", "Staged 1"],
  ["commit", "Commit 7"],
  ["branch", "Branch 6"],
  ["pr", "Pull Requests 3"],
] as const;

type Step = { press?: string; hover?: string; waitFor?: string; key?: string };

async function play(app: App, steps: readonly Step[]) {
  for (const step of steps) {
    if (step.press) await app.press(id(step.press));
    if (step.hover) await app.hover(id(step.hover));
    if (step.waitFor) await app.waitFor(id(step.waitFor));
    if (step.key) await app.keyboard.press(step.key.toLowerCase().replace(/^arrow/, "").replace(/^control\+/, "ctrl+"));
  }
}

describe("ChangeScopeSelector", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`the state frames and triggers have React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const state of changeScopeFixtureStates(undefined)) {
        for (const name of [state.id, `${state.id}-frame`]) {
          const expected = referenceNodes(scheme).find((node) => node.testID === name);
          if (!expected) throw new Error(`Missing React reference node: ${name}`);
          expectReactBox({ id: expected?.testID, name, height: app.layout(id(name))?.height, fill: fill(app, name) }, {
            id: expected?.testID, name, height: expected.bounds.height, fill: expected.background,
          });
          if (expected.text) expect(app.texts()).toContain(expected.text);
        }
      }
    });
  }

  test("unknown counts omit the suffix; zero and loaded PR counts read as numbers", async () => {
    const app = await openUnit(unit);
    for (const [state, label] of [
      ["pr-pending", "Pull Requests"],
      ["pr", "Pull Requests: 3"],
      ["working-empty", "Changed: 0"],
      ["staged", "Staged: 0"],
      ["last-turn", "Last turn: 0"],
      ["historical", "Earlier turn: 2"],
      ["historical-pending", "Earlier turn"],
      ["last-turn-pending", "Last turn"],
      ["branch-pending", "Branch"],
      ["commit-pending", "Commit"],
      ["merge-request", "Merge Requests: 3"],
      ["change", "Changes: 3"],
      ["compact", "Staged"],
    ]) {
      expect(app.shows(`${id(`${unit}-${state}`)} >> text:${label}`)).toBe(true);
    }
    expect(app.accessibility(id(base))).toMatchObject({ role: "button", name: "Select change mode" });
    expect(expanded(app, base)).toBe(false);
  });

  test("the open historical menu separates the earlier and latest counts and exposes the checked choice", async () => {
    const app = await openUnit(unit);
    await app.press(id(historical));
    await app.waitFor(id(`${historical}-turn`));
    expect(shownText(app, `${historical}-historical-turn-label`)).toBe("Earlier turn");
    expect(shownText(app, `${historical}-historical-turn-count`)).toBe("2");
    expect(shownText(app, `${historical}-turn-count`)).toBe("5");
    expect(app.accessibility(id(`${historical}-historical-turn`))).toMatchObject({
      role: "menuitemradio", name: "Earlier turn 2", checked: "true",
    });
    expect(app.accessibility(id(`${historical}-turn`))).toMatchObject({
      role: "menuitemradio", name: "Last turn 5", checked: "false",
    });
  });

  test("the pending menu displays an ellipsis for each unavailable count", async () => {
    const trigger = `${unit}-open-pending`;
    const app = await openUnit(unit, {}, { state: trigger });
    await app.waitFor(id(`${trigger}-historical-turn`));
    for (const option of ["historical-turn", "turn", "commit", "branch", "pr"]) {
      expect(shownText(app, `${trigger}-${option}-count`)).toBe("…");
    }
    expect(shownText(app, `${trigger}-working-count`)).toBe("4");
  });

  test("selection still dismisses the menu when the caller provides no callback", async () => {
    const trigger = `${unit}-no-handler`;
    const app = await openUnit(unit);
    await app.press(id(trigger));
    await app.waitFor(id(`${trigger}-turn`));
    await app.press(id(`${trigger}-turn`));
    await app.waitUntil(() => !expanded(app, trigger));
    expect(app.shows(`${id(trigger)} >> text:Changed: 4`)).toBe(true);
    expect(probeCount(app, callback(trigger))).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const name = interaction.id.slice(unit.length + 1);
      const trigger = interaction.from;
      const rtl = name === "rtl-menu";
      const app = await openUnit(unit, {}, rtl ? { state: trigger } : {});
      await app.waitFor(id(trigger));
      await play(app, interaction.steps);

      const choice = choices.get(name);
      if (choice) {
        await app.waitUntil(() => !expanded(app, trigger) && probeCount(app, callback(trigger)) > 0);
        expect(probeCount(app, callback(trigger))).toBe(1);
        expect(probeCount(app, `${callback(trigger)}:${choice.scope}`)).toBe(1);
        expect(app.shows(`${id(trigger)} >> text:${choice.label}`)).toBe(true);
        return;
      }

      expect(probeCount(app, callback(trigger))).toBe(0);
      if (name === "pointer-open") {
        expect(expanded(app, trigger)).toBe(true);
        for (const [option, label] of fullMenu) {
          expect(app.accessibility(id(`${trigger}-${option}`))).toMatchObject({
            role: "menuitemradio", name: label, checked: option === "working" ? "true" : "false",
          });
          expect(app.enabled(id(`${trigger}-${option}`))).toBe(true);
        }
      } else if (name === "pointer-highlight") {
        const hover = referenceNodes("light").find((node) => node.testID === base)?.states.hover.background;
        expectReactBox({ id: `${trigger}-branch`, hover: fill(app, `${trigger}-branch`) }, { id: `${trigger}-branch`, hover });
      } else if (name === "hover-press") {
        expect(expanded(app, trigger)).toBe(true);
        await app.waitUntil(() => !app.shows(id(`${trigger}-tooltip`)));
      } else if (name === "minimal-open") {
        expect(expanded(app, trigger)).toBe(true);
        for (const option of ["staged", "branch", "commit", "pr"]) expect(app.count(id(`${trigger}-${option}`))).toBe(0);
        expect(app.count(id(`${trigger}-turn`))).toBe(1);
      } else if (name === "branch-only-open") {
        expect(app.accessibility(id(`${trigger}-branch`))?.checked).toBe("true");
        expect(app.count(id(`${trigger}-commit`))).toBe(0);
        expect(app.count(id(`${trigger}-pr`))).toBe(0);
      } else if (name === "hidden-selection-open") {
        expect(app.count(id(`${trigger}-staged`))).toBe(0);
        for (const [option] of fullMenu) {
          if (option !== "staged") expect(app.accessibility(id(`${trigger}-${option}`))?.checked).toBe("false");
        }
      } else if (name === "compact-open") {
        expect(app.accessibility(id(`${trigger}-staged`))).toMatchObject({ name: "Staged 1", checked: "true" });
      } else if (name === "keep-historical") {
        expect(expanded(app, trigger)).toBe(true);
        expect(app.accessibility(id(`${trigger}-historical-turn`))?.checked).toBe("true");
      } else if (rtl) {
        expect(expanded(app, trigger)).toBe(true);
        expect(app.accessibility(id(trigger))?.name).toBe("اختر وضع التغييرات");
        expect(app.accessibility(id(`${trigger}-pr`))?.checked).toBe("true");
        expect(app.texts()).toContain("طلبات الدمج");
      } else if (name === "hover-help" || name === "keyboard-help") {
        expect(expanded(app, trigger)).toBe(false);
        expect(app.texts()).toContain("Choose which changes to show");
        const hover = referenceNodes("light").find((node) => node.testID === base)?.states.hover.background;
        expectReactBox({ id: trigger, hover: fill(app, trigger) }, { id: trigger, hover });
      } else {
        await app.waitUntil(() => !expanded(app, trigger));
        if (name === "keyboard-dismiss") {
          await app.keyboard.press("enter");
          await app.waitFor(id(`${trigger}-turn`));
          expect(expanded(app, trigger)).toBe(true);
        }
      }
    });
  }
});
