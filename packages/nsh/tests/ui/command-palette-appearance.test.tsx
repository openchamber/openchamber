import { describe, expect, test } from "nsh/test";

import { appearanceCommands } from "../../src/ui/command-palette-appearance";
import { APPEARANCE_UNIT, appearanceCommandIds, appearanceStates } from "../../src/ui/command-palette-appearance.states";
import interactions from "../../units/command-palette-appearance/interactions.json";
import reactDark from "../../units/command-palette-appearance/react.dark.layout.json";
import reactLight from "../../units/command-palette-appearance/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

type AppearanceReference = { nodes: (ReferenceNode & { text?: string | null })[] };

const references = { light: reactLight, dark: reactDark } satisfies Record<"light" | "dark", AppearanceReference>;
const base = `${APPEARANCE_UNIT}-base`;
const labels = ["Cycle theme", "Show or hide reasoning traces"];

function nativeKey(key: string) {
  if (key === "ArrowDown") return "down";
  if (key === "Enter") return "return";
  if (key === "Escape") return "escape";
  throw new Error(`No Native Shell test key for ${key}`);
}

describe("appearanceCommands", () => {
  test("returns the two secondary commands with localized search text and the original shortcut IDs", () => {
    const entries = appearanceCommands((key) => `translated:${key}`, (fn) => () => { fn(); });
    expect(entries.map(({ id, title, searchText, shortcutId, secondary }) => ({ id, title, searchText, shortcutId, secondary }))).toEqual([
      {
        id: "cycle-theme",
        title: "translated:commandPalette.item.cycleTheme",
        searchText: "translated:commandPalette.item.cycleTheme",
        shortcutId: "cycle_theme",
        secondary: true,
      },
      {
        id: "toggle-reasoning-traces",
        title: "translated:commandPalette.item.toggleReasoningTraces",
        searchText: "translated:commandPalette.item.toggleReasoningTraces",
        shortcutId: "toggle_reasoning_traces",
        secondary: true,
      },
    ]);
  });

  test("uses the run wrapper even when the host has no actions", () => {
    const results: (boolean | void)[] = [];
    const entries = appearanceCommands((key) => key, (fn) => () => { results.push(fn()); });
    for (const entry of entries) entry.onSelect();
    expect(results).toEqual([undefined, undefined]);
  });

  test("runs only the selected callback and ignores the shortcut registry's result", () => {
    const calls: (string | boolean | void)[] = [];
    const entries = appearanceCommands((key) => key, (fn) => () => {
      calls.push("run");
      calls.push(fn());
    }, {
      invokeShortcut: (id) => { calls.push(id); return false; },
      toggleReasoningTraces: () => { calls.push("toggle"); },
    });
    expect(calls).toEqual([]);
    entries[0].onSelect();
    expect(calls).toEqual(["run", "cycle_theme", undefined]);
    entries[1].onSelect();
    expect(calls).toEqual(["run", "cycle_theme", undefined, "run", "toggle", undefined]);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every state has React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit(APPEARANCE_UNIT, { colorScheme: scheme });
      const reference: AppearanceReference = references[scheme];
      const compared: string[] = [];
      for (const state of appearanceStates) {
        compared.push(state.id);
        for (const command of appearanceCommandIds) {
          const row = `${state.id}-${command}`;
          if (state.closed) {
            expect(app.count(`id:${row}`)).toBe(0);
            expect(reference.nodes.some(({ testID }) => testID === row)).toBe(false);
          } else {
            await app.waitFor(`id:${row}-label`);
            compared.push(row, `${row}-label`);
            const label = reference.nodes.find(({ testID }) => testID === `${row}-label`)?.text;
            expect(Boolean(label)).toBe(true);
            expect(app.texts()).toContain(label);
          }
        }
      }
      for (const id of compared) expect(reference.nodes.some(({ testID }) => testID === id)).toBe(true);
      expectHeightsAndFills(app, reference, compared);
    });
  }

  test("the search is named, and both appearance commands are enabled options named by their titles", async () => {
    const app = await openUnit(APPEARANCE_UNIT, {}, { state: base });
    expect(app.accessibility(`id:${base}-root >> label:Command Palette >> nth=0`)?.name).toBe("Command Palette");
    expect(app.accessibility("role:listbox")?.name).toBe("Command Palette");
    for (const label of labels) {
      expect(app.accessibility(`role:option[${label}]`)).toMatchObject({ role: "option", name: label, disabled: false });
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(APPEARANCE_UNIT, {}, { state: interaction.from });
      const first = `id:${base}-cycle-theme`;
      const second = `id:${base}-toggle-reasoning-traces`;
      const selectedFill = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${base}-cycle-theme`)?.background;
      for (const step of interaction.steps) {
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(nativeKey(step.key));
      }
      const scenario = interaction.id.slice(APPEARANCE_UNIT.length + 1);
      const pickedCycle = scenario === "press-cycle-theme" || scenario === "keyboard-first";
      const pickedReasoning = scenario === "press-toggle-reasoning-traces" || scenario === "keyboard-choose";
      const closed = pickedCycle || pickedReasoning || scenario === "keyboard-dismiss";
      expect(probeCount(app, `${base}:invokeShortcut:cycle_theme`)).toBe(pickedCycle ? 1 : 0);
      expect(probeCount(app, `${base}:showReasoningTraces:true`)).toBe(pickedReasoning ? 1 : 0);
      expect(probeCount(app, `${base}:showReasoningTraces:false`)).toBe(0);
      expect(probeCount(app, `${base}:close`)).toBe(closed ? 1 : 0);
      expect(app.shows(first)).toBe(!closed);
      expect(app.shows(second)).toBe(!closed);
      if (!closed) {
        expect(Boolean(selectedFill)).toBe(true);
        expectReactBox({ id: second, fill: app.viewStyle(second)?.backgroundColor ?? null }, { id: second, fill: selectedFill });
        expect(app.viewStyle(first)?.backgroundColor ?? null).toBe(null);
      }
    });
  }
});
