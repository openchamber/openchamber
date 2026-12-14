import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  BRANCH_ERROR,
  COMMIT_ACTIONS_DIRECTORY,
  COMMIT_ACTIONS_UNIT,
  LONG_BRANCH,
  commitEntry,
} from "../../src/ui/use-commit-actions.states";
import interactions from "../../units/use-commit-actions/interactions.json";
import reactDark from "../../units/use-commit-actions/react.dark.layout.json";
import reactLight from "../../units/use-commit-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const idle = "use-commit-actions-idle";
const empty = "use-commit-actions-branch-empty";
const commitTarget = `${COMMIT_ACTIONS_DIRECTORY}:${commitEntry.hash}`;
const created = `branch:${COMMIT_ACTIONS_DIRECTORY}:release/next:${commitEntry.hash}`;
const reference = { light: reactLight, dark: reactDark };

function expectButton(app: App, id: string, name: string, disabled = false) {
  const control = app.accessibility(`id:${id}`);
  expect(control?.role).toBe("button");
  expect(control?.name).toBe(name);
  expect(control?.disabled).toBe(disabled);
}

async function expectDisabledPress(app: App, id: string) {
  expect(app.enabled(`id:${id}`)).toBe(false);
  await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
}

const confirmation = {
  checkout: ["Checkout", "Check out this commit as detached HEAD?"],
  "cherry-pick": ["Cherry-pick", "Cherry-pick this commit onto the current branch?"],
  revert: ["Revert", "Stage a revert of this commit?"],
  soft: ["Reset...", "Soft reset — HEAD moves, staged changes preserved."],
  mixed: ["Reset...", "Mixed reset — HEAD moves, changes unstaged."],
  hard: ["Reset...", "Hard reset — HEAD moves, all uncommitted changes permanently discarded."],
} as const;

const confirmedActions = ["checkout", "cherry-pick", "revert", "soft", "mixed", "hard"] as const;

const operations = {
  checkout: `checkout:${commitTarget}`,
  "cherry-pick": `cherry-pick:${commitTarget}`,
  revert: `revert:${commitTarget}`,
  soft: `reset:${commitTarget}:soft:false`,
  mixed: `reset:${commitTarget}:mixed:false`,
  hard: `reset:${commitTarget}:hard:true`,
};

async function replay(scenario: (typeof interactions)[number]) {
  const app = await openUnit(scenario.from);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    if ("key" in step && step.key === "Escape") await app.keyboard.press("escape");
    if ("key" in step && step.key === "Enter") await app.keyboard.press("return");
  }
  return app;
}

function expectBranch(app: App, state: string, value: string) {
  expect(app.shows(`id:${state}-branch`)).toBe(true);
  expect(app.value(`id:${state}-branch-name`)).toBe(value);
}

