import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { terminalTabsSheetStates } from "../../src/ui/terminal-tabs-sheet.states";
import interactions from "../../units/terminal-tabs-sheet/interactions.json";
import reactDark from "../../units/terminal-tabs-sheet/react.dark.layout.json";
import reactLight from "../../units/terminal-tabs-sheet/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const UNIT = "terminal-tabs-sheet";
const BASE = `${UNIT}-base`;
const refs = { light: reactLight, dark: reactDark };

const selector = (id: string) => `id:${id}`;
const expanded = (app: App, frame = BASE) => app.accessibility(selector(frame))?.expanded;
const sheetVisible = (app: App) => app.shows("id:panel-close");
const callback = (name: string, frame = BASE) => `${frame}:${name}`;

type Step = { press?: string; hover?: string; key?: string; waitFor?: string };

async function play(app: App, steps: readonly Step[]) {
  for (const step of steps) {
    if (step.press) await app.press(selector(step.press));
    if (step.hover) await app.hover(selector(step.hover));
    if (step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

function expectDismissed(app: App) {
  expect(sheetVisible(app)).toBe(false);
  expect(expanded(app)).toBe(false);
}

const outcomes = {
  selected: (app) => {
    expectDismissed(app);
    expect(probeCount(app, callback("select:shell"))).toBe(1);
    expect(app.accessibility(selector(BASE))?.name).toBe("Shell 3");
  },
  renamed: (app) => {
    expectDismissed(app);
    expect(probeCount(app, callback("rename:shell"))).toBe(1);
    expect(probeCount(app, callback("select:shell"))).toBe(0);
  },
  created: (app) => {
    expectDismissed(app);
    expect(probeCount(app, callback("create"))).toBe(1);
  },
  "closed-active": (app) => {
    expect(sheetVisible(app)).toBe(true);
    expect(expanded(app)).toBe(true);
    expect(probeCount(app, callback("close:build"))).toBe(1);
    expect(probeCount(app, callback("select:build"))).toBe(0);
    expect(app.shows(selector(`${BASE}-select-build`))).toBe(false);
    expect(app.accessibility(selector(BASE))?.name).toBe("Shell 2");
    expect(app.viewStyle(selector(`${BASE}-row-shell`))?.backgroundColor).toBeTruthy();
  },
  "closed-last": (app) => {
    const frame = `${UNIT}-single`;
    expect(sheetVisible(app)).toBe(false);
    expect(probeCount(app, callback("close:shell", frame))).toBe(1);
    expect(app.accessibility(selector(frame))?.name).toBe("Термінали");
  },
  "pressed-empty": (app) => {
    expect(sheetVisible(app)).toBe(false);
    expect(expanded(app, `${UNIT}-empty`)).toBe(true);
    expect(probeCount(app, callback("create", `${UNIT}-empty`))).toBe(0);
  },
  "backdrop-dismissed": expectDismissed,
  "header-dismissed": expectDismissed,
  "escape-dismissed": expectDismissed,
  "keyboard-open": (app) => {
    expect(sheetVisible(app)).toBe(true);
    expect(expanded(app)).toBe(true);
    expect(app.accessibility(selector(BASE))?.name).toBe("Build workspace 3");
    expect(probeCount(app, callback("select:build"))).toBe(0);
  },
  "space-open": (app) => {
    expect(sheetVisible(app)).toBe(true);
    expect(expanded(app)).toBe(true);
  },
  "keyboard-focus": async (app) => {
    expectDismissed(app);
    await app.keyboard.press("enter");
    expect(expanded(app)).toBe(true);
    expect(sheetVisible(app)).toBe(true);
  },
  "action-hovered": (app) => {
    expect(sheetVisible(app)).toBe(true);
    expect(probeCount(app, callback("rename:shell"))).toBe(0);
  },
  "fallback-open": (app) => {
    const frame = `${UNIT}-fallback`;
    expect(sheetVisible(app)).toBe(true);
    expect(expanded(app, frame)).toBe(true);
    expect(app.accessibility(selector(frame))?.name).toBe("Shell 2");
    expect(Boolean(app.viewStyle(selector(`${frame}-row-shell`))?.backgroundColor)).toBe(true);
    expect(Boolean(app.viewStyle(selector(`${frame}-row-build`))?.backgroundColor)).toBe(false);
  },
  "narrow-open": (app) => {
    const frame = `${UNIT}-narrow`;
    expect(sheetVisible(app)).toBe(true);
    expect(expanded(app, frame)).toBe(true);
    expect(app.layout(selector(frame))?.width ?? Infinity).toBeLessThanOrEqual(160);
    expect(app.accessibility(selector(`${frame}-select-long`))?.name).toBe("Workspace terminal building the production bundle");
    expect(Boolean(app.viewStyle(selector(`${frame}-row-long`))?.backgroundColor)).toBe(true);
  },
  "rtl-open": (app) => {
    expect(sheetVisible(app)).toBe(true);
    expect(expanded(app, `${UNIT}-rtl`)).toBe(true);
    const select = selector(`${UNIT}-rtl-select-shell`);
    const close = selector(`${UNIT}-rtl-close-shell`);
    expect(app.accessibility(select)?.name).toBe("طرفية Shell");
    const row = app.layout(select);
    const action = app.layout(close);
    expect(row).not.toBeNull();
    expect(action).not.toBeNull();
    if (row && action) expect(action.x + action.width).toBeLessThanOrEqual(row.x);
  },
} satisfies Record<string, (app: App) => void | Promise<void>>;

describe("TerminalTabsSheet", () => {
  for (const [name, outcome] of Object.entries(outcomes)) {
    const id = `${UNIT}-${name}`;
    test(id, async () => {
      const interaction = interactions.find((entry) => entry.id === id);
      if (!interaction) throw new Error(`No steps for ${id}`);
      const app = await openUnit(UNIT);
      await app.waitFor("id:panel-close");
      await play(app, interaction.steps);
      await outcome(app);
    });
  }

  test("names every control and exposes the fallback and the selected tab", async () => {
    const app = await openUnit(UNIT);
    await app.waitFor("id:panel-close");
    const button = (id: string, name: string) => {
      expect(app.accessibility(selector(id))).toMatchObject({ role: "button", name, disabled: false });
    };
    expect(app.accessibility("role:dialog[Термінали]")).toMatchObject({ role: "dialog", name: "Термінали" });
    expect(app.accessibility("id:panel-title")).toMatchObject({ role: "header", name: "Термінали" });
    button("panel-close", "Закрити");
    button(BASE, "Build workspace 3");
    button(`${UNIT}-single`, "Shell");
    button(`${UNIT}-empty`, "Термінали");
    button(`${UNIT}-fallback`, "Shell 2");
    button(`${UNIT}-rtl`, "طرفية Shell 2");
    button(`${BASE}-create`, "Нова вкладка термінала");
    const [initial] = terminalTabsSheetStates;
    for (const tab of initial.props.tabs) {
      button(`${BASE}-select-${tab.id}`, tab.label);
      button(`${BASE}-close-${tab.id}`, "Закрити вкладку");
      if (tab.renamable) button(`${BASE}-rename-${tab.id}`, "Перейменувати");
      else expect(app.count(selector(`${BASE}-rename-${tab.id}`))).toBe(0);
      expect(Boolean(app.viewStyle(selector(`${BASE}-row-${tab.id}`))?.backgroundColor)).toBe(tab.id === initial.props.activeId);
    }
    expect(app.shows(selector(`${UNIT}-single-count`))).toBe(false);
    expect(app.shows(selector(`${UNIT}-empty-count`))).toBe(false);
    expect(app.shows(selector(`${BASE}-count`))).toBe(true);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`matches React's heights, fills, and text in ${scheme}`, async () => {
      const react = refs[scheme];
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.waitFor("id:panel-close");
      const [initial] = terminalTabsSheetStates;
      const referenceIds = new Set(react.nodes.map((node: ReferenceNode) => node.testID));
      for (const { id } of terminalTabsSheetStates) {
        expect(referenceIds.has(id)).toBe(true);
        expect(referenceIds.has(`${id}-frame`)).toBe(true);
      }
      for (const { id } of initial.props.tabs) expect(referenceIds.has(`${BASE}-row-${id}`)).toBe(true);
      expect(referenceIds.has(`${BASE}-create`)).toBe(true);
      expect(referenceIds.has("panel-close")).toBe(true);
      expectHeightsAndFills(app, react);
      const texts = app.texts();
      const nodes: (ReferenceNode & { text?: string })[] = react.nodes;
      for (const node of nodes) {
        if (node.text) expect(texts).toContain(node.text);
      }
      await expectHoverFill(app, react, `${BASE}-rename-shell`);
    });
  }
});
