import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { WORKTREE_ID, WORKTREE_PATH, WORKTREE_PROJECT } from "../../src/ui/new-worktree-dialog.states";
import dark from "../../units/new-worktree-dialog/react.dark.layout.json";
import light from "../../units/new-worktree-dialog/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const part = (name: string) => `id:${WORKTREE_ID}-${name}`;
const branchInput = "label:feature/my-awesome-feature";
const folderInput = "label:my-worktree-directory";
const create = part("create");
const openState = (state: string) => openUnit(WORKTREE_ID, state === "mobile" ? { width: 390, height: 844 } : {}, { state });
const created = `created:${WORKTREE_PATH}`;
const setup = `setup:${WORKTREE_PROJECT.id}:trusted-project-setup`;
const creation = (branch: string, folder: string, start = "remotes/origin/main") => `create:${WORKTREE_PROJECT.id}:new:${branch}:${folder}:${start}`;

const focus = (app: App, field: string) => app.type(field, "");

async function replace(app: App, selector: string, value: string) {
  await focus(app, selector);
  if (headless(app)) {
    for (const _character of app.value(selector) ?? "") await app.keyboard.press("backspace");
  } else {
    await app.keyboard.press("mod+a");
  }
  await app.type(selector, value);
}

for (const [scheme, reference] of [["light", light], ["dark", dark]] as const) {
  test(`the worktree dialog renders the same body and footer in ${scheme}`, async () => {
    const app = await openUnit(WORKTREE_ID, { colorScheme: scheme });
    const ids = [WORKTREE_ID, `${WORKTREE_ID}-body`, `${WORKTREE_ID}-footer`];
    for (const id of ids) {
      expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
      await app.waitFor(`id:${id}`);
    }
    expectHeightsAndFills(app, reference, ids);
  });
}

test("a closed dialog opens to a new branch and Escape closes it", async () => {
  const app = await openState("closed");
  expect(app.count(`id:${WORKTREE_ID}`)).toBe(0);
  await app.press(part("open"));
  expect(app.value(branchInput)).toBe("artful-aardvark");
  expect(app.accessibility(create)?.role).toBe("button");
  expect(app.enabled(part("sync-folder"))).toBe(false);
  await app.keyboard.press("escape");
  expect(probeCount(app, "open:false")).toBe(1);
});

for (const state of ["desktop", "mobile"]) {
  test(`${state}: Enter in branch search leaves the worktree form open`, async () => {
    const app = await openState(state);
    await app.press(part("base-picker"));
    await app.type("label:Search branches...", "no-such-branch");
    await app.keyboard.press("enter");
    expect(probeCount(app, created)).toBe(0);
    expect(app.count(create)).toBe(1);
  });
  for (const field of [branchInput, folderInput]) {
    test(`${state}: Enter in ${field} creates once`, async () => {
      const app = await openState(state);
      await focus(app, field);
      await app.keyboard.press("enter");
      expect(probeCount(app, creation("artful-aardvark", "artful-aardvark"))).toBe(1);
      expect(probeCount(app, created)).toBe(1);
    });
  }
}

test("a linked issue survives a refresh of available worktrees and can be unlinked", async () => {
  const app = await openState("issue");
  expect(app.value(branchInput)).toBe("issue-7-artful-aardvark");
  expect(app.texts()).toContain("Started from the board");
  await app.keyboard.press("f6");
  expect(probeCount(app, "names-refreshed")).toBe(1);
  expect(app.value(folderInput)).toBe("issue-7-artful-aardvark");
  await app.press(part("unlink"));
  expect(app.texts()).not.toContain("Started from the board");
  expect(app.enabled(create)).toBe(false);
});

test("linked context that finishes after another draft opens is attached to the created draft", async () => {
  const app = await openState("issue");
  await app.press(create);
  expect(probeCount(app, creation("issue-7-artful-aardvark", "issue-7-artful-aardvark"))).toBe(1);
  await app.press(part("other-draft"));
  expect(probeCount(app, "attach:created-draft:Started from the board")).toBe(1);
  expect(probeCount(app, "attach:later-draft:Started from the board")).toBe(0);
});

