import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { SAVE_PROJECT_PLAN_DIALOG as unit, saveProjectPlanDialogState, saveProjectPlanDialogStates } from "../../src/ui/save-project-plan-dialog.states";
import interactions from "../../units/save-project-plan-dialog/interactions.json";
import reactDark from "../../units/save-project-plan-dialog/react.dark.layout.json";
import reactLight from "../../units/save-project-plan-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  states: { hover: { background: string | null } };
};
type Reference = { nodes: ReferenceNode[] };
const lightReference: Reference = reactLight;

const byId = (id: string) => `id:${id}`;
const part = (id: string, name: string) => byId(`${id}-${name}`);
const base = saveProjectPlanDialogState(undefined);

async function openState(id: string, colorScheme: "light" | "dark" = "light") {
  const state = saveProjectPlanDialogState(id);
  const app = await openUnit(unit, { width: state.width, colorScheme }, { state: id });
  await app.waitFor(state.props.open ? byId(id) : part(id, "trigger"));
  return app;
}

function expectSaved(app: App, id: string, title: string) {
  expect(probeCount(app, "save")).toBe(1);
  expect(probeCount(app, `title:${title}`)).toBe(1);
  expect(probeCount(app, "open:false")).toBe(0);
  expect(app.accessibility(part(id, "save"))).toMatchObject({ role: "button", name: "Saving...", disabled: true });
}

async function expectClosed(app: App, id: string) {
  await app.waitFor(byId(id), { state: "gone" });
  expect(probeCount(app, "open:false")).toBe(1);
  expect(probeCount(app, "save")).toBe(0);
}

