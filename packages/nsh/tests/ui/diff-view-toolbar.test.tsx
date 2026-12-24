import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { diffViewToolbarStates } from "../../src/ui/diff-view-toolbar.states";
import interactions from "../../units/diff-view-toolbar/interactions.json";
import reactDark from "../../units/diff-view-toolbar/react.dark.layout.json";
import reactLight from "../../units/diff-view-toolbar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "diff-view-toolbar";
const base = `${unit}-base`;
const narrow = `${unit}-narrow`;
const selected = `${unit}-selected`;
const empty = `${unit}-empty`;
const selector = (id: string) => `id:${id}`;
const part = (id: string, suffix: string) => selector(`${id}-${suffix}`);
const triggerLabel = "Options d’affichage du diff";
const itemLabels = {
  walkthrough: "Parcours",
  wrap: "Retour à la ligne",
  whitespace: "Masquer les changements d’espacement",
  layout: "Vue côte à côte",
};
const keys = new Map([
  ["ArrowDown", "down"], ["Enter", "return"], ["Escape", "escape"], ["Tab", "tab"],
  [" ", "space"], ["Control+n", "ctrl+n"], ["Control+p", "ctrl+p"],
]);

async function openState(state: string) {
  const app = await openUnit(unit, {}, { state });
  await app.waitFor(selector(state));
  return app;
}

async function choose(app: App, state: string, item: string) {
  await app.press(part(state, "trigger"));
  await app.waitFor(part(state, item));
  await app.press(part(state, item));
  await app.waitUntil(() => !app.shows(part(state, item)));
}

function expectMenuItem(app: App, state: string, item: keyof typeof itemLabels) {
  expect(app.accessibility(part(state, item))).toMatchObject({
    name: itemLabels[item], role: "menuitem", disabled: false,
  });
}

