import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { relatedTrackerItemStates, trackerItemMetaStates } from "../../src/ui/tracker-item-meta.states";
import theme from "../../theme/themes/openchamber.theme.json";
import reactDark from "../../units/tracker-item-meta/react.dark.layout.json";
import reactLight from "../../units/tracker-item-meta/react.light.layout.json";
import { heightAroundTexts } from "../helpers/wrapped-text";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  states?: { hover?: { color: string } };
};

const unit = "tracker-item-meta";
const full = "tracker-item-meta-full";
const fullParent = `${full}-parent`;
const staticParent = "tracker-item-meta-parent-static-parent";
const nextParent = "tracker-item-meta-narrow-parent";
const [withAssignee, withoutAssignee] = relatedTrackerItemStates;
const parent = trackerItemMetaStates.find(({ id }) => id === full)?.parent;
const showUkrainian = `${unit}-show-ukrainian`;

function referenceNode(nodes: readonly ReferenceNode[], id: string) {
  const node = nodes.find(({ testID }) => testID === id);
  if (!node) throw new Error(`React did not draw ${id}`);
  return node;
}

describe("TrackerItemMeta", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each state has React's height, fill and tagged cell text, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const nodes: readonly ReferenceNode[] = react.nodes;
      for (const { id } of [...trackerItemMetaStates, ...relatedTrackerItemStates]) {
        for (const part of [id, `${id}-frame`]) {
          const selector = `id:${part}`;
          const expected = referenceNode(nodes, part);
          const wrapped = `${id}-field-0-value`;
          const around = (height: number | undefined, text: number | undefined) =>
            id === "tracker-item-meta-narrow" ? heightAroundTexts(height, [{ height: text, line: 18 }]) : height;
          expectReactBox({ id: part, count: expected.bounds.height === 0 ? 1 : app.count(selector), height: around(app.layout(selector)?.height, app.layout(`id:${wrapped}`)?.height), fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: part, count: 1, height: around(expected.bounds.height, nodes.find(({ testID }) => testID === wrapped)?.bounds.height) ?? 0, fill: expected.background,
          });
        }
      }
      for (const node of nodes) {
        if (!node.testID?.match(/-field-\d+-(label|value)$|-(identifier|title|assignee)$/) || !node.text) continue;
        expect({ id: node.testID, text: app.accessibility(`id:${node.testID}`)?.name }).toEqual({ id: node.testID, text: node.text });
      }
    });
  }

  test("draws each provider field as a label and value row when the capability is on", async () => {
    const id = `${unit}-fields`;
    const app = await openUnit(unit, {}, { state: id });
    expect(app.texts()).toEqual(["Group", "Acme", "Priority", "High", "Story points", "5", "Due date", "2026-12-01"]);
    for (const [index, label, value] of [[0, "Story points", "5"], [1, "Due date", "2026-12-01"]] as const) {
      const labelCell = `id:${id}-field-${index}-label`;
      const valueCell = `id:${id}-field-${index}-value`;
      expect(app.accessibility(labelCell)?.name).toBe(label);
      expect(app.accessibility(valueCell)?.name).toBe(value);
      expect(app.layout(labelCell)?.y).toBe(app.layout(valueCell)?.y);
    }
  });

  for (const state of ["no-fields", "missing-fields", "empty-fields"]) {
    test(`omits provider fields in ${state}`, async () => {
      const app = await openUnit(unit, {}, { state: `${unit}-${state}` });
      expect(app.texts()).toEqual(["Group", "Acme", "Priority", "High"]);
    });
  }

  test("omits priority when unsupported or none and renders no rows for empty metadata", async () => {
    const disabled = await openUnit(unit, {}, { state: `${unit}-no-priority` });
    expect(disabled.texts()).toEqual(["Assignee", "Grace Hopper", "Group", "Acme"]);
    const empty = await openUnit(unit, {}, { state: `${unit}-empty` });
    expect(empty.texts()).toEqual([]);
    expect(empty.layout(`id:${unit}-empty`)?.height ?? 0).toBe(0);
  });

  test("shows the team, labels and updated value, and hides the parent's assignee by default", async () => {
    const app = await openUnit(unit, {}, { state: full });
    expect(app.texts()).toEqual([
      "Parent", "ENG-40", parent?.title, "Assignee", "Ada Lovelace", "Team", "Engineering", "Priority", "Urgent",
      "Story points", "5", "Due date", "2026-12-01", "Updated", "2 hours ago", "Labels", "bug", "needs triage",
    ]);
  });

  test("an openable row has a button name from its displayed text and passes the whole issue once", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(`id:${fullParent}`)).toMatchObject({
      role: "button", name: `ENG-40 ${parent?.title}`, disabled: false,
    });
    expect(app.accessibility(`id:${withAssignee.id}`)).toMatchObject({
      role: "button", name: "ENG-40 Update the tracker guide Lin Chen", disabled: false,
    });
    expect(app.count(`id:${withoutAssignee.id}-assignee`)).toBe(0);
    expect(app.accessibility(`id:${withoutAssignee.id}`)?.role ?? null).toBe(null);
    await app.press(`id:${fullParent}`);
    expect(probeCount(app, `${full}:open:${JSON.stringify(parent)}`)).toBe(1);
    expect(app.viewStyle(`id:${fullParent}`)?.backgroundColor ?? null).toBe(null);
    await app.press(`id:${withAssignee.id}`);
    expect(probeCount(app, `${withAssignee.id}:open:${JSON.stringify(withAssignee.issue)}`)).toBe(1);
  });

  test("Tab focuses the actionable parent and skips the static row; Enter and Space each open once", async () => {
    const app = await openUnit(unit);
    const call = `${full}:open:${JSON.stringify(parent)}`;
    expect(app.accessibility(`id:${staticParent}`)?.role ?? null).toBe(null);
    await app.keyboard.press("tab");
    // React gives a button with keyboard focus the hover fill (:focus-visible in design-system.css).
    const focusFill = theme.cssVars.light["interactive-hover"];
    expectReactBox({ id: fullParent, fill: app.viewStyle(`id:${fullParent}`)?.backgroundColor ?? null }, { id: fullParent, fill: focusFill });
    expect(probeCount(app, call)).toBe(0);
    await app.keyboard.press("enter");
    expect(probeCount(app, call)).toBe(1);
    expectReactBox({ id: fullParent, fill: app.viewStyle(`id:${fullParent}`)?.backgroundColor ?? null }, { id: fullParent, fill: focusFill });
    await app.keyboard.press("space");
    expect(probeCount(app, call)).toBe(2);
    await app.keyboard.press("tab");
    expect(app.viewStyle(`id:${fullParent}`)?.backgroundColor ?? null).toBe(null);
    expect(app.viewStyle(`id:${staticParent}`)?.backgroundColor ?? null).toBe(null);
    expectReactBox({ id: nextParent, fill: app.viewStyle(`id:${nextParent}`)?.backgroundColor ?? null }, { id: nextParent, fill: focusFill });
  });

  test("only the actionable row changes its title color on hover", async () => {
    const app = await openUnit(unit);
    const titleColor = (row: string) => app.spanStyle(`id:${row} >> text:${parent?.title}`).color;
    const normal = titleColor(fullParent);
    const staticColor = titleColor(staticParent);
    await app.hover(`id:${fullParent}`);
    const hover = referenceNode(reactLight.nodes, fullParent).states?.hover?.color;
    expect(hover).not.toBe(normal);
    await app.waitUntil(() => titleColor(fullParent) === hover);
    await app.hover(`id:${staticParent}`);
    expect(titleColor(staticParent)).toBe(staticColor);
    expect(probeCount(app, `${full}:open:${JSON.stringify(parent)}`)).toBe(0);
  });

  test("updates the provider-specific labels after the fixture switches language", async () => {
    const app = await openUnit(unit);
    await app.press(`id:${showUkrainian}`);
    await app.waitFor(`id:${unit}-ukrainian`);
    expect(app.count(`id:${full} >> text:Команда`)).toBe(1);
    expect(app.count(`id:${full} >> text:Пріоритет`)).toBe(1);
    expect(app.count(`id:${full} >> text:Engineering`)).toBe(1);
    expect(app.count(`id:${full} >> text:Team`)).toBe(0);
  });
});