describe("SaveProjectPlanDialog", () => {
  const schemes: readonly (readonly ["light" | "dark", Reference])[] = [["light", lightReference], ["dark", reactDark]];
  for (const [scheme, react] of schemes) {
    test(`the open state has the React boxes, fills and texts in ${scheme}`, async () => {
      const app = await openState(base.id, scheme);
      expect(react.nodes.some((node) => node.testID === base.id)).toBe(true);
      for (const node of react.nodes) {
        const selector = byId(node.testID);
        expectReactBox({
          id: node.testID,
          height: app.layout(selector)?.height,
          fill: app.viewStyle(selector)?.backgroundColor ?? null,
        }, { id: node.testID, height: node.bounds.height, fill: node.background });
        if (node.text) expect(app.texts()).toContain(node.text);
      }
    });
  }

  for (const state of saveProjectPlanDialogStates) {
    test(`draws ${state.id}`, async () => {
      const app = await openState(state.id);
      expect(app.shows(byId(state.id))).toBe(state.props.open);
      if (!state.props.open) return;

      const input = part(state.id, "input");
      expect(app.value(input)).toBe(state.props.initialTitle);
      expect(app.enabled(part(state.id, "save"))).toBe(!state.props.saving && !!state.props.initialTitle.trim());
      expect(app.enabled(part(state.id, "cancel"))).toBe(!state.props.saving);
      if (state.props.sourceText) expect(app.texts()).toContain(state.props.sourceText);
      if (state.id.endsWith("-rtl")) {
        expect(app.accessibility("role:dialog")?.name).toBe("حفظ خطة المشروع");
        expect(app.value("label:العنوان")).toBe(state.props.initialTitle);
        expect(app.layout(part(state.id, "save"))!.x).toBeLessThan(app.layout(part(state.id, "cancel"))!.x);
      }
      if (state.id.endsWith("-narrow")) {
        expect(app.layout(byId(state.id))?.width).toBe(state.width - 32);
        expect(app.layout(part(state.id, "save"))!.y).toBeLessThan(app.layout(part(state.id, "cancel"))!.y);
      }
      if (!state.props.sourceText) expect(app.layout(part(state.id, "preview-frame"))?.height).toBe(18);
    });
  }

  test("names the dialog and associates the visible Title label with the editable field", async () => {
    const app = await openState(base.id);
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "Save Project Plan",
      description: "Save this plan into your project as a Markdown file.",
    });
    expect(app.accessibility(part(base.id, "heading"))?.role).toBe("header");
    const field = app.accessibility("label:Title");
    expect(field).toMatchObject({ name: "Title", disabled: false });
    expect(field?.role ?? "textbox").toBe("textbox");
    expect(app.value("label:Title")).toBe(base.props.initialTitle);
    expect(app.accessibility(part(base.id, "cancel"))).toMatchObject({ role: "button", name: "Cancel", disabled: false });
    expect(app.accessibility(part(base.id, "save"))).toMatchObject({ role: "button", name: "Save", disabled: false });
    expect(app.accessibility("label:Close")).toMatchObject({ role: "button", name: "Close", disabled: false });
    await app.keyboard.press("x");
    expect(app.value("label:Title")).toBe(`${base.props.initialTitle}x`);
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const id = scenario.from;
      const app = await openState(id);
      const fills = {
        cancel: app.viewStyle(part(id, "cancel"))?.backgroundColor,
        save: app.viewStyle(part(id, "save"))?.backgroundColor,
      };

      for (const step of scenario.steps) {
        if ("press" in step && step.press) await app.press(byId(step.press));
        if ("hover" in step) await app.hover(byId(step.hover));
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("type" in step && step.type) await app.type(byId(step.type), step.text);
        if ("waitFor" in step && step.waitFor) await app.waitFor(byId(step.waitFor));
      }

      const result = scenario.id.slice(unit.length + 1);
      switch (result) {
        case "opened":
        case "reopened":
          expect(app.value(part(id, "input"))).toBe(base.props.initialTitle);
          await app.keyboard.press("x");
          expect(app.value(part(id, "input"))).toBe(`${base.props.initialTitle}x`);
          expect(probeCount(app, "open:false")).toBe(result === "reopened" ? 1 : 0);
          break;
        case "cancelled":
        case "dismissed":
        case "keyboard-cancelled":
        case "keyboard-closed":
        case "blank-title-skips-save":
          await expectClosed(app, id);
          break;
        case "saved":
          expectSaved(app, id, "Release plan");
          break;
        case "keyboard-saved":
          expectSaved(app, id, base.props.initialTitle);
          break;
        case "typed":
          expect(app.value(part(id, "input"))).toBe("  Release plan  ");
          expect(app.enabled(part(id, "save"))).toBe(true);
          expect(probeCount(app, "save")).toBe(0);
          break;
        case "cancel-hovered":
        case "save-hovered": {
          const name = result === "cancel-hovered" ? "cancel" : "save";
          const fill = app.viewStyle(part(id, name))?.backgroundColor;
          expect(fill).not.toBe(fills[name]);
          expectReactBox({ id: `${id}-${name}`, hover: fill ?? null }, {
            id: `${id}-${name}`, hover: lightReference.nodes.find((node) => node.testID === `${id}-${name}`)?.states.hover.background,
          });
          break;
        }
        case "cancel-focused":
          await app.keyboard.press("enter");
          await expectClosed(app, id);
          break;
        case "input-enter":
        case "saving-escape":
        case "saving-close-key":
          expect(app.shows(byId(id))).toBe(true);
          expect(probeCount(app, "open:false")).toBe(0);
          expect(probeCount(app, "save")).toBe(0);
          break;
        default:
          throw new Error(`Missing assertions for ${scenario.id}`);
      }
    });
  }

  test("a blank title cannot be saved, but can be cancelled", async () => {
    const id = `${unit}-blank-title`;
    const app = await openState(id);
    await expect(app.press(part(id, "save"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "save")).toBe(0);
    await app.press(part(id, "cancel"));
    await expectClosed(app, id);
  });

  test("while saving, neither the disabled controls nor dismiss attempts change the dialog", async () => {
    const id = `${unit}-saving`;
    const app = await openState(id);
    expect(app.accessibility("label:Title")?.disabled).toBe(true);
    expect(app.accessibility(part(id, "save"))?.name).toBe("Saving...");
    for (const action of ["save", "cancel"]) {
      await expect(app.press(part(id, action))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    await app.press("label:Close");
    await app.press(part(id, "backdrop"), { position: { x: 8, y: 8 } });
    expect(app.shows(byId(id))).toBe(true);
    expect(app.value(part(id, "input"))).toBe(base.props.initialTitle);
    expect(probeCount(app, "open:false")).toBe(0);
    expect(probeCount(app, "save")).toBe(0);
  });

  test("the close button and the backdrop each dismiss once when not saving", async () => {
    for (const close of ["button", "backdrop"]) {
      const app = await openState(base.id);
      if (close === "button") await app.press("label:Close");
      else await app.press(part(base.id, "backdrop"), { position: { x: 8, y: 8 } });
      await expectClosed(app, base.id);
    }
  });

  test("long preview scrolls inside a 160 pt frame without moving the footer", async () => {
    const id = `${unit}-long-preview`;
    const app = await openState(id);
    const preview = part(id, "preview");
    const text = `text:${saveProjectPlanDialogState(id).props.sourceText}`;
    const top = app.layout(text)!.y;
    const footer = app.layout(part(id, "footer"))!.y;
    expect(app.layout(part(id, "preview-frame"))?.height).toBe(160);
    await app.scroll(preview, 90);
    expect(app.layout(text)!.y).toBeLessThan(top);
    expect(app.layout(part(id, "footer"))!.y).toBe(footer);
  });
});
