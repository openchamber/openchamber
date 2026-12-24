import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { changesID, fixturePath, mobileChangesSurfaceStates } from "../../src/ui/mobile-changes-surface.states";
import reactDark from "../../units/mobile-changes-surface/react.dark.layout.json";
import reactLight from "../../units/mobile-changes-surface/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactText } from "../helpers/react-text";

const open = (only: string) => openUnit("mobile-changes-surface", {}, { only });
const prefix = (scenario: string) => `mobile-changes-surface-${scenario}`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`changes frames match React in ${colorScheme}`, async () => {
    const app = await openUnit("mobile-changes-surface", { colorScheme, height: 6600 });
    for (const state of mobileChangesSurfaceStates) {
      const testID = `${changesID(state)}-frame`;
      const node = reference.nodes.find((candidate: { testID: string | null }) => candidate.testID === testID);
      expect({ testID, found: !!node }).toEqual({ testID, found: true });
      expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: node?.bounds.height });
      expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
        id: testID, fill: node?.background ?? null,
      });
    }
    const texts = app.texts();
    for (const scenario of ["no-directory", "unreadable", "discovery-pending", "discovery-failed", "no-repositories", "missing-file"]) {
      const text = reference.nodes.find((node: { testID: string | null }) => node.testID === prefix(scenario))?.text;
      if (!text) throw new Error(`React drew no text in ${scenario}`);
      expectReactText(texts, text);
    }
  });
}

test("repository discovery distinguishes pending and failed; retry names the owner", async () => {
  const pending = await open("discovery-pending");
  expect(pending.texts()).toContain(t("gitView.empty.discoveringRepositories"));
  expect(pending.texts()).not.toContain(t("gitView.empty.retryDiscovery"));
  const failed = await open("discovery-failed");
  expect(failed.texts()).toContain(t("gitView.empty.discoverFailed"));
  await failed.press(`label:${t("gitView.empty.retryDiscovery")}`);
  expect(probeCount(failed, `${prefix("discovery-failed")}:discover:["/fixture/discovery-failed"]`)).toBe(1);
});

test("nested links read the file from its owning repository and review it there", async () => {
  const app = await open("nested-detail");
  const id = prefix("nested-detail");
  const directory = "/fixture/nested-detail/packages/client";
  await app.waitUntil(() => probeCount(app, `${id}:read:${JSON.stringify([directory, fixturePath, "unstaged"])}`) === 1);
  const review = `label:${t("diffView.actions.markReviewed")}`;
  expect(app.accessibility(review)).toMatchObject({ role: "button", disabled: false });
  await app.press(review);
  expect(probeCount(app, `${id}:review:${JSON.stringify([directory, fixturePath])}`)).toBe(1);
  expect(app.count(`label:${t("diffView.actions.unmarkReviewed")}`)).toBe(1);
  expect(probeCount(app, `${id}:read:${JSON.stringify([directory, fixturePath, "unstaged"])}`)).toBe(1);
});

test("a missing working file draws the missing message without a diff read", async () => {
  const app = await open("missing-file");
  expect(app.texts()).toContain(t("mobile.changes.diffDetail.missingTitle"));
  expect(probeCount(app, `${prefix("missing-file")}:read:${JSON.stringify(["/fixture/missing-file", fixturePath, "unstaged"])}`)).toBe(0);
});

test("the requested repository is selected before showing its empty commit comparison", async () => {
  const app = await open("commit-empty");
  const id = prefix("commit-empty");
  expect(probeCount(app, `${id}:activate:["/fixture/commit-empty"]`)).toBe(1);
  expect(app.count(`id:${id}-mode >> text:${t("commitComparison.mode")}`)).toBe(1);
  expect(app.texts()).toContain(t("commitComparison.noCommits"));
});

test("the mode selector exposes a button, dismisses with Escape, and selects the last turn", async () => {
  const app = await open("clean");
  const id = prefix("clean");
  const trigger = `id:${id}-mode`;
  const turn = `id:${id}-mode-turn`;
  expect(app.accessibility(trigger)).toMatchObject({ role: "button", name: t("diffView.scope.selectorAria") });
  await app.press(trigger);
  expect(app.count(turn)).toBe(1);
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count(turn) === 0);
  await app.press(trigger);
  await app.press(turn);
  await app.waitUntil(() => app.count(turn) === 0);
  expect(app.texts()).toContain(t("diffView.scope.lastTurn"));
  expect(app.texts()).toContain(t("diffView.state.noLastTurnChanges"));
});

test("the commit list stays open while opening it refreshes the data", async () => {
  const app = await openUnit("mobile-changes-surface", { width: 390, height: 844 }, { only: "clean" });
  const id = prefix("clean");
  await app.press(`id:${id}-mode`);
  await app.press(`id:${id}-mode-commit`);
  await app.press(`label:${t("commitComparison.select")}`);
  await app.waitFor("id:panel-title");
  await app.wait(300);
  expect(app.count("id:panel-title")).toBe(1);
});

test("close exposes its label and calls the provided action once", async () => {
  const app = await open("no-directory");
  const id = prefix("no-directory");
  const close = `id:${id}-close`;
  expect(app.accessibility(close)).toMatchObject({ role: "button", name: t("mobile.surface.closeAria"), disabled: false });
  await app.press(close);
  expect(probeCount(app, `${id}:close:[]`)).toBe(1);
});
