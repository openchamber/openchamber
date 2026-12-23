import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { pullRequestError, pullRequestNested, pullRequestRoot } from "../../src/ui/pull-request-view.states";
import dark from "../../units/pull-request-view/react.dark.layout.json";
import light from "../../units/pull-request-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "pull-request-view";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `${unit}-${part}` });
type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("Pull request view", () => {
  for (const [colorScheme, reference] of [["light", light], ["dark", dark]] as const) {
    test(`draws the empty state at React's height in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const part of ["empty", "empty-title", "empty-hint"]) {
        const expected: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === `${unit}-${part}`);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(target(part))?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expectReactBox({ id: `${unit}-${part}`, fill: app.viewStyle(target(part))?.backgroundColor ?? null }, {
          id: `${unit}-${part}`, fill: expected?.background,
        });
      }
      for (const text of [t("gitView.pullRequest.title"), t("gitView.pullRequest.createHint")]) {
        expect(app.texts()).toContain(text);
        expect(reference.nodes.some((node: ReferenceRow) => node.text === text)).toBe(true);
      }
    });
  }

  test("no branch shows guidance and an unreadable repository takes precedence", async () => {
    const empty = await openCase("no-branch");
    expect(empty.texts()).toContain(t("gitView.pullRequest.createHint"));
    expect(empty.count(target("no-branch-section"))).toBe(0);
    const unreadable = await openCase("unreadable");
    expect(unreadable.texts()).toContain(t("gitView.empty.repositoryUnreadable"));
    expect(unreadable.texts().join(" ")).toContain(pullRequestError);
    expect(unreadable.count(target("unreadable-section"))).toBe(0);
  });

  test("discovery states distinguish loading, checking, missing and failed repositories", async () => {
    for (const [part, text] of [
      ["discovering", t("gitView.empty.discoveringRepositories")],
      ["checking-nested", t("gitView.loading.checkingRepository")],
      ["not-repository", t("gitView.empty.notGitRepository")],
      ["unsupported", t("gitView.empty.notGitRepository")],
    ] as const) {
      const app = await openCase(part);
      expect(app.texts()).toContain(text);
      expect(app.count(target(`${part}-retry`))).toBe(0);
    }
    const app = await openCase("discovery-failed");
    const retry = target("discovery-failed-retry");
    expect(app.accessibility(retry)?.name).toBe(t("gitView.empty.retryDiscovery"));
    expect(app.accessibility(retry)?.role).toBe("button");
    expect(app.accessibility(retry)?.disabled).toBe(false);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${unit}-discovery-failed:discover:${pullRequestRoot}:true`)).toBe(1);
    expect(app.texts()).toContain(t("gitView.empty.discoveringRepositories"));
    expect(app.count(retry)).toBe(0);
  });

  test("selecting a discovered repository keeps the discovery root and changes the selected checkout", async () => {
    const app = await openCase("picker");
    const picker = target("picker-picker-trigger");
    expect(app.accessibility(picker)?.name).toBe(t("gitView.empty.selectRepositoryPlaceholder"));
    await app.press(picker);
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${unit}-picker:select:${pullRequestRoot}:${pullRequestNested}`)).toBe(1);
    const withoutPicker = await openCase("branch");
    expect(withoutPicker.count(target("branch-picker-row"))).toBe(0);
    const nested = await openCase("nested-branch");
    expect(nested.count(target("nested-branch-picker-row"))).toBe(1);
    expect(nested.texts()).toContain("packages/docs");
  });
});
