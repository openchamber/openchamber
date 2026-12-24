import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { gitPanelSyncActionsStates, origin, upstream } from "../../src/ui/git-panel-sync-actions.states";
import interactions from "../../units/git-panel-sync-actions/interactions.json";
import reactDark from "../../units/git-panel-sync-actions/react.dark.layout.json";
import reactLight from "../../units/git-panel-sync-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "git-panel-sync-actions";
const nativeID = (id: string) => id.replace(/(?<!-tooltip)-trigger(?=-tooltip$|$)/, "-more").replace(/-remove-(.+)-tooltip$/, "-remove-tooltip-$1");
const selector = (id: string) => id.endsWith("-menu") ? "role:menu" : `id:${nativeID(id)}`;
const part = (state: string, control: string) => selector(`${unit}-${state}-${control}`);
const keys = new Map([
  ["Tab", "tab"],
  ["Enter", "enter"],
  ["Space", "space"],
  ["ArrowDown", "down"],
  ["Escape", "escape"],
]);
const syncName = "Synchroniser les modifications";
const moreName = "Plus d'actions de synchronisation";

async function openFixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor(part("base", "primary"));
  return app;
}

function expectControl(app: App, state: string, control: string, role: string, name: string, disabled: boolean) {
  const node = app.accessibility(part(state, control));
  expect({ role: node?.role, name: node?.name, disabled: node?.disabled }).toEqual({ role, name, disabled });
}

