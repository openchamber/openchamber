import { describe, expect, test } from "nsh/test";

import { worktreesViewStates, worktreesViewProject } from "../../src/ui/worktrees-view.states";
import interactions from "../../units/worktrees-view/interactions.json";
import reactDark from "../../units/worktrees-view/react.dark.layout.json";
import reactLight from "../../units/worktrees-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const rendered = worktreesViewStates.filter(({ projectId }) => projectId === worktreesViewProject.id);
const absent = worktreesViewStates.filter(({ projectId }) => projectId !== worktreesViewProject.id);
const translatedLabel = "شجرة عمل جديدة";
const selectProject = `active:${worktreesViewProject.id}`;
const openDialog = `dialog:true:${worktreesViewProject.id}`;

describe("WorktreesView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws each visible frame and action at React's height and fill in ${scheme}`, async () => {
      const app = await openUnit("worktrees-view", { colorScheme: scheme });
      await app.waitFor("id:worktrees-view-base-new");
      const ids = rendered.flatMap(({ id }) => [`${id}-frame`, id, `${id}-new`]);
      for (const id of ids) {
        expect(react.nodes.filter((node: { testID: string | null }) => node.testID === id)).toHaveLength(1);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      expectHeightsAndFills(app, react, ids);
    });
  }

  test("draws the translated text and names each enabled button with it", async () => {
    const app = await openUnit("worktrees-view");
    await app.waitFor("id:worktrees-view-rtl-new");
    const texts = app.texts();
    expect(texts.filter((text) => text === translatedLabel)).toHaveLength(rendered.length);
    for (const { id } of rendered) {
      const expected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${id}-new`);
      expect(expected?.text).toBe(translatedLabel);
      expect(app.accessibility(`id:${id}-new`)).toMatchObject({ role: "button", name: translatedLabel });
      expect(app.enabled(`id:${id}-new`)).toBe(true);
    }
  });

  for (const { id } of absent) {
    test(`has no view or action with ${id}`, async () => {
      const app = await openUnit("worktrees-view", {}, { state: id });
      await app.waitFor(`id:${id}-frame`);
      expect(app.count(`id:${id}`)).toBe(0);
      expect(app.accessibility(`id:${id}-new`)).toBeNull();
      await expect(app.press(`id:${id}-new`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
      await app.keyboard.press("tab");
      await app.keyboard.press("return");
      expect(probeCount(app, selectProject)).toBe(0);
      expect(probeCount(app, openDialog)).toBe(0);
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("worktrees-view", {}, { state: from });
      const button = `id:${from}-new`;
      await app.waitFor(button);
      const initialFill = app.viewStyle(button)?.backgroundColor;
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const requested = steps.some((step) => "waitFor" in step && step.waitFor);
      expect(app.count(`id:${from}-dialog-requested`)).toBe(requested ? 1 : 0);
      expect(probeCount(app, selectProject)).toBe(requested ? 1 : 0);
      expect(probeCount(app, openDialog)).toBe(requested ? 1 : 0);
      if (steps.some((step) => "hover" in step)) {
        expect(app.viewStyle(button)?.backgroundColor).not.toBe(initialFill);
      }
    });
  }
});
