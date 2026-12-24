import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import {
  sourceBoardActionsStates,
  sourceBoardPullLinksStates,
  sourceBoardReviewDraftStates,
  sourceBoardStateMenuStates,
} from "../../src/ui/source-board-actions.states";
import reactDark from "../../units/source-board-actions/react.dark.layout.json";
import reactLight from "../../units/source-board-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const actionParts = [
  "",
  "-attach",
  "-stack-on-top",
  "-start-in",
  "-merge",
  "-merge-method",
  "-waiting",
  "-cancel-merge",
  "-branch-update",
  "-branch-rebase",
  "-submit-note",
];

const partIds = [
  ...sourceBoardActionsStates.flatMap(({ id }) => actionParts.map((part) => `${id}${part}`)),
  ...sourceBoardStateMenuStates.map(({ id }) => `${id}-trigger`),
  ...sourceBoardPullLinksStates.flatMap(({ id }) => [id, `${id}-changes`, `${id}-walkthrough`]),
  ...sourceBoardReviewDraftStates.map(({ id }) => id),
];

const openMenu = async (app: Awaited<ReturnType<typeof openUnit>>, id: string) => {
  await app.press(`id:${id}-trigger`);
  await app.waitFor(`id:${id}-menu`);
};

describe("SourceBoardActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("source-board-actions", { colorScheme: scheme });
      let compared = 0;
      for (const id of partIds) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id,
          height: expected.bounds.height,
          fill: expected.background,
        });
      }
      expect(compared).toBeGreaterThan(40);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("source-board-actions");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("with a project the Attach menu offers a new session, a worktree checkout and a change on top", async () => {
    const app = await openUnit("source-board-actions");
    await app.press("id:board-pull-attach");
    await app.waitFor("id:board-pull-attach-new-session");
    expect(app.texts()).toContain(t("sourceBoard.actions.checkoutWorktree"));
    await app.press("id:board-pull-attach-worktree");
    expect(probeCount(app, "board-pull:worktree:project-app")).toBe(1);
    await app.press("id:board-pull-attach");
    await app.waitFor("id:board-pull-attach-stack-on-top");
    await app.press("id:board-pull-attach-stack-on-top");
    expect(probeCount(app, "board-pull:on-top:12")).toBe(1);
  });

  test("an issue's worktree item starts a worktree session, and without worktrees only a new session is offered", async () => {
    const app = await openUnit("source-board-actions");
    await app.press("id:board-issue-attach");
    await app.waitFor("id:board-issue-attach-new-session");
    expect(app.shows("id:board-issue-attach-worktree")).toBe(false);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows("id:board-issue-attach-new-session"));
    await app.press("id:board-start-in-attach");
    await app.waitFor("id:board-start-in-attach-worktree");
    expect(app.texts()).toContain(t("sourceBoard.actions.newWorktreeSession"));
  });

  test("without a project an open pull offers a change on top as a button", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.shows("id:board-stack-attach")).toBe(false);
    await app.press("id:board-stack-stack-on-top");
    expect(probeCount(app, "board-stack:on-top:13")).toBe(1);
  });

  test("a host without branch heads offers no change on top", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.shows("id:board-submit-needs-stack-on-top")).toBe(false);
  });

  test("the owner's start-in control sits before the actions", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.shows("id:board-start-in-start-in")).toBe(true);
  });

  test("the attach trigger and the method chevron are buttons with React's names", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.accessibility("id:board-pull-attach")?.role).toBe("button");
    expect(app.accessibility("id:board-merge-merge")?.role).toBe("button");
    expect(app.accessibility("id:board-merge-merge-method")?.role).toBe("button");
    expect(app.accessibility("id:board-merge-merge-method")?.label).toBe(t("sourceBoard.merge.methodAria"));
    expect(app.accessibility("id:links-pull-changes")?.role).toBe("button");
    expect(app.accessibility("id:draft-one")?.role).toBe("button");
  });
});

