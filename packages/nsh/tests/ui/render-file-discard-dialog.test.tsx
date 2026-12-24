import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { fileDiscardState, fileDiscardUnit, renderFileDiscardDialogStates } from "../../src/ui/render-file-discard-dialog.states";
import interactions from "../../units/render-file-discard-dialog/interactions.json";
import reactDark from "../../units/render-file-discard-dialog/react.dark.layout.json";
import reactLight from "../../units/render-file-discard-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type Capture = {
  nodes: {
    testID: string;
    bounds: { height: number };
    background: string | null;
    text?: string;
    states?: { hover: { background: string | null } };
  }[];
};

const capture = (scheme: "light" | "dark"): Capture => scheme === "light" ? reactLight : reactDark;
const selector = (id: string, part?: string) => `id:${part ? `${id}-${part}` : id}`;
const openState = (id: string, colorScheme: "light" | "dark" = "light") => {
  const { width, height } = fileDiscardState(id);
  return openUnit(fileDiscardUnit, { width, height, colorScheme }, { state: id });
};

const actions = ["saveAndContinue", "discardAndContinue", "saveDraftsAndClose", "discardDraftsAndClose"];

function expectAction(app: App, id: string, expected?: string, count = 1) {
  for (const action of actions) {
    expect(probeCount(app, `${id}:${action}`)).toBe(action === expected ? count : 0);
  }
}

