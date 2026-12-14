import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { PR_BODY, PR_BRANCH, PR_SECTION_ID, PR_SETTLED_ID, PR_TITLE, prDirectory, prProject, prStates } from "../../src/ui/pull-request-section.states";
import dark from "../../units/pull-request-section/react.dark.layout.json";
import light from "../../units/pull-request-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const part = (name: string) => `id:${PR_SECTION_ID}-${name}`;
const state = (name: string) => openUnit(PR_SECTION_ID, {}, { state: name });

for (const [scheme, reference] of [["light", light], ["dark", dark]] as const) {
  test(`the change request form matches React in ${scheme}`, async () => {
    const app = await openUnit(PR_SECTION_ID, { colorScheme: scheme });
    const ids = [PR_SECTION_ID, `${PR_SECTION_ID}-body`, `${PR_SECTION_ID}-form`];
    for (const id of ids) {
      expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
      await app.waitFor(`id:${id}`);
    }
    expectHeightsAndFills(app, reference, ids);
  });
}

test("the base branch hides the form and pending status keeps creation out of reach", async () => {
  const base = await state("base-branch");
  expect(base.count(part("create"))).toBe(0);
  const waiting = await state("binding-loading");
  expect(waiting.count(part("loading"))).toBe(1);
  expect(waiting.count(part("create"))).toBe(0);
});

test("a failed capability read disables creation until a successful retry", async () => {
  const app = await state("capability-error");
  expect(app.enabled(part("create"))).toBe(false);
  await app.press(part("retry-capabilities"));
  expect(probeCount(app, "retry-capabilities")).toBe(1);
  expect(app.count(part("capability-error"))).toBe(0);
  expect(app.enabled(part("create"))).toBe(true);
});

test("a disconnected host offers settings and a failed binding offers a separate retry", async () => {
  const app = await state("disconnected");
  expect(app.enabled(part("create"))).toBe(false);
  await app.press(part("settings"));
  expect(probeCount(app, "settings")).toBe(1);
  const failed = await state("binding-error");
  expect(failed.count(part("status-error"))).toBe(1);
  await failed.press(part("retry-binding"));
  expect(probeCount(failed, "retry-binding")).toBe(1);
});

test("Generate with notes sends the shown comparison and updates both form fields", async () => {
  const app = await state("create");
  await app.press(part("generate-options"));
  await app.press(part("with-notes"));
  await app.type(part("notes"), "Mention the checkout tests");
  await app.press(part("generate"));
  expect(probeCount(app, `generate:/workspace/pr-create:origin/main:${PR_BRANCH}:Mention the checkout tests`)).toBe(1);
  expect(app.value("label:Title")).toBe(PR_TITLE);
  expect(app.value(part("description-field"))).toBe(PR_BODY);
  expect(probeCount(app, "generated")).toBe(1);
  await app.press(part("remove-notes"));
  expect(app.count(part("notes"))).toBe(0);
});

test("the draft radio option changes the request payload", async () => {
  const app = await state("create");
  await app.press(part("create-kind"));
  expect(app.accessibility(part("draft"))?.role).toBe("menuitemradio");
  await app.press(part("draft"));
  expect(probeCount(app, "draft:true")).toBe(1);
  const title = app.value("label:Title");
  await app.press(part("create"));
  expect(probeCount(app, `create:team:main:${PR_BRANCH}:${title}:true:`)).toBe(1);
});

test("unpublished branches publish before creating while fork creations keep the upstream target", async () => {
  const app = await state("unpublished");
  const title = app.value("label:Title");
  await app.press(part("create"));
  expect(probeCount(app, "publish")).toBe(1);
  expect(probeCount(app, `create:team:main:${PR_BRANCH}:${title}:false:`)).toBe(1);
  const fork = await state("upstream");
  const forkTitle = fork.value("label:Title");
  await fork.press(part("create"));
  expect(probeCount(fork, `create:upstream:trunk:${PR_BRANCH}:${forkTitle}:false:`)).toBe(1);
});

test("historical requests show an external action without blocking the next request", async () => {
  const app = await state("closed");
  const fixture = prStates.find((entry) => entry.name === "closed")!;
  expect(app.count(part("history"))).toBe(1);
  await app.press(part("history-open"));
  expect(probeCount(app, `external:${prProject(fixture).url}/pull/42`)).toBe(1);
  expect(app.enabled(part("create"))).toBe(true);
  await app.press(part("walkthrough"));
  expect(probeCount(app, `walkthrough:${prDirectory(fixture)}:42`)).toBe(1);
});