test("tracker items display their identifier and carry it in both checkout names", async () => {
  const app = await openState("tracker");
  expect(app.texts()).toContain("ENG-12");
  expect(app.value(branchInput)).toBe("issue-ENG-12-artful-aardvark");
  expect(app.value(folderInput)).toBe("issue-ENG-12-artful-aardvark");
});

test("a review host uses a change-number branch and validates it before linking", async () => {
  const app = await openState("change");
  expect(app.value(branchInput)).toBe("change-1234");
  expect(app.value(folderInput)).toBe("change-1234");
  expect(app.enabled(branchInput)).toBe(false);
  expect(app.enabled(part("base-picker"))).toBe(false);
  expect(probeCount(app, "validate:change-1234:change-1234")).toBe(1);
});

test("existing-branch mode disables the base and forwards a live branch refresh", async () => {
  const app = await openState("desktop");
  await app.press(part("existing-branch"));
  expect(app.enabled(part("base-picker"))).toBe(false);
  expect(app.enabled(part("sync-folder"))).toBe(false);
  expect(app.enabled(create)).toBe(false);
  await app.press(part("fetch"));
  expect(probeCount(app, `fetch:${WORKTREE_PROJECT.path}:live`)).toBe(1);
  const loading = await openState("branches-loading");
  await loading.press(part("existing-branch"));
  expect(loading.enabled(part("fetch"))).toBe(false);
});

test("a non-Latin branch keeps the generated folder and passes setup through the host", async () => {
  const app = await openState("desktop");
  await replace(app, branchInput, "виправлення");
  expect(app.value(folderInput)).toBe("artful-aardvark");
  await app.press(create);
  expect(probeCount(app, creation("виправлення", "artful-aardvark"))).toBe(1);
  expect(probeCount(app, setup)).toBe(1);
});

test("custom folder names stop following the branch until reset", async () => {
  const app = await openState("desktop");
  await replace(app, folderInput, "custom-folder");
  await replace(app, branchInput, "feature/custom");
  expect(app.value(folderInput)).toBe("custom-folder");
  await app.press(part("sync-folder"));
  expect(app.value(folderInput)).toBe("feature-custom");
  expect(app.enabled(part("sync-folder"))).toBe(false);
});

test("blurring a field validates its names once and shows the authoritative collision", async () => {
  const app = await openState("validation-error");
  await replace(app, folderInput, "used-folder");
  await focus(app, branchInput);
  await app.waitFor("text:This worktree folder is already used");
  expect(probeCount(app, "validate:artful-aardvark:used-folder")).toBe(1);
  expect(app.enabled(create)).toBe(false);
});

test("the linked item exposes a web link and guards the app link", async () => {
  const web = await openState("issue");
  expect(web.accessibility(part("open-item"))?.role).toBe("link");
  await web.press(part("open-item"));
  expect(web.openedUrls()).toHaveLength(1);
  const app = await openState("app-link");
  expect(app.accessibility(part("open-item"))?.role).toBe("button");
  await app.press(part("open-item"));
  expect(app.texts().join(" ")).toContain("obsidian://open");
  expect(app.openedUrls()).toHaveLength(0);
  await app.keyboard.press("escape");
  expect(app.count(create)).toBe(1);
});

test("creating with a command shows the command state and blocks a second create", async () => {
  const app = await openState("command-running");
  await app.press(create);
  expect(app.texts()).toContain("Running your create command…");
  expect(app.enabled(create)).toBe(false);
  expect(app.enabled(part("cancel"))).toBe(false);
  expect(probeCount(app, creation("artful-aardvark", "artful-aardvark"))).toBe(1);
});

test("contributor actions do not run before checkout trust is confirmed", async () => {
  const app = await openState("contributor-trust");
  await app.press(create);
  await app.waitFor(part("trust-popup"));
  expect(probeCount(app, "trust:run")).toBe(0);
  expect(probeCount(app, created)).toBe(0);
  await app.press(part("trust-decline"));
  expect(probeCount(app, "trust:skip")).toBe(1);
  expect(probeCount(app, created)).toBe(1);
});
