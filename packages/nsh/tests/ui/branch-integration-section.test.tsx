import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { branchIntegrationRemote, branchIntegrationSectionStates } from "../../src/ui/branch-integration-section.states";
import reactDark from "../../units/branch-integration-section/react.dark.layout.json";
import reactLight from "../../units/branch-integration-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const UNIT = "branch-integration-section";
const NARROW = `${UNIT}-narrow`;
const part = (state: string, name: string) => `id:${UNIT}-${state}-${name}`;
const search = (state: string) => `${part(state, "branches-root")} >> label:Search branches...`;
const local = { kind: "local", branch: "release", label: "release" };
const probeTarget = (app: App, state: string, target: typeof local | typeof branchIntegrationRemote) =>
  probeCount(app, `${UNIT}-${state}:target:${JSON.stringify(target)}`);

function expectButton(app: App, state: string, name: string, label: string) {
  expect(app.accessibility(part(state, name))).toMatchObject({ role: "button", name: label });
}

/** The two operation tiles stand side by side, so only the longer description adds height. The summary has 12 px above and below its text. */
function heightAroundNarrowTexts(heightOf: (testID: string) => number | undefined) {
  const text = (name: string) => heightOf(`${NARROW}-${name}`) ?? 0;
  return heightAroundTexts(heightOf(NARROW), [
    { height: Math.max(text("merge-description"), text("rebase-description")), line: 17 },
    { height: text("picker-label"), line: 18 },
    { height: text("summary") - 24, line: 18 },
  ]);
}

