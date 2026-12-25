import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { gitHeaderStates } from "../../src/ui/git-header.states";
import reactDark from "../../units/git-header/react.dark.layout.json";
import reactLight from "../../units/git-header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const PARTS = ["", "-frame", "-pickers", "-actions", "-repository", "-identity", "-upstream"];
// React's fixture gives `-upstream` to the first bordered box, which is the sync button when the state has no upstream comparison.
const boxID = (id: string) => gitHeaderStates.some((state) => id === `${state.id}-upstream` && !state.status?.upstreamComparison)
  ? id.replace(/-upstream$/, "-sync") : id;
// React's fixture looks for these inside the undocked rows, so it leaves the docked header's own identity button and upstream pill without ids.
const ids = gitHeaderStates.flatMap((state) => PARTS.filter((part) => !(state.panel && (part === "-identity" || part === "-upstream"))).map((part) => `${state.id}${part}`));

describe("GitHeader", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("git-header", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${boxID(id)}`)?.height, fill: app.viewStyle(`id:${boxID(id)}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("git-header");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the room left in the docked Git header keeps review actions as icons", async () => {
    const app = await openUnit("git-header", {}, { state: "git-header-panel", narrow: "true" });
    const review = "id:git-header-panel-review";
    const walkthrough = "id:git-header-panel-walkthrough";
    await app.waitUntil(() => app.layout(walkthrough)?.width === 28);
    expect(app.layout(review)?.width).toBe(28);
    expect(app.texts()).not.toContain(t("walkthrough.action.open"));
    await app.press(review);
    await app.press(walkthrough);
    expect(probeCount(app, "git-header-panel-review")).toBe(1);
    expect(probeCount(app, "git-header-panel-walkthrough")).toBe(1);
    const wide = await openUnit("git-header", {}, { state: "git-header-panel" });
    expect(wide.texts()).toContain(t("walkthrough.action.open"));
  });

  test("without a status nothing is drawn", async () => {
    const app = await openUnit("git-header");
    expect(app.count("id:git-header-no-status")).toBe(0);
  });

  test("the upstream pill names the target and counts ahead and behind, or says synced", async () => {
    const app = await openUnit("git-header");
    const texts = app.texts();
    expect(texts).toContain("upstream/main");
    expect(texts).toContain("↑3");
    expect(texts).toContain("↓12");
    expect(texts).toContain(t("gitView.header.upstreamSynced"));
  });

  test("the identity menu is labelled, lists identities and picks one once", async () => {
    const app = await openUnit("git-header");
    const node = app.accessibility("id:git-header-base-identity");
    expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label: t("gitView.header.identityTooltip") });
    await app.press("id:git-header-base-identity");
    await app.press("id:git-header-base-identity-identity-1");
    expect(probeCount(app, "git-header-base-identity")).toBe(1);
  });

  test("an identity trigger with nothing to pick or while applying is disabled", async () => {
    const app = await openUnit("git-header");
    expect(app.enabled("id:git-header-no-identities-identity")).toBe(false);
    expect(app.enabled("id:git-header-applying-identity")).toBe(false);
  });

  test("the pull request chip opens the pull request once and shows its stack position", async () => {
    const app = await openUnit("git-header");
    expect(app.texts()).toContain(t("stacks.preview.position", { position: 2, size: 2 }));
    await app.press("id:git-header-pr-pull-request");
    expect(probeCount(app, "git-header-pr-open-pr")).toBe(1);
  });

  test("the repository views menu runs each entry once", async () => {
    const app = await openUnit("git-header");
    expect(app.accessibility("id:git-header-menus-repository-views")?.label).toBe(t("gitView.header.repositoryViews"));
    await app.press("id:git-header-menus-repository-views");
    await app.press("id:git-header-menus-stashes");
    expect(probeCount(app, "git-header-menus-stashes")).toBe(1);
    await app.press("id:git-header-menus-repository-views");
    await app.press("id:git-header-menus-review-item");
    expect(probeCount(app, "git-header-menus-review")).toBe(1);
    expect(app.count("id:git-header-base-repository-views")).toBe(0);
  });

  test("the repository menu opens the provider's repository page, and a remote on an unknown host offers none", async () => {
    const app = await openUnit("git-header");
    await app.press("id:git-header-repository-link-repository-views");
    await app.waitFor("id:git-header-repository-link-open-repository");
    expect(app.accessibility("id:git-header-repository-link-open-repository")?.name).toBe("View repository on GitHub");
    await app.press("id:git-header-repository-link-open-repository");
    expect(probeCount(app, "git-header-repository-link-open-url:https://github.com/me/project")).toBe(1);
    await app.press("id:git-header-menus-repository-link-repository-views");
    await app.waitFor("id:git-header-menus-repository-link-open-repository");
    expect(app.accessibility("id:git-header-menus-repository-link-open-repository")?.name).toBe("View repository on GitLab");
    await app.press("id:git-header-menus-repository-link-open-repository");
    expect(probeCount(app, "git-header-menus-repository-link-open-url:https://gitlab.com/me/project")).toBe(1);
    expect(app.count("id:git-header-other-host-repository-views")).toBe(0);
  });

  test("an identity that does not fit the repository is disabled and says why", async () => {
    const app = await openUnit("git-header");
    await app.press("id:git-header-inapplicable-identity");
    await app.waitFor("id:git-header-inapplicable-identity-identity-1");
    expect(app.enabled("id:git-header-inapplicable-identity-identity-1")).toBe(false);
    expect(app.enabled("id:git-header-inapplicable-identity-identity-0")).toBe(true);
    expect(app.texts()).toContain(t("gitView.identity.unavailableHost", { host: "gitlab.example.com" }));
    expect(app.texts()).toContain("dev@acme.test");
  });

  test("an identity without an email says it has no author, and the menu ends with Configure", async () => {
    const app = await openUnit("git-header");
    await app.press("id:git-header-base-identity");
    await app.waitFor("id:git-header-base-identity-identity-1");
    expect(app.texts()).toContain(t("gitView.identity.systemNoAuthor"));
    await app.press("id:git-header-base-identity-configure");
    expect(probeCount(app, "git-header-base-configure")).toBe(1);
  });

  test("while a review is submitting its menu item is disabled", async () => {
    const app = await openUnit("git-header");
    await app.press("id:git-header-review-submitting-repository-views");
    await app.waitFor("id:git-header-review-submitting-review-item");
    expect(app.enabled("id:git-header-review-submitting-review-item")).toBe(false);
    expect(app.enabled("id:git-header-review-submitting-walkthrough-item")).toBe(true);
  });

  test("Escape closes the repository menu without choosing", async () => {
    const app = await openUnit("git-header");
    await app.press("id:git-header-menus-repository-views");
    await app.waitFor("id:git-header-menus-stashes");
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows("id:git-header-menus-stashes"), { timeout: 1000 });
    expect(probeCount(app, "git-header-menus-stashes")).toBe(0);
  });

  test("the pull request chip is a button opening the pull request", async () => {
    const app = await openUnit("git-header");
    expect(app.accessibility("id:git-header-pr-draft-pull-request")?.role).toBe("button");
    await app.press("id:git-header-pr-draft-pull-request");
    expect(probeCount(app, "git-header-pr-draft-open-pr")).toBe(1);
  });

  test("the repository name shows only without the repository picker", async () => {
    const app = await openUnit("git-header");
    expect(app.accessibility("id:git-header-menus-repository")?.role).not.toBe("combobox");
    expect(app.accessibility("id:git-header-repositories-repository")?.role).toBe("combobox");
  });

  test("an isolated checkout drops the sync actions but keeps the repository views", async () => {
    const app = await openUnit("git-header");
    expect(app.count("id:git-header-isolated-sync")).toBe(0);
    expect(app.shows("id:git-header-base-sync")).toBe(true);
    expect(app.shows("id:git-header-isolated-repository-views")).toBe(true);
  });

  test("in the context panel the toolbar goes into the panel's header slot", async () => {
    const app = await openUnit("git-header");
    expect(app.shows("id:git-header-panel-slot")).toBe(true);
    expect(app.shows("id:git-header-panel-sync")).toBe(true);
    const slot = app.layout("id:git-header-panel-slot");
    const sync = app.layout("id:git-header-panel-sync");
    expect(slot && sync && sync.y >= slot.y && sync.y + sync.height <= slot.y + slot.height).toBe(true);
    expect(app.shows("id:git-header-panel-worktree-worktree-branch")).toBe(true);
  });

  test("on a phone a worktree shows the branch selector instead of the worktree branch", async () => {
    const app = await openUnit("git-header", {}, { state: "git-header-mobile-worktree" });
    expect(app.count("id:git-header-base-frame")).toBe(0);
    expect(app.count("id:git-header-mobile-worktree-worktree-branch")).toBe(0);
    expect(app.texts()).toContain("feature/sidebar-badges");
    const desktop = await openUnit("git-header");
    expect(desktop.shows("id:git-header-worktree-worktree-branch")).toBe(true);
  });
});

