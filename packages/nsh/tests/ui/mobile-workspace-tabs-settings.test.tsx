import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { initialWorkspaceTabPreset, workspaceTabFrames } from "../../src/ui/mobile-workspace-tabs-settings.states";
import interactions from "../../units/mobile-workspace-tabs-settings/interactions.json";
import reactDark from "../../units/mobile-workspace-tabs-settings/react.dark.layout.json";
import reactLight from "../../units/mobile-workspace-tabs-settings/react.light.layout.json";
import { infoHintID } from "../helpers/info-hint";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode as ReactNode } from "../helpers/reference-a";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const unit = "mobile-workspace-tabs-settings";
const base = initialWorkspaceTabPreset.id;
const LABEL_LINE = 16.2;
const tabLabels = {
  status: "Work status",
  "plugin:field-notes": "Field Notes and Observations from the Workspace",
  changes: "Git",
  files: "Files",
  terminal: "Terminal",
  preview: "Browser",
  notes: "Project knowledge",
  "plugin:untitled": "untitled",
};
const tabIds = Object.keys(tabLabels);
/** React's fixture names a row's parts `LIST-TAB-PART`; NSH's shared list names them `LIST-row-TAB`, `LIST-handle-TAB` and `LIST-check-TAB`. */
const listParts = new Map([
  ["row", "row-TAB"],
  ["reorder", "handle-TAB"],
  ["reorder-tooltip", "tooltip-TAB"],
  ["toggle", "check-TAB"],
  ["checkbox", "check-TAB-checkbox"],
  ["label", "check-TAB-label"],
]);
function nativeID(reactID: string) {
  const [, list, rest] = /^(.*-list)-(.+)$/.exec(reactID) ?? [];
  const tab = tabIds.find((id) => rest?.startsWith(`${id}-`));
  const part = tab && listParts.get(rest.slice(tab.length + 1));
  return part ? `${list}-${part.replace("TAB", tab)}` : infoHintID(reactID);
}
const tabID = (frame: string, tab: string, part: string) => `id:${nativeID(`${frame}-list-${tab}-${part}`)}`;
const extensions = "plugin:field-notes,plugin:untitled";