describe("DiffViewToolbar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every toolbar with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(selector(base));
      for (const state of diffViewToolbarStates) {
        const ids = [`${state.id}-frame`, state.id];
        if (state.props?.hasFiles !== false) ids.push(`${state.id}-trigger`);
        if (state.child) ids.push(`${state.id}-review`);
        if (state.child === "fit-example") ids.push(`${state.id}-path`);
        if (state.props?.showWalkthroughButton && state.child === "fit-example" && state.fit !== "walkthrough-in-menu") {
          ids.push(`${state.id}-walkthrough-inline`);
        }
        for (const id of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
          expect(expected?.testID).toBe(id);
          expectReactBox({ id, height: app.layout(selector(id))?.height, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, {
            id, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(base));
    const texts = app.texts();
    expect(texts).toContain("Revue IA");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const story of interactions) {
    test(story.id, async () => {
      const app = await openState(story.from);
      for (const step of story.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("focus" in step && step.focus) {
          expect(step.focus).toBe(`${selected}-trigger`);
          await app.keyboard.press("tab");
        }
        if ("key" in step && step.key) {
          const key = keys.get(step.key);
          if (!key) throw new Error(`Unknown toolbar test key: ${step.key}`);
          await app.keyboard.press(key);
        }
        if (step.waitFor) await app.waitFor(selector(step.waitFor));
      }

      switch (story.id) {
        case `${unit}-menu-unselected`:
          expect(app.accessibility(part(base, "trigger"))?.expanded).toBe(true);
          for (const item of ["wrap", "whitespace", "layout"] as const) {
            expectMenuItem(app, base, item);
            expect(app.shows(part(base, `${item}-check`))).toBe(false);
          }
          expect(app.shows(part(base, "walkthrough"))).toBe(false);
          break;
        case `${unit}-menu-selected`:
          for (const item of ["wrap", "whitespace", "layout"] as const) {
            expectMenuItem(app, selected, item);
            expect(app.shows(part(selected, `${item}-check`))).toBe(true);
          }
          break;
        case `${unit}-menu-mobile`:
          expectMenuItem(app, story.from, "whitespace");
          expect(app.shows(part(story.from, "layout"))).toBe(false);
          break;
        case `${unit}-menu-rtl`:
          expectMenuItem(app, story.from, "layout");
          expect(app.shows(part(story.from, "walkthrough"))).toBe(false);
          expect(app.accessibility(part(story.from, "walkthrough-inline"))).toMatchObject({ role: "button", name: "Parcours" });
          break;
        case `${unit}-menu-overflow`:
          expectMenuItem(app, narrow, "walkthrough");
          expect(app.shows(part(narrow, "walkthrough-inline"))).toBe(false);
          expect(app.layout(part(narrow, "walkthrough"))?.y).toBeLessThan(app.layout(part(narrow, "wrap"))?.y ?? 0);
          break;
        case `${unit}-menu-overflow-no-walkthrough`:
          expectMenuItem(app, story.from, "wrap");
          expect(app.shows(part(story.from, "walkthrough"))).toBe(false);
          break;
        case `${unit}-options-tooltip`:
          expect(app.texts()).toContain(triggerLabel);
          expect(app.shows(part(base, "wrap"))).toBe(false);
          break;
        case `${unit}-wrap-chosen`:
          expect(probeCount(app, `${base}:wrap:false`)).toBe(1);
          expect(probeCount(app, `${base}:wrap:true`)).toBe(0);
          break;
        case `${unit}-layout-chosen`:
          expect(probeCount(app, `${selected}:layout:unified`)).toBe(1);
          break;
        case `${unit}-walkthrough-chosen`:
          expect(probeCount(app, `${narrow}:walkthrough`)).toBe(1);
          break;
        case `${unit}-trigger-focused`:
          expect(app.accessibility(part(selected, "trigger"))).toMatchObject({ name: triggerLabel, role: "button", disabled: false });
          expect(app.shows(part(selected, "wrap"))).toBe(false);
          break;
        case `${unit}-keyboard-highlight`:
          expect(app.viewStyle(part(selected, "whitespace"))?.backgroundColor ?? null).not.toBeNull();
          expect(app.viewStyle(part(selected, "wrap"))?.backgroundColor ?? null).toBeNull();
          break;
        case `${unit}-keyboard-control-highlight`:
          expect(app.viewStyle(part(selected, "wrap"))?.backgroundColor ?? null).not.toBeNull();
          expect(app.viewStyle(part(selected, "whitespace"))?.backgroundColor ?? null).toBeNull();
          break;
        case `${unit}-keyboard-space-open`:
          expect(app.accessibility(part(selected, "trigger"))?.expanded).toBe(true);
          break;
        case `${unit}-keyboard-chosen`:
          expect(probeCount(app, `${selected}:whitespace:false`)).toBe(1);
          break;
        case `${unit}-keyboard-cancelled`:
          await app.waitUntil(() => !app.shows(part(selected, "wrap")));
          expect(probeCount(app, `${selected}:wrap:true`)).toBe(0);
          await app.keyboard.press("return");
          await app.waitFor(part(selected, "wrap"));
          break;
      }
    });
  }

  test("keeps the review action in the toolbar while menu state changes", async () => {
    const app = await openState(base);
    const review = part(base, "review");
    const inRow = `${selector(base)} >> ${review}`;
    expect(app.count(inRow)).toBe(1);
    expect(app.accessibility(review)).toMatchObject({ role: "button", name: "Revue IA", disabled: false });
    const before = app.layout(review);
    await app.press(part(base, "trigger"));
    await app.waitFor(part(base, "wrap"));
    expect(app.count(inRow)).toBe(1);
    expect(app.layout(review)).toEqual(before);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(part(base, "wrap")));
    await app.press(review);
    expect(probeCount(app, `${base}:review`)).toBe(1);
  });

  test("omits view options without files and does not fire the disabled child", async () => {
    const app = await openState(empty);
    const review = part(empty, "review");
    expect(app.shows(part(empty, "trigger"))).toBe(false);
    expect(app.accessibility(review)).toMatchObject({ role: "button", name: "Revue IA", disabled: true });
    await expect(app.press(review)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${empty}:review`)).toBe(0);
  });

  test("dispatches the other wrap, whitespace and layout values on selection", async () => {
    const app = await openState(base);
    await choose(app, base, "whitespace");
    await choose(app, base, "layout");
    expect(probeCount(app, `${base}:whitespace:true`)).toBe(1);
    expect(probeCount(app, `${base}:layout:side-by-side`)).toBe(1);
    expect(app.accessibility(part(base, "trigger"))?.expanded ?? false).toBe(false);

    const mobile = `${unit}-mobile`;
    const mobileApp = await openState(mobile);
    await choose(mobileApp, mobile, "wrap");
    expect(probeCount(mobileApp, `${mobile}:wrap:true`)).toBe(1);
  });

  test("a finger held on the menu button shows its hint, and lifting it opens the menu in its place, as React's menus open on mouse down", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} }, { state: base });
    await app.waitFor(selector(base));
    await app.dragAndHold(part(base, "trigger"), { x: 0 }, { hold: 650 });
    expect(app.texts()).toContain(triggerLabel);
    expect(app.texts()).not.toContain(itemLabels.wrap);
    await app.drop();
    await app.clock?.runFor(400);
    expect(app.texts()).toContain(itemLabels.wrap);
    expect(app.texts()).not.toContain(triggerLabel);
  });
});