describe("merging", () => {
  test("asks first, naming the change request and the method, and merges once confirmed", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.texts()).toContain(t("gitView.pr.mergeMethod.squash"));
    await app.press("id:board-merge-merge");
    await app.waitFor("id:board-merge-confirm-popup");
    const texts = app.texts();
    expect(texts).toContain(t("sourceBoard.merge.confirmTitle.pullRequest", { reference: "#20" }));
    expect(texts).toContain(t("sourceBoard.merge.method.squash", { base: "main" }));
    expect(texts).toContain(t("sourceBoard.actions.merge"));
    expect(probeCount(app, "board-merge:merge:squash:20")).toBe(0);
    await app.press("id:board-merge-confirm-action");
    await app.waitUntil(() => probeCount(app, "board-merge:changed") === 1);
    expect(probeCount(app, "board-merge:merge:squash:20")).toBe(1);
    expect(probeCount(app, "board-merge:celebrate:2")).toBe(1);
    expect(probeCount(app, `board-merge:success:${t("sourceBoard.toast.merged", { reference: "#20" })}`)).toBe(1);
  });

  test("declining the confirmation sends nothing", async () => {
    const app = await openUnit("source-board-actions");
    await app.press("id:board-merge-merge");
    await app.waitFor("id:board-merge-confirm-popup");
    await app.press("id:board-merge-confirm-decline");
    await app.waitUntil(() => !app.shows("id:board-merge-confirm-popup"));
    expect(probeCount(app, "board-merge:merge:squash:20")).toBe(0);
    expect(probeCount(app, "board-merge:changed")).toBe(0);
  });

  test("Escape closes the confirmation without merging", async () => {
    const app = await openUnit("source-board-actions");
    await app.press("id:board-merge-merge");
    await app.waitFor("id:board-merge-confirm-popup");
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows("id:board-merge-confirm-popup"));
    expect(probeCount(app, "board-merge:merge:squash:20")).toBe(0);
  });

  test("the method menu lists the host's methods, remembers the choice and merges with it", async () => {
    const app = await openUnit("source-board-actions");
    await app.press("id:board-merge-merge-method");
    await app.waitFor("id:board-merge-merge-method-rebase");
    expect(app.accessibility("id:board-merge-merge-method-squash")?.checked).toBe("true");
    expect(app.shows("id:board-merge-merge-method-merge")).toBe(true);
    await app.press("id:board-merge-merge-method-rebase");
    expect(probeCount(app, "board-merge:remember:rebase")).toBe(1);
    await app.waitUntil(() => app.texts().includes(t("gitView.pr.mergeMethod.rebase")));
    await app.press("id:board-merge-merge");
    await app.waitFor("id:board-merge-confirm-popup");
    expect(app.texts()).toContain(t("sourceBoard.merge.method.rebase", { base: "main" }));
    await app.press("id:board-merge-confirm-action");
    await app.waitUntil(() => probeCount(app, "board-merge:merge:rebase:20") === 1);
  });

  test("one method shows no chevron", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.shows("id:board-merge-single-merge")).toBe(true);
    expect(app.shows("id:board-merge-single-merge-method")).toBe(false);
    expect(app.texts()).toContain(t("gitView.pr.mergeMethod.merge"));
  });

  test("a merge request is named with its own term and prefix", async () => {
    const app = await openUnit("source-board-actions");
    await app.press("id:board-merge-request-merge");
    await app.waitFor("id:board-merge-request-confirm-popup");
    expect(app.texts()).toContain(t("sourceBoard.merge.confirmTitle.mergeRequest", { reference: "!34" }));
  });

  test("a write in flight disables merge, the chevron and the branch actions", async () => {
    const app = await openUnit("source-board-actions");
    for (const id of ["board-merge-busy-merge", "board-merge-busy-merge-method", "board-merge-busy-branch-update", "board-merge-busy-branch-rebase"]) {
      expect({ id, enabled: app.enabled(`id:${id}`) }).toEqual({ id, enabled: false });
      expect(app.accessibility(`id:${id}`)?.disabled).toBe(true);
    }
    await expect(app.press("id:board-merge-busy-merge")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "board-merge-busy:merge:merge:22")).toBe(0);
    expect(app.enabled("id:board-branch-busy-branch-update")).toBe(false);
    expect(app.shows("id:board-branch-busy-merge")).toBe(false);
  });

  test("a draft offers neither merge nor branch actions", async () => {
    const app = await openUnit("source-board-actions");
    for (const part of ["merge", "merge-method", "branch-update", "branch-rebase", "submit-note"]) {
      expect({ part, shown: app.shows(`id:board-draft-${part}`) }).toEqual({ part, shown: false });
    }
  });

  test("a narrow frame and RTL keep the merge split button", async () => {
    const app = await openUnit("source-board-actions");
    for (const id of ["board-merge-narrow", "board-merge-rtl"]) {
      expect(app.shows(`id:${id}-merge`)).toBe(true);
      expect(app.shows(`id:${id}-merge-method`)).toBe(true);
    }
  });
});

