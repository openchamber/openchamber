import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { projectEditDialogState, projectEditDialogStates } from "../../src/ui/project-edit-dialog.states";
import interactions from "../../units/project-edit-dialog/interactions.json";
import reactDark from "../../units/project-edit-dialog/react.dark.layout.json";
import reactLight from "../../units/project-edit-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const BASE = projectEditDialogStates[0].id;
const byId = (id: string) => `id:${id}`;
const displayed = (app: App, id: string) => app.count(byId(id)) > 0 && app.shows(byId(id));
const openState = (stateId: string) => {
  const state = projectEditDialogState(stateId);
  return openUnit("project-edit-dialog", { width: state.width, height: state.height }, { state: state.id });
};

type Step =
  | { press: string }
  | { hover: string }
  | { key: string }
  | { type: string; text: string }
  | { waitFor: string };

async function play(app: App, steps: readonly Step[]) {
  for (const step of steps) {
    if ("press" in step) await app.press(byId(step.press));
    else if ("hover" in step) await app.hover(byId(step.hover));
    else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
    else if ("type" in step) await app.type(byId(step.type), step.text);
    else await app.waitFor(byId(step.waitFor));
  }
}

const saveData = {
  label: "Atlas Docs",
  icon: null,
  color: null,
  iconBackground: null,
  defaultAgent: null,
  defaultModel: null,
  defaultVariant: null,
};

describe("ProjectEditDialog", () => {
  for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the popup and its controls have React's height and fill (${colorScheme})`, async () => {
      const app = await openUnit("project-edit-dialog", { colorScheme });
      for (const id of [BASE, `${BASE}-close`, `${BASE}-backdrop`, `${BASE}-panel`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        if (!expected) continue;
        expectReactBox({
          id,
          height: app.layout(byId(id))?.height,
          fill: app.viewStyle(byId(id))?.backgroundColor ?? null,
        }, { id, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("project-edit-dialog");
    await app.waitFor(byId(`${BASE}-panel-header-name`));
    const texts = app.texts();
    expect(texts).toContain("/workspace/atlas");
    for (const node of reactLight.nodes) {
      if (node.text && (node.testID === `${BASE}-trigger` || node.testID?.startsWith(`${BASE}-panel-tabs-`))) {
        expect(texts).toContain(node.text);
      }
    }
    expect(app.value(byId(`${BASE}-panel-header-name`))).toBe("Atlas");
  });

  for (const state of projectEditDialogStates) {
    test(`mounts the correct content in ${state.id}`, async () => {
      const app = await openState(state.id);
      if (state.props.open) await app.waitFor(byId(state.id));
      expect(displayed(app, state.id)).toBe(state.props.open);
      expect(displayed(app, `${state.id}-panel`)).toBe(state.props.open && Boolean(state.props.project));
      if (!state.props.open) return;
      expect(app.accessibility("role:dialog")?.role).toBe("dialog");
      expect(app.accessibility(byId(`${state.id}-close`))).toMatchObject({
        role: "button",
        name: state.locale === "ar" ? "إغلاق" : "Close",
        disabled: false,
      });
      const popup = app.layout(byId(state.id));
      const close = app.layout(byId(`${state.id}-close`));
      expect(popup?.height).toBe(Math.min(state.height * 0.85, 640));
      expect(popup?.width).toBe(Math.min(state.width - 32, 672));
      expect(close?.y).toBe((popup?.y ?? 0) + 10);
      expect(state.locale === "ar"
        ? (close?.x ?? 0) - (popup?.x ?? 0)
        : (popup?.x ?? 0) + (popup?.width ?? 0) - (close?.x ?? 0) - 28).toBe(10);
    });
  }

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const id = scenario.from;
      const app = await openState(id);
      await play(app, scenario.steps);
      switch (scenario.id) {
        case "project-edit-dialog-closed-with-button":
        case "project-edit-dialog-closed-with-escape":
        case "project-edit-dialog-empty-keyboard-close":
          expect(displayed(app, id)).toBe(false);
          expect(probeCount(app, `${id}:open:false`)).toBe(1);
          break;
        case "project-edit-dialog-manage-worktrees":
          expect(displayed(app, id)).toBe(false);
          expect(app.texts()).toContain("project-edit-example");
          expect(probeCount(app, `${id}:open:false`)).toBe(1);
          expect(probeCount(app, `${id}:worktrees:project-edit-example:false`)).toBe(1);
          break;
        case "project-edit-dialog-no-worktrees-destination":
          expect(app.accessibility(byId(`${id}-panel-tabs-worktrees`))?.selected).toBe(true);
          expect(displayed(app, `${id}-panel-worktrees-manage-open`)).toBe(false);
          expect(probeCount(app, `${id}:open:false`)).toBe(0);
          break;
        case "project-edit-dialog-opened":
        case "project-edit-dialog-reopened":
          expect(app.accessibility(byId(`${id}-panel-tabs-general`))?.selected).toBe(true);
          expect(probeCount(app, `${id}:trigger`)).toBe(scenario.id.endsWith("-reopened") ? 2 : 1);
          await app.keyboard.press("x");
          expect(app.value(byId(`${id}-panel-header-name`))).toContain("x");
          break;
        case "project-edit-dialog-actions":
        case "project-edit-dialog-worktrees":
        case "project-edit-dialog-environment": {
          const tab = scenario.id.slice("project-edit-dialog-".length);
          expect(app.accessibility(byId(`${id}-panel-tabs-${tab}`))).toMatchObject({ role: "tab", selected: true, disabled: false });
          expect(app.accessibility(byId(`${id}-panel-tabs-general`))?.selected).toBe(false);
          if (tab === "worktrees") {
            expect(app.accessibility(byId(`${id}-panel-worktrees-manage-open`))).toMatchObject({
              role: "button", name: "Manage worktrees", disabled: false,
            });
          }
          break;
        }
        case "project-edit-dialog-close-hover":
          expect(displayed(app, id)).toBe(true);
          expect(app.viewStyle(byId(`${id}-close`))?.backgroundColor ?? null).toBeNull();
          expect(probeCount(app, `${id}:open:false`)).toBe(0);
          break;
        case "project-edit-dialog-renamed": {
          const saved = `${id}:save:${JSON.stringify(saveData)}`;
          await app.waitUntil(() => probeCount(app, saved) > 0);
          expect(probeCount(app, saved)).toBe(1);
          expect(app.count(`${byId(`${id}-panel-header-name`)} >> label:Project name`)).toBe(1);
          break;
        }
      }
    });
  }

  test("a backdrop press dismisses the popup once", async () => {
    const app = await openUnit("project-edit-dialog");
    await app.press(byId(`${BASE}-backdrop`), { position: { x: 8, y: 8 } });
    expect(displayed(app, BASE)).toBe(false);
    expect(probeCount(app, `${BASE}:open:false`)).toBe(1);
  });
});

