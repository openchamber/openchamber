import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { ADD_PLUGIN_DIALOG, addPluginDialogFrame, addPluginDialogStates } from "../../src/ui/add-plugin-dialog.states";
import interactions from "../../units/add-plugin-dialog/interactions.json";
import reactDark from "../../units/add-plugin-dialog/react.dark.layout.json";
import reactLight from "../../units/add-plugin-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const unit = ADD_PLUGIN_DIALOG;
const id = (part?: string) => `id:${part ? `${unit}-${part}` : unit}`;
const popup = id();
const submit = id("submit");
const spec = id("spec");
const options = id("options-field");
const project = id("radio-project");
const user = id("radio-user");

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("type" in step && step.type !== undefined) await app.type(`id:${step.type}`, step.text);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

async function unavailable(app: App, selector: string) {
  expect(app.enabled(selector)).toBe(false);
  await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
}

const seen = (app: App, text: string) => app.waitUntil(() => app.texts().includes(text));

describe("AddPluginDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the initial dialog has React's height, fill and texts in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === unit);
      expect(expected).toBeDefined();
      expectReactBox({ id: expected?.testID, height: app.layout(popup)?.height }, { id: expected?.testID, height: expected?.bounds.height });
      expectReactBox({ id: unit, fill: app.viewStyle(popup)?.backgroundColor ?? null }, { id: unit, fill: expected?.background });
      expectReactTexts(app, react.nodes);
    });
  }

  for (const scene of interactions) {
    test(scene.id, async () => {
      const frame = addPluginDialogFrame(scene.from);
      const app = await openUnit(frame.id, { width: frame.width, height: frame.height });
      if (frame.locale === "ar") await seen(app, "إضافة مكوّن إضافي");
      await play(app, scene.steps);

      switch (scene.id) {
        case `${unit}-opened`:
          expect(app.shows(popup)).toBe(true);
          expect(probeCount(app, "open")).toBe(1);
          expect(app.enabled(submit)).toBe(false);
          break;
        case `${unit}-path`:
          expect(app.accessibility(id("tabs-path"))?.selected).toBe(true);
          expect(app.enabled(submit)).toBe(true);
          await app.press(submit);
          expect(probeCount(app, 'entry:{"spec":"/work/plugin.ts","scope":"user"}')).toBe(1);
          expect(probeCount(app, "onOpenChange:false")).toBe(1);
          break;
        case `${unit}-file`:
          expect(app.accessibility(id("tabs-file"))?.selected).toBe(true);
          expect(app.count(spec)).toBe(0);
          expect(app.enabled(submit)).toBe(false);
          expect(app.accessibility("label:Filename")?.name).toBe("Filename");
          expect(app.accessibility(id("content-field"))?.name).toBe("Content");
          expect(app.accessibility(id("content-resize"))?.role).toBe("adjustable");
          expect(app.accessibility(id("content-resize"))?.name).toBe("Resize textarea");
          break;
        case `${unit}-configured`:
          expect(app.accessibility(project)?.checked).toBe("true");
          expect(app.accessibility(user)?.checked).toBe("false");
          await app.press(submit);
          expect(probeCount(app, 'entry:{"spec":"example-plugin@1.2.3","options":{"enabled":true},"scope":"project"}')).toBe(1);
          expect(probeCount(app, "createEntry")).toBe(1);
          expect(probeCount(app, "onOpenChange:false")).toBe(1);
          break;
        case `${unit}-options-invalid`:
        case `${unit}-filename-invalid`:
          await unavailable(app, submit);
          expect(probeCount(app, "createEntry") + probeCount(app, "createFile")).toBe(0);
          break;
        case `${unit}-file-ready`:
          expect(app.accessibility(project)?.checked).toBe("true");
          await app.press(submit);
          expect(probeCount(app, 'file:{"fileName":"custom-plugin.ts","content":"export {};\\n","scope":"project"}')).toBe(1);
          expect(probeCount(app, "createFile")).toBe(1);
          expect(probeCount(app, "onOpenChange:false")).toBe(1);
          break;
        case `${unit}-rtl-long`:
          expect(app.accessibility("role:dialog")?.name).toBe("إضافة مكوّن إضافي");
          expect(app.layout(user)?.x).toBeGreaterThan(app.layout(project)?.x ?? 0);
          expect(app.enabled(submit)).toBe(true);
          break;
        case `${unit}-rejected`:
          expect(probeCount(app, "createEntry")).toBe(1);
          expect(probeCount(app, "onOpenChange:false")).toBe(0);
          await app.type(spec, "-updated");
          expect(app.count(id("spec-rejected"))).toBe(0);
          break;
        case `${unit}-submitting`:
          await unavailable(app, submit);
          expect(app.enabled("label:Spec")).toBe(false);
          expect(app.enabled(options)).toBe(false);
          await unavailable(app, id("cancel"));
          await unavailable(app, project);
          await app.press("label:Close");
          await app.press(id("backdrop"), { position: { x: 8, y: 8 } });
          expect(app.shows(popup)).toBe(true);
          expect(probeCount(app, "createEntry")).toBe(1);
          expect(probeCount(app, "onOpenChange:false")).toBe(0);
          break;
        case `${unit}-canceled`:
        case `${unit}-escaped`:
          await app.waitFor(popup, { state: "gone" });
          expect(probeCount(app, "onOpenChange:false")).toBe(1);
          expect(probeCount(app, "createEntry")).toBe(0);
          break;
        case `${unit}-options-focused`:
          await app.keyboard.press("y");
          expect(app.value(options)).toBe("y");
          expect(app.value("label:Spec")).toBe("");
          break;
        case `${unit}-submit-hover`:
          expect(app.enabled(submit)).toBe(true);
          expect(probeCount(app, "createEntry")).toBe(0);
          break;
        case `${unit}-created`:
        case `${unit}-restart-required`:
          await seen(app, scene.id.endsWith("restart-required") ? "opencode reload failed — restart required" : "Plugin added");
          await app.waitFor(popup, { state: "gone" });
          expect(probeCount(app, "createEntry")).toBe(1);
          expect(probeCount(app, "onOpenChange:false")).toBe(1);
          break;
        case `${unit}-create-error`:
          await seen(app, "Failed to delete plugin");
          expect(app.shows(popup)).toBe(true);
          expect(app.enabled(submit)).toBe(true);
          expect(probeCount(app, "createEntry")).toBe(1);
          expect(probeCount(app, "onOpenChange:false")).toBe(0);
          break;
        default:
          throw new Error(`Missing expectation for ${scene.id}`);
      }
    });
  }

  test("names the controls and focuses the spec without making Enter submit it", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("role:dialog")?.name).toBe("Add plugin");
    expect(app.accessibility("role:dialog")?.description).toBe("Use the + button above to add one");
    expect(app.accessibility("label:Close")?.role).toBe("button");
    const controls = [
      ["tabs-list", "tablist", "Tabs"],
      ["tabs-npm", "tab", "From npm"],
      ["tabs-path", "tab", "From local path"],
      ["tabs-file", "tab", "New file"],
      ["scope-user", "button", "User"],
      ["scope-project", "button", "Project"],
      ["radio-user", "radio", "User"],
      ["radio-project", "radio", "Project"],
      ["options-resize", "adjustable", "Resize textarea"],
      ["cancel", "button", "Cancel"],
      ["submit", "button", "Add"],
    ];
    for (const [part, role, name] of controls) {
      expect(app.accessibility(id(part))).toMatchObject({ role, name });
    }
    expect(app.accessibility("label:Spec")?.name).toBe("Spec");
    expect(app.accessibility(options)?.name).toBe("Options (JSON)");
    await unavailable(app, submit);
    await app.keyboard.press("x");
    expect(app.value("label:Spec")).toBe("x");
    await app.keyboard.press("return");
    expect(probeCount(app, "createEntry")).toBe(0);
    expect(app.shows(popup)).toBe(true);
  });

  test("tab changes and reopening clear drafts and restore the default scope", async () => {
    const app = await openUnit(`${unit}-project`);
    expect(app.accessibility(project)?.checked).toBe("true");
    await app.press(user);
    await app.type(spec, "old-spec");
    await app.type(options, '{"enabled":true}');
    await app.press(id("tabs-path"));
    expect(app.value("label:Spec")).toBe("");
    expect(app.value(options)).toBe("");
    expect(app.accessibility(project)?.checked).toBe("true");
    await app.press(id("tabs-file"));
    await app.type(id("filename"), "plugin.ts");
    await app.press("label:Close");
    await app.waitFor(popup, { state: "gone" });
    expect(probeCount(app, "onOpenChange:false")).toBe(1);
    await app.press(id("trigger"));
    expect(app.accessibility(id("tabs-npm"))?.selected).toBe(true);
    expect(app.value("label:Spec")).toBe("");
    expect(app.accessibility(project)?.checked).toBe("true");
  });

  test("only a nonempty spec and a JSON object or empty options can enable Add", async () => {
    const app = await openUnit(unit);
    await app.type(spec, "   ");
    expect(app.enabled(submit)).toBe(false);
    await app.type(spec, "example-plugin");
    for (const value of ["null", "42", "{"]) {
      await app.type(options, value);
      await unavailable(app, submit);
      await app.clear(options);
      expect(app.enabled(submit)).toBe(true);
    }
    expect(probeCount(app, "createEntry")).toBe(0);
  });

  test("the project choice is absent without a checkout, and the backdrop dismisses once", async () => {
    const app = await openUnit(`${unit}-user-only`);
    expect(app.accessibility(user)?.checked).toBe("true");
    expect(app.count(project)).toBe(0);
    await app.press(id("backdrop"), { position: { x: 8, y: 8 } });
    await app.waitFor(popup, { state: "gone" });
    expect(probeCount(app, "onOpenChange:false")).toBe(1);
  });

  test("the narrow frame keeps the dialog and its actions inside the viewport", async () => {
    const frame = addPluginDialogFrame(`${unit}-narrow`);
    const app = await openUnit(frame.id, { width: frame.width, height: frame.height });
    const panel = app.layout(popup);
    expect(panel?.width).toBe(frame.width - 32);
    expect(app.layout(submit)?.clipped).toBe(false);
    expect(new Set(addPluginDialogStates.map(({ id: state }) => state)).size).toBe(addPluginDialogStates.length);
  });
});