test("a missing Change-Id blocks review submission, and an existing review uploads to its own base", async () => {
  const pending = await state("review-amend");
  expect(pending.enabled(part("push-review"))).toBe(false);
  const ready = await state("review");
  expect(ready.enabled(part("push-review"))).toBe(true);
  await ready.press(part("push-review"));
  expect(probeCount(ready, "review:main::")).toBe(1);
  const patchset = await state("review-patchset");
  expect(patchset.texts().join(" ")).toContain("5");
  await patchset.press(part("upload-patchset"));
  expect(probeCount(patchset, "review:main::")).toBe(1);
  const uploaded = await state("review-uploaded");
  expect(uploaded.count(part("upload-patchset"))).toBe(0);
});

test("creation and generation disable their controls while awaiting completion", async () => {
  const creating = await state("create-pending");
  await creating.press(part("create"));
  expect(creating.enabled(part("create"))).toBe(false);
  expect(creating.enabled(part("create-kind"))).toBe(false);
  const generating = await state("generate-pending");
  await generating.press(part("generate"));
  expect(generating.enabled(part("generate"))).toBe(false);
  expect(generating.enabled(part("generate-options"))).toBe(false);
});

test("every state shows the settled marker the capture waits for", async () => {
  for (const { name } of prStates) {
    const app = await state(name);
    expect({ name, settled: app.count(`id:${PR_SETTLED_ID}`) }).toEqual({ name, settled: 1 });
  }
});

test("the Change-Id read decides the review notice and whether a review can be pushed", async () => {
  const loading = await state("review-loading");
  expect(loading.shows(part("review-loading"))).toBe(true);
  expect(loading.enabled(part("push-review"))).toBe(false);
  const failed = await state("review-failed");
  expect(failed.texts()).toContain(t("gitView.change.push.readFailed"));
  expect(failed.enabled(part("push-review"))).toBe(false);
  const empty = await state("review-empty");
  expect(empty.texts()).toContain(t("gitView.change.push.nothingToPush"));
  expect(empty.enabled(part("push-review"))).toBe(false);
  const rebase = await state("review-rebase");
  expect(rebase.texts()).toContain(t("gitView.change.changeId.missingMany", { count: 2 }));
  expect(rebase.count(part("review-add"))).toBe(0);
  expect(rebase.enabled(part("push-review"))).toBe(false);
  const ready = await state("review");
  expect(ready.texts()).toContain("Update checkout summary");
  expect(ready.count(part("review-add"))).toBe(0);
});

test("adding a Change-Id asks first and amends the checked tip once", async () => {
  const app = await state("review-amend");
  expect(app.texts()).toContain(t("gitView.change.changeId.missingTip"));
  await app.press(part("review-add"));
  await app.waitFor(part("confirm-action"));
  expect(probeCount(app, `change-id:${prDirectory(prStates.find((entry) => entry.name === "review-amend")!)}:${"a".repeat(40)}`)).toBe(0);
  await app.press(part("confirm-action"));
  await app.waitUntil(() => probeCount(app, `change-id:/workspace/pr-review-amend:${"a".repeat(40)}`) === 1);
});

test("an open request shows its preview, built from the request itself, and refreshes through the host", async () => {
  const app = await state("review-upload");
  expect(app.shows("id:branch-pull-preview")).toBe(true);
  expect(app.count(part("loading"))).toBe(0);
  expect(app.texts()).toContain(t("gitView.change.push.uploadNew"));
  await app.press(`label:${t("references.picker.preview.refresh")}`);
  await app.waitUntil(() => probeCount(app, "refresh:true:true") === 1);
  expect(probeCount(app, "provider-reads:review-host:team/app#42")).toBe(1);
  expect(probeCount(app, "preview-detail")).toBe(1);
  const live = await state("live");
  expect(live.shows("id:branch-pull-preview")).toBe(true);
  expect(live.count(part("upload-patchset"))).toBe(0);
});

test("a created request opens its preview at once", async () => {
  const app = await state("create");
  const title = app.value("label:Title");
  await app.press(part("create"));
  expect(probeCount(app, `create:team:main:${PR_BRANCH}:${title}:false:`)).toBe(1);
  await app.waitFor("id:branch-pull-preview");
  expect(app.count(part("form"))).toBe(0);
});

test("a manual refresh holds the settled marker until its busy period ends", async () => {
  const app = await state("create");
  expect(app.count(`id:${PR_SETTLED_ID}`)).toBe(1);
  await app.press(part("refresh"));
  expect(probeCount(app, "refresh:true:false")).toBe(1);
  expect(app.count(`id:${PR_SETTLED_ID}`)).toBe(0);
  expect(app.enabled(part("refresh"))).toBe(false);
  await app.waitFor(`id:${PR_SETTLED_ID}`);
  expect(app.enabled(part("refresh"))).toBe(true);
});