test("a name typed just before Edit project closes is saved to that project", async () => {
  const alias = "project-edit-dialog-base";
  const app = await openUnit("project-edit-dialog");
  const field = `id:${alias}-panel-header-name`;
  await app.waitFor(field);
  await app.type(field, " Docs");
  await app.press(`id:${alias}-close`);
  await app.waitUntil(() => probeCount(app, `${alias}:saved-project:project-edit-example`) > 0);
  expect(probeCount(app, `${alias}:saved-project:project-edit-example`)).toBe(1);
});

test("a command half typed in Edit project keeps its tab, text and focus while the projects list changes", async () => {
  const alias = "project-edit-dialog-base";
  const app = await openUnit("project-edit-dialog", {}, { projects: "live" });
  const field = `id:${alias}-panel-worktrees-setup-commands-command-1-input`;
  const name = `id:${alias}-panel-header-name`;
  await app.press("text:Worktrees");
  await app.waitFor(field);
  await app.type(field, " half");
  await app.keyboard.press("mod+shift+o");
  await app.waitUntil(() => probeCount(app, `${alias}:renamed:Other far`) === 1);
  await app.keyboard.press("x");
  expect(app.count(field)).toBe(1);
  expect(app.value(field)).toBe("echo one halfx");
  await app.keyboard.press("mod+shift+u");
  await app.waitUntil(() => probeCount(app, `${alias}:renamed:Atlas far`) === 1);
  await app.keyboard.press("y");
  expect(app.count(field)).toBe(1);
  expect(app.value(field)).toBe("echo one halfxy");
  expect(app.value(name)).not.toMatch(/[xy]/);
  expect(probeCount(app, `${alias}:request:config`)).toBe(1);
});