describe("useCommitActions", () => {
  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await replay(scenario);
      const action = confirmedActions.find((key) => scenario.id === `${COMMIT_ACTIONS_UNIT}-open-${key}`);
      if (action) {
        const [title, description] = confirmation[action];
        expect(app.accessibility("role:dialog")?.name).toBe(title);
        expect(app.accessibility("role:dialog")?.description).toBe(description);
        expectButton(app, `${idle}-confirm-decline`, "Cancel");
        expectButton(app, `${idle}-confirm-action`, action === "hard" ? "Discard changes" : "Confirm");
        expect(probeCount(app, operations[action])).toBe(0);
        return;
      }

      const operation = confirmedActions.find((key) => scenario.id === `${COMMIT_ACTIONS_UNIT}-${key}-confirmed`);
      if (operation) {
        expect(probeCount(app, operations[operation])).toBe(1);
        expect(probeCount(app, "success")).toBe(1);
        await app.waitFor(`id:${scenario.from}-confirm-popup`, { state: "gone" });
        return;
      }

      switch (scenario.id) {
        case "use-commit-actions-open-branch":
        case "use-commit-actions-cancel-branch":
          expectBranch(app, scenario.from, "");
          expectButton(app, `${scenario.from}-branch-submit`, "Create", true);
          expect(probeCount(app, "success")).toBe(0);
          break;
        case "use-commit-actions-copy-hash":
          expect(probeCount(app, `copy:${commitEntry.hash}`)).toBe(1);
          expect(app.shows("role:dialog")).toBe(false);
          break;
        case "use-commit-actions-long-branch":
          expectBranch(app, scenario.from, LONG_BRANCH);
          expectButton(app, `${scenario.from}-branch-submit`, "إنشاء");
          break;
        case "use-commit-actions-escape-branch":
          await app.waitFor(`id:${scenario.from}-branch`, { state: "gone" });
          expect(probeCount(app, "success")).toBe(0);
          break;
        case "use-commit-actions-whitespace-branch":
          expectBranch(app, scenario.from, "   ");
          expectButton(app, `${scenario.from}-branch-submit`, "Create", true);
          expect(probeCount(app, "success")).toBe(0);
          break;
        case "use-commit-actions-create-by-keyboard":
          expect(probeCount(app, created)).toBe(1);
          expect(probeCount(app, "success")).toBe(1);
          await app.waitFor(`id:${scenario.from}-branch`, { state: "gone" });
          break;
        case "use-commit-actions-branch-busy":
          expectBranch(app, scenario.from, "release/next");
          await expectDisabledPress(app, `${scenario.from}-branch-submit`);
          await app.submit(`id:${scenario.from}-branch-name`);
          expect(probeCount(app, created)).toBe(1);
          expect(probeCount(app, "success")).toBe(0);
          break;
        case "use-commit-actions-branch-error":
          expectBranch(app, scenario.from, "release/next");
          expectButton(app, `${scenario.from}-branch-submit`, "Create");
          expect(app.texts()).toContain(BRANCH_ERROR);
          expect(probeCount(app, created)).toBe(1);
          expect(probeCount(app, "success")).toBe(0);
          break;
        case "use-commit-actions-cherry-pick-conflict":
          expect(probeCount(app, operations["cherry-pick"])).toBe(1);
          expect(probeCount(app, "conflict:cherry-pick:true:first.ts,second.ts")).toBe(1);
          expect(probeCount(app, "success")).toBe(0);
          await app.waitFor(`id:${scenario.from}-confirm-popup`, { state: "gone" });
          break;
        case "use-commit-actions-hard-declined":
        case "use-commit-actions-hard-default-key":
        case "use-commit-actions-hard-escape":
          await app.waitFor(`id:${scenario.from}-confirm-popup`, { state: "gone" });
          expect(probeCount(app, operations.hard)).toBe(0);
          break;
        default:
          throw new Error(`Missing assertions for ${scenario.id}`);
      }
    });
  }

  test("opens with a named, focused field, a disabled Create button and a Close button", async () => {
    const app = await openUnit(COMMIT_ACTIONS_UNIT);
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe("Create branch here");
    expect(dialog?.description).toBe(commitEntry.hash.slice(0, 8));
    expect(app.accessibility("label:Branch name")?.name).toBe("Branch name");
    expect(app.accessibility("label:Close")?.role).toBe("button");
    expectButton(app, `${empty}-branch-cancel`, "Cancel");
    expectButton(app, `${empty}-branch-submit`, "Create", true);
    await expectDisabledPress(app, `${empty}-branch-submit`);
    await app.keyboard.press("x");
    expectBranch(app, empty, "x");
    await app.press("label:Close");
    await app.waitFor(`id:${empty}-branch`, { state: "gone" });
    expect(probeCount(app, "success")).toBe(0);
  });

  test("without a directory, the caller can still copy the SHA", async () => {
    const state = "use-commit-actions-unavailable";
    const app = await openUnit(state);
    expectButton(app, `${state}-trigger-copy`, "Copy SHA");
    const buttons = [
      ["branch", "Create branch here"],
      ["checkout", "Checkout"],
      ["cherry-pick", "Cherry-pick"],
      ["revert", "Revert"],
      ["soft", "Soft — keep staged"],
      ["mixed", "Mixed — unstage changes"],
      ["hard", "Hard — discard all changes"],
    ];
    for (const [action, label] of buttons) {
      expectButton(app, `${state}-trigger-${action}`, label, true);
      await expectDisabledPress(app, `${state}-trigger-${action}`);
    }
    expect(app.shows("role:dialog")).toBe(false);
    await app.press(`id:${state}-trigger-copy`);
    expect(probeCount(app, `copy:${commitEntry.hash}`)).toBe(1);
  });

  test("the branch form fits a narrow window", async () => {
    const state = "use-commit-actions-narrow";
    const app = await openUnit(state, { width: 350, height: 640 });
    expect(app.layout(`id:${state}-branch`)?.width).toBe(318);
    expect(app.layout(`id:${state}-branch-submit`)?.clipped).toBe(false);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`the default branch dialog has React's heights, fills and text (${scheme})`, async () => {
      const app = await openUnit(COMMIT_ACTIONS_UNIT, { colorScheme: scheme });
      expectHeightsAndFills(app, reference[scheme]);
      const texts = app.texts();
      for (const node of reference[scheme].nodes) {
        if (node.testID === `${empty}-branch` && node.text === "Close") {
          expect(app.accessibility("label:Close")?.name).toBe(node.text);
        } else if (node.text) {
          expect(texts).toContain(node.text);
        }
      }
    });
  }
});
