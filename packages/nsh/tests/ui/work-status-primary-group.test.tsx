import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { formatCost } from "@/components/chat/work-status/subagentCost";

import { t } from "../../src/lib/i18n";
import { workStatusPrimaryGroupStates } from "../../src/ui/work-status-primary-group.states";
import reactDark from "../../units/work-status-primary-group/react.dark.layout.json";
import reactLight from "../../units/work-status-primary-group/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = workStatusPrimaryGroupStates;
const button = (label: string) => `role:button[${label}]`;

describe("WorkStatusPrimaryGroup", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("work-status-primary-group", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("work-status-primary-group");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the session section shows the context fill and the last reply's cache hit", async () => {
    const app = await openUnit("work-status-primary-group");
    const texts = app.texts().join("\n");
    expect(texts).toContain(t("chat.workStatus.context.label"));
    expect(texts).toContain(t("chat.workStatus.replyCacheHit"));
    expect(texts).toContain("66.7%");
  });

  test("a compacted session says so instead of a fill", async () => {
    const app = await openUnit("work-status-primary-group");
    expect(app.texts()).toContain(t("contextUsage.compacted.short"));
    expect(app.texts().join("\n")).toContain("—");
  });

  test("the repository section shows the branch, ahead and behind, and the changed files", async () => {
    const app = await openUnit("work-status-primary-group");
    const texts = app.texts().join("\n");
    expect(texts).toContain("feature/work-status");
    expect(texts).toContain("↑2");
    expect(texts).toContain("↓1");
    expect(texts).toContain(t("chat.workStatus.git.changedFilePlural", { count: 3 }));
    expect(texts).toContain(t("chat.workStatus.attention.rebase"));
  });

  test("with nothing to show neither section is drawn and the group reports no presence", async () => {
    const app = await openUnit("work-status-primary-group");
    expect(app.count("id:primary-empty-session")).toBe(0);
    expect(app.count("id:primary-empty-repository")).toBe(0);
    expect(probeCount(app, "primary-empty:presence:false")).toBeGreaterThan(0);
    expect(probeCount(app, "primary-empty:presence:true")).toBe(0);
    expect(probeCount(app, "primary-both:presence:true")).toBeGreaterThan(0);
    expect(probeCount(app, "primary-space:presence:true")).toBeGreaterThan(0);
    expect(probeCount(app, "primary-machine:presence:true")).toBeGreaterThan(0);
  });

  test("a space and an unnamed machine get their own rows, each enough for the project section", async () => {
    const app = await openUnit("work-status-primary-group");
    expect(app.count("id:primary-space-repository")).toBe(1);
    expect(app.count("id:primary-space-session")).toBe(0);
    expect(app.texts()).toContain("review-space");
    expect(app.count("id:primary-machine-repository")).toBe(1);
    expect(app.texts()).toContain(t("sessions.sidebar.grouping.machineUnnamed"));
  });

  test("nested repository, cost with its breakdown, pull request and checks", async () => {
    const app = await openUnit("work-status-primary-group");
    const texts = app.texts().join("\n");
    expect(texts).toContain("packages/app");
    expect(texts).toContain(formatCost(1.25));
    expect(texts).toContain(t("chat.workStatus.cost.breakdown", { session: formatCost(0.75), subagents: formatCost(0.5) }));
    expect(texts).toContain("Show the work status of a session beside the chat");
    expect(texts).toContain("#1842");
    expect(texts).toContain(t("chat.workStatus.pr.checks"));
  });

  test("a draft pull request without a title shows the untitled label and the draft pill, without checks or a breakdown", async () => {
    const app = await openUnit("work-status-primary-group");
    const texts = app.texts();
    expect(texts).toContain(t("chat.workStatus.pr.untitled"));
    expect(texts).toContain(t("chat.workStatus.pr.draft"));
    expect(texts.join("\n")).not.toContain("#1907");
    expect(texts.join("\n")).toContain(formatCost(0.4));
    expect(app.count("id:primary-pr-mobile-checks")).toBe(0);
    expect(texts).not.toContain(t("chat.workStatus.cost.breakdown", { session: formatCost(0.4), subagents: formatCost(0) }));
  });

  test("rows open what React opens: buttons with React's names, and the context row is no button on a phone", async () => {
    const app = await openUnit("work-status-primary-group");
    expect(app.count(button(t("chat.workStatus.action.openContext")))).toBe(7);
    expect(app.count(button(t("chat.workStatus.action.openGit")))).toBe(8);
    expect(app.count(button(t("chat.workStatus.action.openChanges")))).toBe(6);
    expect(app.count(button(t("chat.workStatus.action.openPr")))).toBe(3);
  });

  test("on a phone the pull request opens in the board once and leaves the work status, the changes open once", async () => {
    const app = await openUnit("work-status-primary-group");
    await app.press("id:primary-pr-mobile-pr");
    expect(probeCount(app, "primary-pr-mobile:tracker:https://github.com/example/repo/pull/1907:/repo/primary-pr-mobile")).toBe(1);
    expect(probeCount(app, "primary-pr-mobile:leave")).toBe(1);
    await app.press("id:primary-pr-mobile-changes");
    expect(probeCount(app, "primary-pr-mobile:mobile-changes")).toBe(1);
    await app.press("id:primary-pr-mobile-branch");
    expect(probeCount(app, "primary-pr-mobile:mobile-changes")).toBe(2);
  });

  test("on the desktop the pull request opens in the context panel, not the board", async () => {
    const app = await openUnit("work-status-primary-group");
    await app.press("id:primary-pr-pr");
    expect(probeCount(app, "primary-pr:tracker:https://github.com/example/repo/pull/1842:/repo/primary-pr")).toBe(0);
    expect(probeCount(app, "primary-pr:leave")).toBe(0);
  });
});