describe("BranchIntegrationSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of branchIntegrationSectionStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        const reactHeight = (testID: string) => react.nodes.find((node: { testID: string | null }) => node.testID === testID)?.bounds.height;
        const around = (heightOf: (testID: string) => number | undefined) =>
          id === NARROW ? heightAroundNarrowTexts(heightOf) : heightOf(id);
        expectReactBox({ id, height: around((testID) => app.layout(`id:${testID}`)?.height), fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: around(reactHeight), fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts().join("").replace(/\s+/g, "");
    for (const node of reactLight.nodes) {
      if (node.text?.trim()) expect(texts).toContain(node.text.replace(/\s+/g, ""));
    }
  });

  test("a long branch name ends before the arrow of the picker", async () => {
    const app = await openUnit(UNIT);
    const picker = app.layout(part("narrow", "picker"));
    const name = app.layout(`${part("narrow", "picker")} >> text:${app.accessibility(part("narrow", "picker"))?.name}`);
    if (!picker || !name) throw new Error("The narrow picker is not drawn");
    // 10 px of padding, the 16 px arrow and the 6 px gap before it.
    expect(name.x + name.width).toBeLessThanOrEqual(picker.x + picker.width - 32);
  });

  test("opens from the keyboard, preserves the default branch and merges it once", async () => {
    const app = await openUnit(`${UNIT}-dialog`);
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "Update branch",
      description: "Choose how to bring another branch into main.",
    });
    expectButton(app, "dialog", "close", "Close");
    expectButton(app, "dialog", "cancel", "Cancel");
    await app.press(part("dialog", "cancel"));
    await app.waitUntil(() => !app.shows(part("dialog", "dialog")));
    expectButton(app, "dialog", "trigger", "Merge/Rebase");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitFor(part("dialog", "dialog"));
    expectButton(app, "dialog", "picker", "release");
    expectButton(app, "dialog", "confirm", "Merge");
    await app.press(part("dialog", "confirm"));
    expect(probeCount(app, `${UNIT}-dialog:merge`)).toBe(1);
    expect(probeTarget(app, "dialog", local)).toBe(1);
    await app.press(part("dialog", "close"));
    await app.waitUntil(() => !app.shows(part("dialog", "dialog")));
  });

  test("a remote result keeps its remote name, source and destination when rebased", async () => {
    const app = await openUnit(`${UNIT}-picker`);
    expect(app.accessibility(part("picker", "picker"))?.expanded).toBe(true);
    const list = JSON.stringify(app.accessibility(part("picker", "branches-root")));
    expect(list).toContain('"role":"listbox"');
    expect(list).toContain('"role":"option"');
    expect(list).toContain('"name":"Search branches..."');
    expect(list).toContain(`"name":"${branchIntegrationRemote.label}"`);
    expect(app.shows(part("picker", "branches-local-main"))).toBe(false);
    await app.type(search("picker"), "upstream");
    expect(app.shows(part("picker", "branches-local-release"))).toBe(false);
    await app.press(part("picker", `branches-remote-${branchIntegrationRemote.label}`));
    expectButton(app, "picker", "picker", branchIntegrationRemote.label);
    expectButton(app, "picker", "rebase", "Rebase Replay your commits on top of the selected branch.");
    await app.press(part("picker", "rebase"));
    expect(app.texts()).toContain("Branch to rebase onto");
    expectButton(app, "picker", "confirm", "Rebase");
    await app.press(part("picker", "confirm"));
    expect(probeCount(app, `${UNIT}-picker:rebase`)).toBe(1);
    expect(probeTarget(app, "picker", branchIntegrationRemote)).toBe(1);
    expectButton(app, "picker", "reset", "Reset");
    await app.press(part("picker", "reset"));
    expectButton(app, "picker", "picker", "Select Branch");
    expectButton(app, "picker", "confirm", "Merge");
  });

  test("the confirmation action is reachable by scrolling in a short dialog", async () => {
    const app = await openUnit(`${UNIT}-dialog`, { width: 520, height: 260 });
    await app.scroll(part("dialog", "title"), 240);
    await app.press(part("dialog", "confirm"));
    expect(probeCount(app, `${UNIT}-dialog:merge`)).toBe(1);
  });

  test("arrows and Ctrl+N/P navigate the results, Enter selects and Escape clears the query", async () => {
    const app = await openUnit(`${UNIT}-picker`);
    await app.keyboard.press("end");
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("up");
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("return");
    expectButton(app, "picker", "picker", "release");
    await app.press(part("picker", "picker"));
    await app.type(search("picker"), "zzzzzz");
    await app.waitFor(part("picker", "branches-empty"));
    expect(app.texts()).toContain("No branches found.");
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(part("picker", "branches-root")));
    expect(app.accessibility(part("picker", "picker"))?.expanded).toBe(false);
    await app.press(part("picker", "picker"));
    expect(app.value(search("picker"))).toBe("");
  });

  test("disabled triggers and actions never call a handler", async () => {
    const app = await openUnit(UNIT);
    expectButton(app, "bare", "merge", "Merge Create a merge commit and preserve branch history.");
    expectButton(app, "bare", "confirm", "Merge");
    for (const [state, name] of [
      ["disabled", "trigger"], ["busy-trigger", "trigger"], ["bare", "confirm"],
      ["remote-default", "reset"], ["remote-default", "confirm"],
    ]) {
      const selector = part(state, name);
      expect(app.accessibility(selector)?.disabled).toBe(true);
      await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${UNIT}-${state}:merge`)).toBe(0);
      expect(probeCount(app, `${UNIT}-${state}:rebase`)).toBe(0);
      expect(app.shows(part(state, "dialog"))).toBe(false);
    }
  });

  test("hovering the trigger shows the branch update hint", async () => {
    const app = await openUnit(UNIT);
    await app.hover(part("base", "trigger"));
    await app.waitFor(part("base", "tooltip"));
    expect(app.texts()).toContain("Update this branch from another branch.");
    expect(app.shows(part("base", "dialog"))).toBe(false);
  });

  test("a dialog rejects Escape and the close button while the operation is still running", async () => {
    const app = await openUnit(`${UNIT}-dialog-rebasing`);
    expect(app.texts()).toContain("Rebasing In Progress");
    await app.keyboard.press("escape");
    expect(app.shows(part("dialog-rebasing", "dialog"))).toBe(true);
    await app.press(part("dialog-rebasing", "close"));
    expect(app.shows(part("dialog-rebasing", "dialog"))).toBe(true);
    expect(probeCount(app, `${UNIT}-dialog-rebasing:complete`)).toBe(0);
  });

  for (const [state, label, status] of [
    ["dialog-done", "Done", "Operation Completed"],
    ["dialog-error", "Close", "Operation Failed"],
  ] as const) {
    test(`${status} has a completion action that reports once`, async () => {
      const app = await openUnit(`${UNIT}-${state}`);
      expect(app.texts()).toContain(status);
      expectButton(app, state, "complete", label);
      await app.press(part(state, "complete"));
      await app.waitUntil(() => !app.shows(part(state, "dialog")));
      expect(probeCount(app, `${UNIT}-${state}:complete`)).toBe(1);
    });
  }

  test("long operation logs open scrolled to the latest entry", async () => {
    const app = await openUnit(`${UNIT}-overflow-log`);
    await app.waitUntil(() => app.layout(part("overflow-log", "log-14"))?.clipped === false);
    expect(app.layout(part("overflow-log", "log-0"))?.clipped).toBe(true);
    expect(app.layout(part("overflow-log", "log"))?.height).toBe(192);
  });
});