describe("the branch actions", () => {
  test("send an update without asking first", async () => {
    const app = await openUnit("source-board-actions");
    await app.press("id:board-merge-branch-update");
    await app.waitUntil(() => probeCount(app, "board-merge:update:20:main") === 1);
    expect(app.shows("id:board-merge-confirm-popup")).toBe(false);
    expect(probeCount(app, `board-merge:success:${t("sourceBoard.actions.branchUpdated", { reference: "#20" })}`)).toBe(1);
  });

  test("ask before rebasing, naming the base and stating that the head is rewritten, then send the rebase", async () => {
    const app = await openUnit("source-board-actions");
    await app.press("id:board-merge-branch-rebase");
    await app.waitFor("id:board-merge-confirm-popup");
    expect(app.texts()).toContain(t("sourceBoard.rebase.confirmTitle", { reference: "#20", base: "main" }));
    expect(app.texts()).toContain(t("sourceBoard.rebase.confirmMessage"));
    expect(probeCount(app, "board-merge:rebase:20:main")).toBe(0);
    await app.press("id:board-merge-confirm-action");
    await app.waitUntil(() => probeCount(app, "board-merge:rebase:20:main") === 1);
  });

  test("are hidden when the host denies branch write access", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.shows("id:board-merge-single-branch-update")).toBe(false);
    expect(app.shows("id:board-merge-single-branch-rebase")).toBe(false);
  });
});

describe("a merge that waits", () => {
  test("a queued pull names its place, hides the branch actions and cancels with the remembered method", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.texts()).toContain(t("sourceBoard.merge.queuePosition", { position: 3 }));
    expect(app.shows("id:board-queue-merge")).toBe(false);
    expect(app.shows("id:board-queue-branch-update")).toBe(false);
    await app.press("id:board-queue-cancel-merge");
    await app.waitUntil(() => probeCount(app, "board-queue:merge:squash:24:cancel") === 1);
    expect(probeCount(app, `board-queue:success:${t("sourceBoard.toast.merged", { reference: "#24" })}`)).toBe(1);
  });

  test("a queue without a position and an auto merge say so", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.texts()).toContain(t("sourceBoard.merge.inQueue"));
    expect(app.texts()).toContain(t("sourceBoard.merge.autoMerge"));
    expect(app.shows("id:board-auto-merge-cancel-merge")).toBe(true);
  });
});

describe("submitting", () => {
  test("unmet requirements hold the submit and are named", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.texts()).toContain(t("sourceBoard.submit.needs", { requirements: "Code-Review, Verified-By-The-Continuous-Integration-Pipeline" }));
    expect(app.enabled("id:board-submit-needs-merge")).toBe(false);
    expect(app.texts()).toContain(t("gitView.pr.mergeMethod.submit"));
  });

  test("unreadable requirements and a change the host will not submit hold the submit", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.texts()).toContain(t("sourceBoard.submit.unreadable"));
    expect(app.texts()).toContain(t("sourceBoard.submit.notSubmittable"));
    expect(app.enabled("id:board-submit-unreadable-merge")).toBe(false);
    expect(app.enabled("id:board-submit-blocked-merge")).toBe(false);
  });

  test("the chain below is named, and the confirmation counts it", async () => {
    const app = await openUnit("source-board-actions");
    const below = t("sourceBoard.submit.alsoBelow.other", { count: 2 });
    expect(app.texts()).toContain(below);
    await app.press("id:board-submit-below-merge");
    await app.waitFor("id:board-submit-below-confirm-popup");
    expect(app.texts()).toContain(t("sourceBoard.submit.confirmTitleWithChain.other", { reference: "#30", count: 2 }));
    await app.press("id:board-submit-below-confirm-action");
    await app.waitUntil(() => probeCount(app, "board-submit-below:merge:submit:30") === 1);
    expect(probeCount(app, "board-submit-below:celebrate:4")).toBe(1);
    expect(probeCount(app, `board-submit-below:success:${t("sourceBoard.toast.submitted", { reference: "#30" })}`)).toBe(1);
  });
});

