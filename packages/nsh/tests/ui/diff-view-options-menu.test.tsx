import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { diffViewOptionsItems, diffViewOptionsMenuStates } from "../../src/ui/diff-view-options-menu.states";
import interactions from "../../units/diff-view-options-menu/interactions.json";
import reactDark from "../../units/diff-view-options-menu/react.dark.layout.json";
import reactLight from "../../units/diff-view-options-menu/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = async (app: App, id: string, item: string) => {
  await app.press(`id:${id}`);
  await app.waitFor(`id:${id}-${item}`);
};

async function play(app: App, id: string) {
  const scenario = interactions.find((entry) => entry.id === id);
  if (!scenario) throw new Error(`Missing interaction: ${id}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

describe("DiffViewOptionsMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every trigger is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("diff-view-options-menu", { colorScheme: scheme });
      for (const { id } of diffViewOptionsMenuStates) {
        const frame = `${id}-frame`;
        if (!react.nodes.some((node: { testID: string | null }) => node.testID === frame)) throw new Error(`Missing React frame: ${frame}`);
        expect(app.count(`id:${frame}`)).toBe(1);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React options trigger: ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  for (const state of diffViewOptionsMenuStates) {
    test(`${state.id} opens with the expected rows`, async () => {
      const app = await openUnit("diff-view-options-menu");
      await play(app, `${state.id}-open`);
      for (const item of diffViewOptionsItems(state)) expect(app.count(`id:${state.id}-${item}`)).toBe(1);
    });
  }

  test("a finger held on the options button shows its hint, and lifting opens the menu", async () => {
    const app = await openUnit("diff-view-options-menu", { platform: "ios", clock: {} });
    const [{ id }] = diffViewOptionsMenuStates;
    await app.dragAndHold(`id:${id}`, { x: 0 }, { hold: 500 });
    expect(app.shows(`id:${id}-tooltip`)).toBe(false);
    await app.clock?.runFor(150);
    expect(app.shows(`id:${id}-tooltip`)).toBe(true);
    await app.drop();
    await app.waitFor("role:menu");
    await app.waitFor(`id:${id}-tooltip`, { state: "gone" });
  });

  test("the trigger is a button named View options and opens the menu", async () => {
    const app = await openUnit("diff-view-options-menu");
    expect(app.accessibility("id:options-basic")).toMatchObject({ role: "button", label: t("diffView.actions.viewOptions") });
    await open(app, "options-basic", "wrap");
    expect(app.shows("id:options-basic-side-by-side")).toBe(true);
    expect(app.shows("id:options-basic-unreviewed")).toBe(false);
    expect(app.shows("id:options-basic-expand")).toBe(false);
  });

  test("wrap, whitespace and layout report once and show their checks", async () => {
    const app = await openUnit("diff-view-options-menu");
    await open(app, "options-all", "wrap");
    expect(app.shows("id:options-all-wrap-check")).toBe(true);
    expect(app.shows("id:options-all-whitespace-check")).toBe(true);
    expect(app.shows("id:options-all-side-by-side-check")).toBe(true);
    await app.press("id:options-all-side-by-side");
    expect(probeCount(app, "options-all:layout:unified")).toBe(1);
    await open(app, "options-basic", "wrap");
    expect(app.shows("id:options-basic-wrap-check")).toBe(false);
    await app.press("id:options-basic-side-by-side");
    expect(probeCount(app, "options-basic:layout:side-by-side")).toBe(1);
    await open(app, "options-basic", "wrap");
    await app.press("id:options-basic-wrap");
    expect(probeCount(app, "options-basic:wrap")).toBe(1);
    await open(app, "options-basic", "whitespace");
    await app.press("id:options-basic-whitespace");
    expect(probeCount(app, "options-basic:whitespace")).toBe(1);
  });

  test("the checkable filters toggle to the other value and the expand item names what it does", async () => {
    const app = await openUnit("diff-view-options-menu");
    await open(app, "options-all", "unreviewed");
    expect(app.accessibility("id:options-all-unreviewed")?.checked).toBe("true");
    expect(app.accessibility("id:options-all-all-repositories")?.checked).toBe("false");
    expect(app.texts()).toContain(t("diffView.actions.collapseAll"));
    await app.press("id:options-all-unreviewed");
    expect(probeCount(app, "options-all:unreviewed:false")).toBe(1);
    await open(app, "options-all", "walkthrough");
    await app.press("id:options-all-walkthrough");
    expect(probeCount(app, "options-all:walkthrough")).toBe(1);
  });

  test("a folded review step adds the review and walkthrough items; a running review is disabled", async () => {
    const app = await openUnit("diff-view-options-menu");
    await open(app, "options-folded", "review");
    expect(app.texts()).toContain(t("chat.work.reviewHint.aiReview"));
    expect(app.texts()).toContain(t("diffView.actions.expandAll"));
    await app.press("id:options-folded-review");
    expect(probeCount(app, "options-folded:review")).toBe(1);
    await open(app, "options-folded", "walkthrough");
    await app.press("id:options-folded-walkthrough");
    expect(probeCount(app, "options-folded:folded-walkthrough")).toBe(1);
    await open(app, "options-submitting", "review");
    expect(app.accessibility("id:options-submitting-review")?.disabled).toBe(true);
    await expect(app.press("id:options-submitting-review")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "options-submitting:review")).toBe(0);
  });

  test("Escape closes the menu without running an item", async () => {
    const app = await openUnit("diff-view-options-menu");
    await play(app, "options-basic-escape");
    await app.waitFor("id:options-basic-wrap", { state: "gone" });
    expect(probeCount(app, "options-basic:wrap")).toBe(0);
  });

  test("the keyboard reopens the menu from its trigger after Escape returns focus", async () => {
    const app = await openUnit("diff-view-options-menu");
    await play(app, "options-basic-keyboard");
    expect(app.shows("id:options-basic-wrap")).toBe(true);
    expect(probeCount(app, "options-basic:wrap")).toBe(0);
  });

  test("hover shows the options tooltip without opening the menu", async () => {
    const app = await openUnit("diff-view-options-menu");
    await play(app, "options-basic-tooltip");
    expect(app.texts()).toContain(t("diffView.actions.viewOptions"));
    expect(app.shows("id:options-basic-wrap")).toBe(false);
  });

  test("an unfolded review and a missing expand callback hide their respective items", async () => {
    const app = await openUnit("diff-view-options-menu");
    await play(app, "options-review-unfolded-open");
    for (const item of ["review", "walkthrough", "expand", "side-by-side"]) {
      expect(app.shows(`id:options-review-unfolded-${item}`)).toBe(false);
    }
  });

  for (const [scenario, args] of [
    ["options-walkthrough-override-selected", "options-walkthrough-override:walkthrough"],
    ["options-all-repositories-selected", "options-all:all-repositories:true"],
    ["options-folded-expand-selected", "options-folded:expand"],
  ] as const) {
    test(scenario, async () => {
      const app = await openUnit("diff-view-options-menu");
      await play(app, scenario);
      expect(probeCount(app, args)).toBe(1);
      expect(probeCount(app, "options-walkthrough-override:folded-walkthrough")).toBe(0);
    });
  }
});