async function play(app: App, state: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${state}`);
  if (!interaction) throw new Error(`Missing interaction: ${state}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press !== undefined) await app.press(`id:${nativeID(step.press)}`);
    else if ("hover" in step && step.hover !== undefined) await app.hover(`id:${nativeID(step.hover)}`);
    else if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${nativeID(step.waitFor)}`);
    else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
  }
}

function expectOrder(app: App, frame: string, ids: string[]) {
  let previousY = -1;
  for (const id of ids) {
    const row = app.layout(tabID(frame, id, "row"));
    expect(row).not.toBeNull();
    expect(row?.y).toBeGreaterThan(previousY);
    previousY = row?.y ?? previousY;
  }
}

function checked(app: App, frame: string, tab: string) {
  return app.accessibility(tabID(frame, tab, "checkbox"))?.checked;
}

describe("MobileWorkspaceTabsSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`frames and rows match React's heights, fills, and texts in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const texts = app.texts();
      const nodes = react.nodes.map((node: ReactNode) => ({ ...node, testID: node.testID === null ? null : nativeID(node.testID) }));
      const heightAround = (reactID: string, lines: number[], inside: number[]) =>
        expectReactHeightAroundLines(app, nodes, nativeID(reactID), { lines, inside });
      for (const { id } of workspaceTabFrames(initialWorkspaceTabPreset)) {
        // The test host has no fonts, so a long name wraps into another number of lines than in React, and only that may
        // change the height of the boxes around it.
        const wrapped = tabIds.map((tab) => {
          const row = `${id}-list-${tab}`;
          const label = heightAround(`${row}-label`, [LABEL_LINE], []);
          for (const part of ["toggle", "row"]) heightAround(`${row}-${part}`, [], [label]);
          return Math.round(label / LABEL_LINE) * LABEL_LINE;
        });
        const boxes = [`${id}-list`, id, `${id}-frame`];
        for (const part of boxes) heightAround(part, [], wrapped);

        const wholeHeights = [`${id}-title`, `${id}-info`, ...tabIds.flatMap((tab) => [`${id}-list-${tab}-reorder`, `${id}-list-${tab}-checkbox`])];
        const parts = [...boxes, ...wholeHeights, ...tabIds.flatMap((tab) => ["row", "toggle", "label"].map((part) => `${id}-list-${tab}-${part}`))];
        for (const part of parts) {
          const native = nativeID(part);
          const expected = nodes.find((node: ReactNode) => node.testID === native);
          expect(expected).toBeDefined();
          expect(app.count(`id:${native}`)).toBe(1);
          if (wholeHeights.includes(part)) {
            expectReactBox({ id: part, height: app.layout(`id:${native}`)?.height }, { id: part, height: expected?.bounds.height });
          }
          expectReactBox({ id: part, fill: app.viewStyle(`id:${native}`)?.backgroundColor ?? null }, { id: part, fill: expected?.background });
          if (expected?.text) expect(texts).toContain(expected.text);
        }
      }
    });
  }

  test("names each control and keeps the only shown tab locked", async () => {
    const app = await openUnit(unit);
    for (const { id } of workspaceTabFrames(initialWorkspaceTabPreset)) {
      expect(app.accessibility(`id:${id}-info-trigger`)).toMatchObject({ role: "button", name: "More information" });
      expectOrder(app, id, tabIds);
      expect(app.count(tabID(id, "plugin:missing", "row"))).toBe(0);
      for (const [tab, name] of Object.entries(tabLabels)) {
        const locked = tab === "plugin:field-notes";
        expect(app.accessibility(tabID(id, tab, "reorder"))).toMatchObject({ role: "button", name: `Drag ${name} to reorder` });
        expect(app.accessibility(tabID(id, tab, "toggle"))).toMatchObject({ role: "button", name, pressed: String(locked) });
        expect(app.accessibility(tabID(id, tab, "checkbox"))).toMatchObject({ role: "checkbox", name, checked: String(locked) });
        expect(app.enabled(tabID(id, tab, "toggle"))).toBe(!locked);
        expect(app.enabled(tabID(id, tab, "checkbox"))).toBe(!locked);
      }
    }
    for (const part of ["checkbox", "toggle"]) {
      await expect(app.press(tabID(base, "plugin:field-notes", part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(checked(app, base, "plugin:field-notes")).toBe("true");
    expect(probeCount(app, `visible:plugin:field-notes:false:${extensions}`)).toBe(0);
  });

  for (const path of ["row-pressed", "checkbox-pressed", "row-keyboard", "checkbox-keyboard"]) {
    test(`${path} toggles visibility once and unlocks the previously last tab`, async () => {
      const app = await openUnit(unit);
      await play(app, path);
      expect(probeCount(app, `visible:status:true:${extensions}`)).toBe(1);
      expect(checked(app, base, "status")).toBe("true");
      expect(app.enabled(tabID(base, "plugin:field-notes", "checkbox"))).toBe(true);

      await app.press(tabID(base, "plugin:field-notes", "checkbox"));
      expect(probeCount(app, `visible:plugin:field-notes:false:${extensions}`)).toBe(1);
      expect(checked(app, base, "plugin:field-notes")).toBe("false");
      expect(app.enabled(tabID(base, "status", "checkbox"))).toBe(false);
    });
  }

  test("Tab reaches the locked tab's reorder handle and skips its visibility controls", async () => {
    const app = await openUnit(unit);
    await play(app, "locked-tab-skipped");
    expect(checked(app, base, "changes")).toBe("true");
    expect(probeCount(app, `visible:changes:true:${extensions}`)).toBe(1);
    expect(probeCount(app, `visible:plugin:field-notes:false:${extensions}`)).toBe(0);
  });

  test("keyboard drop commits one reorder and Escape leaves the order intact", async () => {
    const app = await openUnit(unit);
    await play(app, "reorder-cancelled");
    expectOrder(app, base, tabIds);

    const fresh = await openUnit(unit);
    await play(fresh, "reordered");
    const order = [tabIds[1], tabIds[0], ...tabIds.slice(2)];
    expectOrder(fresh, base, order);
    expect(probeCount(app, `order:${order.join(",")}`)).toBe(0);
    expect(probeCount(fresh, `order:${order.join(",")}`)).toBe(1);
    expect(checked(fresh, base, "plugin:field-notes")).toBe("true");
    expect(checked(fresh, base, "status")).toBe("false");
  });

  test("picking up a row dims it and closes its hint until cancelled", async () => {
    const app = await openUnit(unit);
    await play(app, "picked-up");
    const row = tabID(base, "status", "row");
    expect(Math.abs((app.viewStyle(row)?.effectiveOpacity ?? 1) - 0.6)).toBeLessThan(0.001);
    await app.waitUntil(() => !app.shows(tabID(base, "status", "reorder-tooltip")));
    await app.keyboard.press("escape");
    expect(app.viewStyle(row)?.effectiveOpacity).toBe(1);
    expectOrder(app, base, tabIds);
  });

  test("info opens on press and hover, and the reorder handle has its own hint", async () => {
    const app = await openUnit(unit);
    await play(app, "info-pressed");
    expect(app.texts()).toContain("The tabs of the panel that slides in from the right. Hold a tab here or in the panel to move it. A hidden tab still opens when something asks for it, such as a changed file in the chat.");
    await app.press(`id:${base}-info-trigger`);
    await app.waitUntil(() => !app.shows(`id:${base}-info-popup`));

    const hover = await openUnit(unit);
    await play(hover, "info-dismissed");
    await hover.waitUntil(() => !hover.shows(`id:${base}-info-popup`));
    await play(hover, "reorder-hint");
    expect(hover.texts()).toContain("Drag Work status to reorder");

    const keyboard = await openUnit(unit);
    await play(keyboard, "info-focused");
    await keyboard.keyboard.press("escape");
    await keyboard.waitUntil(() => !keyboard.shows(`id:${base}-info-popup`));
  });

  test("empty settings add all built-ins, and all-hidden settings recover the normalized order", async () => {
    const app = await openUnit(unit);
    for (const [preset, order] of [
      ["defaults", ["status", "changes", "files", "terminal", "preview", "notes"]],
      ["recovered", ["status", "changes", "terminal", "preview", "notes", "files"]],
    ] as const) {
      await play(app, preset);
      const frame = `${unit}-${preset}`;
      expectOrder(app, frame, [...order]);
      expect(app.count(tabID(frame, "plugin:field-notes", "row"))).toBe(0);
      for (const id of order) {
        expect(checked(app, frame, id)).toBe("true");
        expect(app.enabled(tabID(frame, id, "checkbox"))).toBe(true);
      }
    }
  });

  test("Arabic translates the title and mirrors the controls while preserving extension names", async () => {
    const app = await openUnit(unit);
    await play(app, "translated");
    const frame = `${unit}-translated`;
    expect(app.texts()).toContain("علامات تبويب لوحة مساحة العمل");
    expect(app.accessibility(tabID(frame, "plugin:field-notes", "checkbox"))?.name).toBe(tabLabels["plugin:field-notes"]);
    expect(app.layout(tabID(frame, "status", "reorder"))?.x).toBeGreaterThan(app.layout(tabID(frame, "status", "checkbox"))?.x ?? Infinity);
  });
});