describe("the state menu", () => {
  test("offers convert to draft on an open change request, and sends it", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-pull-open");
    expect(app.shows("id:menu-pull-open-item-mark-ready")).toBe(false);
    expect(app.texts()).toContain(t("sourceBoard.actions.closePull.pullRequest"));
    await app.press("id:menu-pull-open-item-convert-draft");
    await app.waitUntil(() => probeCount(app, "menu-pull-open:changed") === 1);
    expect(probeCount(app, "menu-pull-open:draft:40")).toBe(1);
    expect(probeCount(app, `menu-pull-open:success:${t("sourceBoard.toast.markedDraft", { reference: "#40" })}`)).toBe(1);
  });

  test("offers ready for review on a draft even without write access, and sends it", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-pull-draft");
    expect(app.shows("id:menu-pull-draft-item-convert-draft")).toBe(false);
    expect(app.shows("id:menu-pull-draft-item-state")).toBe(true);
    await app.press("id:menu-pull-draft-item-mark-ready");
    await app.waitUntil(() => probeCount(app, "menu-pull-draft:ready:41") === 1);
  });

  test("offers neither draft transition when the host declares neither, and closes the pull", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-pull-plain");
    expect(app.shows("id:menu-pull-plain-item-convert-draft")).toBe(false);
    expect(app.shows("id:menu-pull-plain-item-mark-ready")).toBe(false);
    await app.press("id:menu-pull-plain-item-state");
    await app.waitUntil(() => probeCount(app, "menu-pull-plain:pull-state:closed:42") === 1);
  });

  test("reopens a closed pull and offers nothing on a merged one", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-pull-closed");
    expect(app.texts()).toContain(t("sourceBoard.actions.reopenPull.pullRequest"));
    await app.press("id:menu-pull-closed-item-state");
    await app.waitUntil(() => probeCount(app, "menu-pull-closed:pull-state:open:43") === 1);
    await openMenu(app, "menu-pull-merged");
    expect(app.count("id:menu-pull-merged-item-state")).toBe(0);
  });

  test("names a merge request with its own term", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-merge-request");
    expect(app.texts()).toContain(t("sourceBoard.actions.closePull.mergeRequest"));
  });

  test("offers all three close reasons on a host that keeps one, and sends the chosen one", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-issue-reasons");
    const texts = app.texts();
    expect(texts).toContain(t("sourceBoard.actions.closeIssueCompleted"));
    expect(texts).toContain(t("sourceBoard.actions.closeIssueNotPlanned"));
    expect(texts).toContain(t("sourceBoard.actions.closeIssueDuplicate"));
    expect(app.shows("id:menu-issue-reasons-item-state")).toBe(false);
    await app.press("id:menu-issue-reasons-item-close-duplicate");
    await app.waitUntil(() => probeCount(app, "menu-issue-reasons:issue-state:closed:duplicate:46") === 1);
  });

  test("keeps the plain close for an author without write access, and on a host that keeps no reason", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-issue-no-write");
    expect(app.shows("id:menu-issue-no-write-item-close-completed")).toBe(false);
    await app.press("id:menu-issue-no-write-item-state");
    await app.waitUntil(() => probeCount(app, "menu-issue-no-write:issue-state:closed:none:47") === 1);
    await openMenu(app, "menu-issue-plain");
    expect(app.texts()).toContain(t("sourceBoard.actions.closeIssue"));
    expect(app.shows("id:menu-issue-plain-item-close-completed")).toBe(false);
  });

  test("reopens a closed issue", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-issue-closed");
    expect(app.texts()).toContain(t("sourceBoard.actions.reopenIssue"));
    await app.press("id:menu-issue-closed-item-state");
    await app.waitUntil(() => probeCount(app, "menu-issue-closed:issue-state:open:none:49") === 1);
  });

  test("a discussion closes with a reason and reopens", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-discussion-open");
    expect(app.texts()).toContain(t("sourceBoard.discussion.closeResolved"));
    await app.press("id:menu-discussion-open-item-close-outdated");
    await app.waitUntil(() => probeCount(app, "menu-discussion-open:discussion-state:closed:outdated:50") === 1);
    expect(probeCount(app, "menu-discussion-open:changed")).toBe(1);
    await openMenu(app, "menu-discussion-closed");
    expect(app.texts()).toContain(t("sourceBoard.discussion.reopen"));
    await app.press("id:menu-discussion-closed-item-reopen");
    await app.waitUntil(() => probeCount(app, "menu-discussion-closed:discussion-state:open:none:51") === 1);
  });

  test("the keyboard moves through the items and Enter runs one", async () => {
    const app = await openUnit("source-board-actions");
    await openMenu(app, "menu-issue-reasons");
    await app.keyboard.press("arrowdown");
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, "menu-issue-reasons:changed") === 1);
    expect(probeCount(app, "menu-issue-reasons:issue-state:closed:completed:46")).toBe(1);
  });
});

describe("the pull links", () => {
  test("open the changes and the walkthrough", async () => {
    const app = await openUnit("source-board-actions");
    await app.press("id:links-pull-changes");
    expect(probeCount(app, "links-pull:open:diff")).toBe(1);
    await app.press("id:links-pull-walkthrough");
    expect(probeCount(app, "links-pull:open:walkthrough")).toBe(1);
    expect(app.texts()).toContain(t("sourceBoard.actions.changes"));
    expect(app.texts()).toContain(t("walkthrough.action.open"));
  });

  test("on mobile offer only the changes, and a host that serves no diff shows neither", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.shows("id:links-mobile-changes")).toBe(true);
    expect(app.shows("id:links-mobile-walkthrough")).toBe(false);
    expect(app.count("id:links-not-served")).toBe(0);
  });

  test("a review draft is counted with its author and opens the changes", async () => {
    const app = await openUnit("source-board-actions");
    expect(app.texts()).toContain(`octocat · ${t("review.board.draft.one", { count: 1 })}`);
    expect(app.texts()).toContain(t("review.board.draft.other", { count: 3 }));
    expect(app.count("id:draft-none")).toBe(0);
    await app.press("id:draft-one");
    expect(probeCount(app, "draft-one:open:diff")).toBe(1);
  });
});
