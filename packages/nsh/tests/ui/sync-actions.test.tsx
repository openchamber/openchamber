import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { syncActionsStates } from "../../src/ui/sync-actions.states";
import interactions from "../../units/sync-actions/interactions.json";
import reactDark from "../../units/sync-actions/react.dark.layout.json";
import reactLight from "../../units/sync-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const selector = (part: string) => `id:sync-actions-${part}`;
function openEnglish(state?: string) {
  const params = { locale: "en" };
  return openUnit("sync-actions", {}, state ? { ...params, case: `sync-actions-${state}` } : params);
}

const keys = new Map([
  ["Escape", "escape"],
  ["ArrowDown", "down"],
  ["Enter", "enter"],
  ["End", "end"],
]);

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `sync-actions-${name}`);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if (step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

function expectControl(app: App, part: string, role: string, name: string, disabled = false) {
  expect(app.accessibility(selector(part))).toMatchObject({ role, name, disabled });
}

async function closePreview(app: App) {
  await app.waitFor(selector("menu-push"));
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows(selector("menu-push")));
}

async function expectDisabledPress(app: App, part: string) {
  await expect(app.press(selector(part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
}

describe("SyncActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sync-actions", { colorScheme: scheme });
      await app.waitFor("text:Pousser vers…");
      for (const { id } of syncActionsStates) {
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
    const app = await openUnit("sync-actions");
    await app.waitFor("text:Pousser vers…");
    await app.waitFor(selector("menu-fetch-upstream"));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text.trim());
  });

  test("published actions and counts keep their meaning as the toolbar gets narrower", async () => {
    const app = await openEnglish();
    expectControl(app, "publish-primary", "button", "Publish");
    expectControl(app, "push-to-primary", "button", "Push to…");
    expectControl(app, "detached-primary", "button", "Publish", true);
    for (const part of ["tracked", "idle", "narrow", "tight", "compact-idle"]) {
      expectControl(app, `${part}-primary`, "button", "Sync Changes");
      expectControl(app, `${part}-more`, "button", "More sync actions");
    }
    expect(app.count(`${selector("tracked-primary")} >> text:sync ↓2 ↑1`)).toBe(1);
    expect(app.count(`${selector("idle-primary")} >> text:sync`)).toBe(1);
    expect(app.count(`${selector("detached-primary")} >> text:Publish`)).toBe(1);
    expect(app.count(`${selector("narrow-primary")} >> text:↓2 ↑1`)).toBe(1);
    expect(app.count(selector("tight-label"))).toBe(0);
    expect(app.count(selector("compact-idle-label"))).toBe(0);
  });

  test("the split control disables the right actions and spins only during sync or publication", async () => {
    const app = await openEnglish();
    await closePreview(app);
    for (const part of ["disabled", "syncing", "publishing", "fetching", "pulling", "removing"]) {
      await expectDisabledPress(app, `${part}-primary`);
      await expectDisabledPress(app, `${part}-more`);
    }
    await expectDisabledPress(app, "empty-more");
    await expectDisabledPress(app, "dirty-behind-primary");
    await expectDisabledPress(app, "detached-primary");
    await expectDisabledPress(app, "no-branch-primary");
    for (const part of ["syncing", "publishing"]) expect(app.shows(selector(`${part}-spinner`))).toBe(true);
    for (const part of ["fetching", "pulling", "removing"]) expect(app.shows(selector(`${part}-spinner`))).toBe(false);
    expect(app.storage()[PROBE_KEY]).toBeUndefined();
  });

  test("each primary action runs once against the correct target", async () => {
    const app = await openEnglish();
    await closePreview(app);
    await app.press(selector("tracked-primary"));
    await app.press(selector("dirty-ahead-primary"));
    await app.press(selector("publish-primary"));
    await app.press(selector("push-to-primary"));
    await app.press(selector("missing-remote-primary"));
    for (const call of ["tracked:sync:origin", "dirty-ahead:sync:origin", "publish:publish", "push-to:publish", "missing-remote:choose"]) {
      expect(probeCount(app, `sync-actions-${call}`)).toBe(1);
    }
  });

  test("the menu names its items and pull, push, and fetch each act once and close", async () => {
    const app = await openEnglish();
    await play(app, "menu-pointer");
    expect(app.accessibility(selector("tracked-more"))?.expanded).toBe(true);
    expectControl(app, "tracked-push", "menuitem", "Push");
    expectControl(app, "tracked-pull", "menuitem", "Pull (rebase)");
    expectControl(app, "tracked-fetch-upstream", "menuitem", "Fetch from upstream git@example.com:team/plateforme-de-synchronisation-et-outils-de-deploiement-pour-les-projets.git");
    expectControl(app, "tracked-fetch-origin", "menuitem", "Fetch from origin git@example.com:team/app.git");
    expectControl(app, "tracked-remove-upstream", "button", "Remove remote upstream");
    expect(app.shows(selector("tracked-remove-origin"))).toBe(false);

    for (const [part, call] of [["pull", "pull:origin"], ["push", "publish"], ["fetch-upstream", "fetch:upstream"], ["fetch-origin", "fetch:origin"]]) {
      if (!app.shows(selector(`tracked-${part}`))) await app.press(selector("tracked-more"));
      await app.press(selector(`tracked-${part}`));
      expect(probeCount(app, `sync-actions-tracked:${call}`)).toBe(1);
      await app.waitUntil(() => !app.shows(selector("tracked-push")));
      expect(app.accessibility(selector("tracked-more"))?.expanded ?? false).toBe(false);
    }
  });

  test("tracked changes block rebasing while fetch and ahead-only push remain available", async () => {
    const app = await openEnglish();
    await play(app, "dirty-menu");
    expectControl(app, "dirty-behind-pull", "menuitem", "Pull (rebase)", true);
    await expectDisabledPress(app, "dirty-behind-pull");
    expectControl(app, "dirty-behind-push", "menuitem", "Push");
    expect(app.enabled(selector("dirty-behind-fetch-upstream"))).toBe(true);
    expect(app.enabled(selector("dirty-behind-fetch-origin"))).toBe(true);
    expect(probeCount(app, "sync-actions-dirty-behind:pull:origin")).toBe(0);
  });

  test("removing a remote never fetches it or removes its tracking remote", async () => {
    const app = await openEnglish();
    await play(app, "menu-removing");
    expect(probeCount(app, "sync-actions-menu:remove:upstream")).toBe(1);
    expect(probeCount(app, "sync-actions-menu:fetch:upstream")).toBe(0);
    expect(app.shows(selector("menu-remove-origin"))).toBe(false);
    expectControl(app, "menu-remove-upstream", "button", "Remove remote upstream", true);
    await expectDisabledPress(app, "menu-remove-upstream");
    expect(probeCount(app, "sync-actions-menu:remove:upstream")).toBe(1);
    expect(probeCount(app, "sync-actions-menu:fetch:upstream")).toBe(0);
    expect(app.shows(selector("menu-fetch-upstream"))).toBe(true);
  });

  test("keyboard activation opens the split menu and selects the first enabled action", async () => {
    const app = await openEnglish("idle");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(selector("idle-pull"));
    expectControl(app, "idle-push", "menuitem", "Push", true);
    await expectDisabledPress(app, "idle-push");
    await app.keyboard.press("enter");
    expect(probeCount(app, "sync-actions-idle:pull:origin")).toBe(1);
    expect(probeCount(app, "sync-actions-idle:publish")).toBe(0);
  });

  test("the blocked primary reason is reachable by Tab and Escape dismisses it", async () => {
    const app = await openEnglish("dirty-behind");
    await app.keyboard.press("tab");
    await app.waitFor(selector("dirty-behind-primary-tooltip"));
    expect(app.texts()).toContain("Commit or stash your changes before syncing");
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(selector("dirty-behind-primary-tooltip")));
  });

  test("Tab shows the hint of an enabled primary and of the arrow, and Escape hides each", async () => {
    const app = await openEnglish("tracked");
    for (const [part, text] of [["tracked-primary-tooltip", "Sync Changes"], ["tracked-more-tooltip", "More sync actions"]]) {
      await app.keyboard.press("tab");
      await app.waitFor(selector(part));
      expect(app.texts().some((shown) => shown.startsWith(text))).toBe(true);
      await app.keyboard.press("escape");
      await app.waitFor(selector(part), { state: "gone" });
    }
  });

  for (const [interaction, part, message] of [
    ["blocked-hint", "dirty-behind-primary-tooltip", "Commit or stash your changes before syncing"],
    ["detached-hint", "detached-primary-tooltip", "Check out a branch before pushing."],
    ["missing-remote-hint", "missing-remote-primary-tooltip", "No remotes configured"],
    ["more-hint", "tracked-more-tooltip", "More sync actions"],
    ["remove-hint", "menu-remove-tooltip-upstream", "Remove remote upstream"],
  ]) {
    test(`${interaction} shows its reason on hover`, async () => {
      const app = await openEnglish();
      await play(app, interaction);
      expect(app.shows(selector(part))).toBe(true);
      expect(app.texts()).toContain(message);
    });
  }

  test("arrow navigation skips a disabled push and highlights the pull", async () => {
    const app = await openEnglish();
    await play(app, "menu-skip-disabled");
    expectControl(app, "idle-push", "menuitem", "Push", true);
    await app.keyboard.press("enter");
    expect(probeCount(app, "sync-actions-idle:pull:origin")).toBe(1);
  });

  test("the menu opened with a pointer accepts arrow and Enter selection", async () => {
    const app = await openEnglish();
    await play(app, "menu-keyboard-pull");
    expect(probeCount(app, "sync-actions-tracked:pull:origin")).toBe(1);
    await app.waitUntil(() => !app.shows(selector("tracked-pull")));
  });

  test("Escape dismisses the menu without choosing an action", async () => {
    const app = await openEnglish();
    await play(app, "menu-dismiss");
    await app.waitUntil(() => !app.shows(selector("tracked-push")));
    expect(app.accessibility(selector("tracked-more"))?.expanded ?? false).toBe(false);
    expect(app.storage()[PROBE_KEY]).toBeUndefined();
  });

  for (const { interaction, part, name, disabled } of [
    { interaction: "publish-menu", part: "push-to-push", name: "Push to…", disabled: false },
    { interaction: "detached-menu", part: "detached-push", name: "Publish", disabled: true },
  ]) {
    test(`${interaction} shows the correct publication action`, async () => {
      const app = await openEnglish();
      await play(app, interaction);
      expectControl(app, part, "menuitem", name, disabled);
    });
  }

  test("the keyboard can reach the last remote in a scrolling menu", async () => {
    const app = await openEnglish();
    await play(app, "scrolled-menu");
    expect(app.layout(selector("scrolling-fetch-fork-9"))?.clipped).toBe(false);
    await app.keyboard.press("enter");
    expect(probeCount(app, "sync-actions-scrolling:fetch:fork-9")).toBe(1);
  });
});
