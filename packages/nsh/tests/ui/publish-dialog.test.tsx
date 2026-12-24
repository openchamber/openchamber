import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import type { GitPublishTargets } from "@/lib/boundGitNetworkOperation";

import reactDark from "../../units/publish-dialog/react.dark.layout.json";
import reactLight from "../../units/publish-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const ID = "publish-dialog";
const PARTS = ["popup", "header", "title", "description", "form", "push", "push-remote", "push-branch", "footer", "cancel", "submit"].map((part) => `${ID}-${part}`);

const selected = (unit: string, targets: GitPublishTargets | null) => `${unit}:onSelect:${JSON.stringify(targets)}`;

describe("PublishDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dialog's parts are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(ID, { colorScheme: scheme });
      for (const id of PARTS) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(ID);
    expectReactTexts(app, reactLight.nodes);
  });

  test("a push starts from the tracked remote and the current branch, and publishes there once", async () => {
    const app = await openUnit(ID);
    const texts = app.texts();
    expect(texts).toContain("Choose where to push feature/publish.");
    expect(texts).toContain("origin");
    expect(texts).toContain("https://github.com/example/openchamber.git");
    expect(app.count(`id:${ID}-fetch`)).toBe(0);
    await app.press(`id:${ID}-submit`);
    expect(probeCount(app, selected(ID, { push: { remoteName: "origin", ref: "refs/heads/feature/publish" } }))).toBe(1);
  });

  test("the only remote is chosen when nothing is tracked", async () => {
    const app = await openUnit(`${ID}-single-remote`);
    await app.press(`id:${ID}-single-remote-submit`);
    expect(probeCount(app, selected(`${ID}-single-remote`, { push: { remoteName: "origin", ref: "refs/heads/feature/publish" } }))).toBe(1);
  });

  test("with several untracked remotes nothing is chosen and Publish waits for one", async () => {
    const app = await openUnit(`${ID}-choose-remote`);
    expect(app.texts()).toContain("Choose a remote");
    expect(app.accessibility(`id:${ID}-choose-remote-submit`)?.disabled).toBe(true);
    await app.press(`id:${ID}-choose-remote-push-remote`);
    await app.press(`id:${ID}-choose-remote-push-remote-item-fork`);
    await app.press(`id:${ID}-choose-remote-submit`);
    expect(probeCount(app, selected(`${ID}-choose-remote`, { push: { remoteName: "fork", ref: "refs/heads/feature/publish" } }))).toBe(1);
  });

  test("an anonymous remote cannot be pushed to: it is disabled in the list and blocks Publish", async () => {
    const app = await openUnit(`${ID}-anonymous`);
    expect(app.accessibility(`id:${ID}-anonymous-submit`)?.disabled).toBe(true);
    await app.press(`id:${ID}-anonymous-push-remote`);
    expect(app.texts()).toContain("mirror · Anonymous HTTPS, read-only");
    await expect(app.press(`id:${ID}-anonymous-push-remote-item-mirror`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });

  test("the destination branch is sent trimmed", async () => {
    const app = await openUnit(`${ID}-single-remote`);
    await app.type("label:Destination branch", "  ");
    expect(app.accessibility(`id:${ID}-single-remote-submit`)?.disabled ?? false).toBe(false);
    await app.keyboard.press("escape");
    await app.press(`id:${ID}-single-remote-submit`);
    expect(probeCount(app, selected(`${ID}-single-remote`, { push: { remoteName: "origin", ref: "refs/heads/feature/publish" } }))).toBe(1);
  });

  test("Return in the destination branch publishes", async () => {
    const app = await openUnit(`${ID}-single-remote`);
    await app.type("label:Destination branch", "-2");
    await app.keyboard.press("enter");
    expect(probeCount(app, selected(`${ID}-single-remote`, { push: { remoteName: "origin", ref: "refs/heads/feature/publish-2" } }))).toBe(1);
  });

  test("without remotes the dialog says so and Publish stays disabled", async () => {
    const app = await openUnit(`${ID}-no-remotes`);
    expect(app.texts()).toContain("This repository has no remote to publish to.");
    expect(app.accessibility(`id:${ID}-no-remotes-submit`)?.disabled).toBe(true);
  });

  test("a sync also picks where to pull from, from the tracking branch, and sends both targets once", async () => {
    const app = await openUnit(`${ID}-sync`);
    const texts = app.texts();
    expect(texts).toContain("Where to sync");
    expect(texts).toContain("Pull from");
    expect(texts).toContain("Sync Changes");
    await app.press(`id:${ID}-sync-submit`);
    expect(probeCount(app, selected(`${ID}-sync`, {
      push: { remoteName: "origin", ref: "refs/heads/feature/publish" },
      fetch: { remoteName: "origin", ref: "refs/heads/feature/publish" },
    }))).toBe(1);
  });

  test("a sync without a tracked remote waits for a source; choosing a remote clears the source branch", async () => {
    const app = await openUnit(`${ID}-sync-untracked`);
    expect(app.accessibility(`id:${ID}-sync-untracked-submit`)?.disabled).toBe(true);
    expect(app.accessibility(`id:${ID}-sync-untracked-fetch-branch`)?.disabled).toBe(true);
    await app.press(`id:${ID}-sync-untracked-fetch-remote`);
    await app.press(`id:${ID}-sync-untracked-fetch-remote-item-origin`);
    expect(app.accessibility(`id:${ID}-sync-untracked-fetch-branch`)?.disabled ?? false).toBe(false);
    expect(app.accessibility(`id:${ID}-sync-untracked-submit`)?.disabled).toBe(true);
  });

  test("a remote with no known branches asks to fetch it first", async () => {
    const app = await openUnit(`${ID}-sync-fetch-first`);
    expect(app.texts()).toContain("No branches are known for this remote yet. Fetch it first.");
    expect(app.accessibility(`id:${ID}-sync-fetch-first-fetch-branch`)?.disabled).toBe(true);
  });

  test("Cancel and Escape send no targets", async () => {
    const app = await openUnit(ID);
    expect(app.accessibility(`id:${ID}-cancel`)?.name).toBe("Cancel");
    await app.press(`id:${ID}-cancel`);
    expect(probeCount(app, `${ID}:onSelect:null`)).toBe(1);
    await app.keyboard.press("escape");
    expect(probeCount(app, `${ID}:onSelect:null`)).toBe(2);
  });

  test("every select is a combobox named for what it picks", async () => {
    const app = await openUnit(`${ID}-sync`);
    expect(app.accessibility(`id:${ID}-sync-fetch-remote`)?.name).toBe("Pull from");
    expect(app.accessibility(`id:${ID}-sync-fetch-branch`)?.name).toBe("Source branch");
    expect(app.accessibility(`id:${ID}-sync-push-remote`)?.name).toBe("Push to");
    expect(app.accessibility(`id:${ID}-sync-push-remote`)?.role).toBe("combobox");
  });

  test("the destination branch suggests the remote's branches that contain the typed text, as React's datalist does", async () => {
    const unit = `${ID}-single-remote`;
    const app = await openUnit(unit);
    expect(app.count(`id:${unit}-push-branch-suggestions`)).toBe(0);
    await app.type("label:Destination branch", "  ");
    expect(app.shows(`id:${unit}-push-branch-suggestion-feature/publish`)).toBe(true);
    expect(app.count(`id:${unit}-push-branch-suggestion-main`)).toBe(0);
    expect(app.accessibility(`id:${unit}-push-branch-suggestion-feature/publish`)?.role).toBe("option");
    await app.keyboard.press("arrowdown");
    expect(app.accessibility(`id:${unit}-push-branch-suggestion-feature/publish`)?.selected).toBe(true);
    await app.keyboard.press("enter");
    expect(app.value("label:Destination branch")).toBe("feature/publish");
    expect(app.count(`id:${unit}-push-branch-suggestions`)).toBe(0);
    expect(probeCount(app, selected(unit, { push: { remoteName: "origin", ref: "refs/heads/feature/publish" } }))).toBe(0);
    await app.keyboard.press("enter");
    expect(probeCount(app, selected(unit, { push: { remoteName: "origin", ref: "refs/heads/feature/publish" } }))).toBe(1);
  });

  test("pressing a suggestion fills the destination branch and Escape closes the list", async () => {
    const unit = `${ID}-single-remote`;
    const app = await openUnit(unit);
    await app.type("label:Destination branch", "  ");
    await app.press(`id:${unit}-push-branch-suggestion-feature/publish`);
    expect(app.value("label:Destination branch")).toBe("feature/publish");
    await app.type("label:Destination branch", " ");
    expect(app.shows(`id:${unit}-push-branch-suggestions`)).toBe(true);
    await app.keyboard.press("escape");
    expect(app.count(`id:${unit}-push-branch-suggestions`)).toBe(0);
    expect(probeCount(app, `${unit}:onSelect:null`)).toBe(0);
    await app.keyboard.press("escape");
    expect(probeCount(app, `${unit}:onSelect:null`)).toBe(1);
  });

  test("on a short window the dialog takes 85% of the height and scrolls to its buttons", async () => {
    const app = await openUnit(ID, { height: 300 });
    expect(app.layout(`id:${ID}-popup`)?.height).toBe(255);
    await app.scroll(`id:${ID}-scroll`, 400);
    expect(app.shows(`id:${ID}-submit`)).toBe(true);
  });
});

