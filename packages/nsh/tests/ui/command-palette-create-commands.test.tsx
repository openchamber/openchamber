import { describe, expect, test } from "nsh/test";
import type { AccessibilityNode, App } from "nsh/test";

import { createCommandsStates } from "../../src/ui/command-palette-create-commands.states";
import interactions from "../../units/command-palette-create-commands/interactions.json";
import reactDark from "../../units/command-palette-create-commands/react.dark.layout.json";
import reactLight from "../../units/command-palette-create-commands/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "command-palette-create-commands";
const entries = [
  ["new-session", "new_chat", "New Session", "جلسة جديدة"],
  ["new-worktree", "new_chat_worktree", "Quick Worktree", "شجرة عمل (worktree) سريعة"],
  ["new-worktree-dialog", "open_new_worktree_dialog", "New Worktree…", "شجرة عمل (worktree) جديدة…"],
  ["new-lead", "new_lead", "New Lead", "قائد جديد"],
  ["toggle-session-goal", "toggle_session_goal", "Arm or disarm Goal Mode", "تجهيز وضع الهدف أو إلغاء تجهيزه"],
] as const;

const keys = new Map([["Tab", "tab"], ["ArrowDown", "down"], ["ArrowUp", "up"], ["Enter", "return"]]);

function namedNodes(node: AccessibilityNode | null): AccessibilityNode[] {
  return node ? [node, ...node.children.flatMap(namedNodes)] : [];
}

async function play(app: App, steps: typeof interactions[number]["steps"]) {
  for (const step of steps) {
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("key" in step && step.key) {
      const key = keys.get(step.key);
      if (!key) throw new Error(`Unknown interaction key: ${step.key}`);
      await app.keyboard.press(key);
    }
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("Create commands", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`both runtimes show the same rows, sizes, fills and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const nodes: (ReferenceNode & { text?: string | null })[] = react.nodes;
      for (const state of createCommandsStates) {
        for (const id of [state.id, `${state.id}-root`]) {
          expect(nodes.some((node) => node.testID === id)).toBe(true);
        }
        for (const [id, , english, arabic] of entries) {
          const row = `${state.id}-${id}`;
          const label = nodes.find((node) => node.testID === `${row}-label`);
          if (state.isVSCodeRuntime && id === "new-lead") {
            expect(label).toBeUndefined();
            expect(app.count(`id:${row}`)).toBe(0);
          } else {
            const title = state.locale === "ar" ? arabic : english;
            expect(nodes.some((node) => node.testID === row)).toBe(true);
            expect(label?.text).toBe(title);
            expect(app.texts()).toContain(title);
          }
        }
      }
      expectHeightsAndFills(app, { nodes });
    });
  }

  for (const scenario of interactions) {
    test(`${scenario.id} dispatches exactly one wrapped action with its shortcut`, async () => {
      const app = await openUnit(unit);
      await play(app, scenario.steps);
      const selected = scenario.steps.find((step) => step.waitFor)?.waitFor;
      const target = entries.find(([id]) => selected === `${scenario.from}-selected-${id}`);
      expect(target).toBeDefined();
      for (const entry of entries) {
        expect(probeCount(app, entry[0])).toBe(entry === target ? 1 : 0);
        expect(probeCount(app, `shortcut:${entry[1]}`)).toBe(entry === target ? 1 : 0);
      }
      expect(probeCount(app, "run:false")).toBe(target?.[0] === "new-worktree-dialog" ? 1 : 0);
      expect(probeCount(app, "run:undefined")).toBe(target?.[0] === "new-worktree-dialog" ? 0 : 1);
    });
  }

  test("lists offer enabled options named by their translated titles", async () => {
    const app = await openUnit(unit);
    for (const state of createCommandsStates) {
      const root = `id:${state.id}-root`;
      const tree = namedNodes(app.accessibility(root));
      const title = state.locale === "ar" ? "لوحة الأوامر" : "Command Palette";
      expect(tree.some((node) => node.role === "listbox" && node.name === title)).toBe(true);
      expect(app.value(`${root} >> label:${title}`)).toBe("");
      for (const [id, , english, arabic] of entries) {
        const name = state.locale === "ar" ? arabic : english;
        const option = tree.find((node) => node.role === "option" && node.name === name);
        if (state.isVSCodeRuntime && id === "new-lead") {
          expect(option).toBeUndefined();
        } else {
          expect(option?.disabled).toBe(false);
          expect(app.enabled(`id:${state.id}-${id}`)).toBe(true);
        }
      }
    }
  });

  test("the list searches the translated worktree title", async () => {
    const app = await openUnit(unit);
    const frame = "create-commands-standard";
    await app.type(`id:${frame}-root >> label:Command Palette`, "Quick Worktree");
    expect(app.shows(`id:${frame}-new-worktree`)).toBe(true);
    expect(app.shows(`id:${frame}-new-session`)).toBe(false);
    expect(app.shows(`id:${frame}-new-worktree-dialog`)).toBe(false);
    expect(app.shows(`id:${frame}-new-lead`)).toBe(false);
  });
});