async function expectDisabledPress(app: App, state: string, control: string) {
  await expect(app.press(part(state, control))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
}

const expectedCalls = new Map([
  ["click-sync", `base:sync:${JSON.stringify(origin)}`],
  ["click-publish", "publish:publish"],
  ["click-choose", "missing-tracking-remote:choose"],
  ["click-push", "base:publish"],
  ["click-pull", `base:pull:${JSON.stringify(origin)}`],
  ["click-fetch", `base:fetch:${JSON.stringify(upstream)}`],
  ["click-remove", `base:remove:${JSON.stringify(upstream)}`],
  ["keyboard-sync", `base:sync:${JSON.stringify(origin)}`],
  ["keyboard-space", `base:sync:${JSON.stringify(origin)}`],
  ["keyboard-pull", `base:pull:${JSON.stringify(origin)}`],
]);

const tooltipText = new Map([
  ["hover-primary", "Synchroniser les modifications (2 en retard, 1 en avance)"],
  ["keyboard-focus", "Synchroniser les modifications (2 en retard, 1 en avance)"],
  ["hover-trigger", moreName],
  ["hover-dirty", "Commitez ou mettez vos modifications en stash avant la synchronisation"],
  ["hover-remove", "Supprimer le remote"],
]);

describe("GitPanelSyncActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openFixture(scheme);
      const ids = react.nodes.map((node: { testID: string | null }) => node.testID);
      for (const { id, inSpace } of gitPanelSyncActionsStates) {
        expect(ids).toContain(`${id}-frame`);
        expect(ids.includes(id)).toBe(!inSpace);
        expect(app.count(selector(id))).toBe(inSpace ? 0 : 1);
        if (inSpace) continue;
        expect(ids).toContain(`${id}-primary`);
        expect(ids).toContain(`${id}-trigger`);
      }
      expectReferenceBoxes(app, { nodes: react.nodes.map((node) => ({ ...node, testID: nativeID(node.testID) })) });
    });
  }

  test("shows React's translated texts and uses the same primary labels and counts", async () => {
    const app = await openFixture();
    expect(app.texts()).toContain("synchroniser ↓2 ↑1");
    const textOf = (state: string, text: string) => app.shows(`${part(state, "primary")} >> text:${text}`);
    expect(textOf("base", "synchroniser ↓2 ↑1")).toBe(true);
    expect(textOf("clean", "synchroniser")).toBe(true);
    expect(textOf("detached", "Publier")).toBe(true);
    expect(textOf("publish", "Publier")).toBe(true);
    expect(textOf("push-to", "Pousser vers…")).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expect(app.texts()).toContain(node.text);
  });

  test("unmounts all sync actions in an isolated space and restores them on leaving", async () => {
    const app = await openFixture();
    expect(app.count(part("space", "primary"))).toBe(0);
    expect(app.count(part("space", "trigger"))).toBe(0);
    await app.host.send(`${unit}:space`, false);
    expectControl(app, "space", "primary", "button", syncName, false);
    expectControl(app, "space", "trigger", "button", moreName, false);
    await app.press(part("space", "trigger"));
    await app.waitFor(part("space", "pull"));
    await app.host.send(`${unit}:space`, true);
    expect(app.count(part("space", "primary"))).toBe(0);
    expect(app.count(part("space", "trigger"))).toBe(0);
    expect(app.count(part("space", "pull"))).toBe(0);
    await app.host.send(`${unit}:space`, false);
    expect(app.accessibility(part("space", "trigger"))?.expanded ?? false).toBe(false);
    expect(probeCount(app, `${unit}-space:sync:${JSON.stringify(origin)}`)).toBe(0);
  });

  test("reverses the order of the two buttons in an RTL frame", async () => {
    const app = await openFixture();
    const x = (state: string, button: string) => app.layout(part(state, button))?.x ?? Number.NaN;
    expect(x("base", "primary")).toBeLessThan(x("base", "trigger"));
    expect(x("rtl", "primary")).toBeGreaterThan(x("rtl", "trigger"));
  });

  test("uses button roles and disables only the actions blocked by repository or operation state", async () => {
    const app = await openFixture();
    for (const { id, inSpace, props } of gitPanelSyncActionsStates) {
      if (inSpace) continue;
      const state = id.slice(unit.length + 1);
      const disabled = ["disabled", "syncing", "publishing", "fetching", "pulling", "removing"].includes(state);
      const primaryDisabled = disabled || ["detached", "no-branch", "dirty"].includes(state);
      const triggerDisabled = disabled || state === "no-remotes";
      const name = props.hasTracking ? syncName : state === "push-to" ? "Pousser vers…" : "Publier";
      expectControl(app, state, "primary", "button", name, primaryDisabled);
      expectControl(app, state, "trigger", "button", moreName, triggerDisabled);
      if (primaryDisabled) await expectDisabledPress(app, state, "primary");
      if (triggerDisabled) await expectDisabledPress(app, state, "trigger");
      expect(probeCount(app, `${id}:publish`)).toBe(0);
      expect(probeCount(app, `${id}:sync:${JSON.stringify(origin)}`)).toBe(0);
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openFixture();
      const scenario = interaction.id.slice(unit.length + 1);
      const state = interaction.from.slice(unit.length + 1);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("key" in step && step.key) {
          const key = keys.get(step.key);
          if (!key) throw new Error(`Unknown interaction key ${step.key}`);
          await app.keyboard.press(key);
        }
        if (step.waitFor) await app.waitFor(selector(step.waitFor));
      }

      const expected = expectedCalls.get(scenario);
      for (const recorded of new Set(expectedCalls.values())) {
        expect(probeCount(app, `${unit}-${recorded}`)).toBe(recorded === expected ? 1 : 0);
      }
      if (scenario === "click-remove") {
        expect(app.shows(part("base", "menu"))).toBe(true);
        expectControl(app, "base", "remove-upstream", "button", "Supprimer le remote", true);
        await expectDisabledPress(app, "base", "remove-upstream");
        expect(probeCount(app, `${unit}-${expected}`)).toBe(1);
        expect(probeCount(app, `${unit}-base:fetch:${JSON.stringify(upstream)}`)).toBe(0);
      }
      if (scenario === "keyboard-escape" || ["click-push", "click-pull", "click-fetch", "keyboard-pull"].includes(scenario)) {
        await app.waitUntil(() => !app.shows(part(state, "menu")));
        expect(app.accessibility(part(state, "trigger"))?.expanded ?? false).toBe(false);
      }
      if (scenario === "keyboard-escape") {
        await app.keyboard.press("enter");
        await app.waitFor(part(state, "menu"));
      }
      const tooltip = tooltipText.get(scenario);
      if (tooltip) expect(app.texts()).toContain(tooltip);
      if (!scenario.startsWith("menu-")) return;

      const props = gitPanelSyncActionsStates.find(({ id }) => id === interaction.from)?.props;
      if (!props) throw new Error(`Unknown fixture state ${interaction.from}`);
      expect(app.accessibility(part(state, "menu"))?.role).toBe("menu");
      expect(app.accessibility(part(state, "trigger"))?.expanded).toBe(true);
      const pushDisabled = state === "behind" || state === "detached";
      const pullDisabled = ["dirty", "publish", "push-to", "detached"].includes(state);
      const pushName = props.hasTracking ? "Pousser" : state === "push-to" ? "Pousser vers…" : "Publier";
      expectControl(app, state, "push", "menuitem", pushName, pushDisabled);
      expectControl(app, state, "pull", "menuitem", "Tirer (rebase)", pullDisabled);
      if (pushDisabled) await expectDisabledPress(app, state, "push");
      if (pullDisabled) await expectDisabledPress(app, state, "pull");
      for (const { name } of props.remotes) {
        const node = app.accessibility(part(state, `fetch-${name}`));
        expect(node?.role).toBe("menuitem");
        expect(node?.name.startsWith(`Récupérer depuis ${name}`)).toBe(true);
        expect(node?.disabled).toBe(false);
      }
      if (state === "base" || state === "rtl") {
        expectControl(app, state, "remove-upstream", "button", "Supprimer le remote", false);
        expect(app.count(part(state, "remove-origin"))).toBe(0);
        expect(app.texts()).toContain(upstream.fetchUrl);
      } else {
        expect(app.count(part(state, "remove-upstream"))).toBe(0);
      }
      expect(probeCount(app, `${unit}-${state}:publish`)).toBe(0);
      expect(probeCount(app, `${unit}-${state}:pull:${JSON.stringify(origin)}`)).toBe(0);
      expect(app.shows(part(state, "menu"))).toBe(true);
    });
  }
});