describe("renderFileDiscardDialog", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches the React reference and preserves shared geometry in every state (${scheme})`, async () => {
      const { nodes } = capture(scheme);
      const initial = fileDiscardState("");
      for (const part of [undefined, "backdrop", "header", "title", "description", "paths", "path-1", "path-2", "footer", "save", "discard"]) {
        expect(nodes.some((node) => `id:${node.testID}` === selector(initial.id, part))).toBe(true);
      }
      for (const state of renderFileDiscardDialogStates) {
        const app = await openState(state.id, scheme);
        const open = state.props.confirmDiscardOpen || state.props.paths !== undefined;
        if (open) await app.waitFor(selector(state.id));
        else await app.waitFor(selector(state.id, "trigger"));
        const parts = nodes.filter(({ testID }) => testID === state.id || testID.startsWith(`${state.id}-`)
          && !renderFileDiscardDialogStates.some((other) => other.id.length > state.id.length
            && (testID === other.id || testID.startsWith(`${other.id}-`))));
        if (open) {
          expectReactBox({ id: selector(state.id), fill: app.viewStyle(selector(state.id))?.backgroundColor ?? null }, {
            id: selector(state.id), fill: nodes.find((node) => node.testID === initial.id)?.background,
          });
          for (const action of ["save", "discard"]) {
            const reference = nodes.find((node) => node.testID === `${initial.id}-${action}`);
            const target = selector(state.id, action);
            expectReactBox({ id: reference?.testID, height: app.layout(target)?.height }, { id: reference?.testID, height: reference?.bounds.height });
            expectReactBox({ id: target, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
              id: target, fill: reference?.background,
            });
          }
        } else {
          expect(app.layout(selector(state.id))).toBeNull();
        }
        for (const part of parts) {
          const target = selector(part.testID);
          expectReactBox({ id: part.testID, height: app.layout(target)?.height, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
            id: part.testID, height: part.bounds.height, fill: part.background,
          });
          if (part.text) expect(app.texts()).toContain(part.text);
        }
      }
    });
  }

  for (const { id, props, locale, direction } of renderFileDiscardDialogStates) {
    test(`renders ${id} with the right controls and file rows`, async () => {
      const app = await openState(id);
      if (!props.confirmDiscardOpen && !props.paths) {
        await app.waitFor(selector(id, "trigger"));
        expect(app.shows(selector(id))).toBe(false);
        return;
      }

      await app.waitFor(selector(id));
      const labels = {
        en: ["Unsaved changes", "Save your edits before continuing?", "Save changes", "Discard"],
        fr: ["Modifications non enregistrées", "Enregistrer vos modifications avant de continuer ?", "Enregistrer les modifications", "Jeter"],
        ar: ["تغييرات غير محفوظة", "هل تريد حفظ تعديلاتك قبل المتابعة؟", "حفظ التغييرات", "تجاهل"],
      };
      const [title, description, save, discard] = labels[locale];
      expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: title, description });
      expect(app.accessibility(selector(id, "save"))).toMatchObject({
        role: "button", name: save, disabled: (props.confirmDiscardOpen ? props.isSaving : props.savingDrafts) ?? false,
      });
      expect(app.accessibility(selector(id, "discard"))).toMatchObject({ role: "button", name: discard, disabled: false });
      expect(app.count("role:button")).toBe(2);
      expect(app.layout(selector(id, "paths")) !== null).toBe(!props.confirmDiscardOpen && (props.paths?.length ?? 0) > 0);
      if (!props.confirmDiscardOpen && props.paths) {
        for (const [index, path] of props.paths.entries()) {
          expect(app.shows(selector(id, `path-${index + 1}`))).toBe(true);
          expect(app.texts()).toContain(path.slice(path.lastIndexOf("/") + 1));
          expect(app.accessibility(selector(id, `path-${index + 1}`))?.description).toBe(path);
        }
        expect(app.shows(selector(id, `path-${props.paths.length + 1}`))).toBe(false);
      }
      const saveBox = app.layout(selector(id, "save"));
      const discardBox = app.layout(selector(id, "discard"));
      if (!saveBox || !discardBox) throw new Error("Missing dialog actions");
      if (id.endsWith("-narrow")) expect(saveBox.y).toBeGreaterThan(discardBox.y);
      if (direction === "rtl") expect(saveBox.x).toBeGreaterThan(discardBox.x);
    });
  }

  const results = new Map([
    ["canvas-save", "saveAndContinue"],
    ["canvas-discard", "discardAndContinue"],
    ["drafts-save", "saveDraftsAndClose"],
    ["drafts-discard", "discardDraftsAndClose"],
    ["keyboard-save", "saveDraftsAndClose"],
    ["keyboard-discard", "discardAndContinue"],
    ["reverse-tab-discard", "discardDraftsAndClose"],
    ["save-can-retry", "saveDraftsAndClose"],
  ]);

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const id = interaction.from;
      const app = await openState(id);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step) await app.hover(selector(step.hover));
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
      }

      const scenario = interaction.id.slice(fileDiscardUnit.length + 1);
      const action = results.get(scenario);
      expectAction(app, id, action);
      const retrying = scenario === "save-can-retry";
      if (action && !retrying) {
        await app.waitUntil(() => !app.shows(selector(id)));
        return;
      }
      expect(app.shows(selector(id))).toBe(true);

      if (retrying) {
        expect(app.enabled(selector(id, "save"))).toBe(true);
        expect(app.shows(selector(id, "path-1"))).toBe(true);
        await app.press(selector(id, "save"));
        await app.waitUntil(() => !app.shows(selector(id)));
        expectAction(app, id, action, 2);
      }

      if (scenario === "canvas-escape" || scenario === "drafts-escape") {
        expect(probeCount(app, `${id}:keepCanvas`)).toBe(scenario === "canvas-escape" ? 1 : 0);
      }
      if (scenario === "tabs-wrap-to-save") {
        const rest = capture("light").nodes.find((node) => node.testID === `${id}-save`)?.background;
        expect(rest).toBeDefined();
        expect(app.viewStyle(selector(id, "save"))?.backgroundColor).not.toBe(rest);
        await app.keyboard.press("enter");
        expectAction(app, id, "saveDraftsAndClose");
      }
      if (scenario === "hover-save" || scenario === "hover-discard") {
        const part = scenario === "hover-save" ? "save" : "discard";
        const expected = capture("light").nodes.find((node) => node.testID === `${id}-${part}`)?.states?.hover;
        expect(expected).toBeDefined();
        expectReactBox({ id: selector(id, part), hover: app.viewStyle(selector(id, part))?.backgroundColor ?? null }, {
          id: selector(id, part), hover: expected?.background,
        });
      }
      if (scenario === "hover-file") {
        expect(app.accessibility(selector(id, "path-1"))?.description).toBe("/workspace/notes/draft.md");
      }
    });
  }

  for (const state of ["canvas-saving", "drafts-saving"]) {
    test(`${state}: the disabled save takes no press and discard still works`, async () => {
      const id = `${fileDiscardUnit}-${state}`;
      const app = await openState(id);
      await expect(app.press(selector(id, "save"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expectAction(app, id);
      await app.press(selector(id, "discard"));
      expectAction(app, id, state === "canvas-saving" ? "discardAndContinue" : "discardDraftsAndClose");
      await app.waitUntil(() => !app.shows(selector(id)));
    });
  }

  for (const state of ["canvas", "drafts"]) {
    test(`${state}: backdrop presses leave the prompt open`, async () => {
      const id = `${fileDiscardUnit}-${state}`;
      const app = await openState(id);
      await app.press(selector(id, "backdrop"), { position: { x: 8, y: 8 } });
      expect(app.shows(selector(id))).toBe(true);
      expect(probeCount(app, `${id}:keepCanvas`)).toBe(state === "canvas" ? 1 : 0);
      expectAction(app, id);
    });
  }

  test("settling the canvas prompt reveals the pending draft close", async () => {
    const id = `${fileDiscardUnit}-canvas-first`;
    const app = await openState(id);
    expect(app.enabled(selector(id, "save"))).toBe(true);
    expect(app.shows(selector(id, "paths"))).toBe(false);
    await app.press(selector(id, "discard"));
    await app.waitFor(selector(id, "path-1"));
    expect(app.enabled(selector(id, "save"))).toBe(false);
    expectAction(app, id, "discardAndContinue");
    await app.press(selector(id, "discard"));
    expect(probeCount(app, `${id}:discardDraftsAndClose`)).toBe(1);
    await app.waitUntil(() => !app.shows(selector(id)));
  });
});
