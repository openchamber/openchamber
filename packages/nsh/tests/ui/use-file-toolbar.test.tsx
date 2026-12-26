import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { fileToolbarCases } from "../../src/ui/use-file-toolbar.states";
import reactDark from "../../units/use-file-toolbar/react.dark.layout.json";
import reactLight from "../../units/use-file-toolbar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "use-file-toolbar";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `${unit}-${part}` });

type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("files view toolbar", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`selected files show matching React toolbar dimensions in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const { id, file } of fileToolbarCases()) {
        const frame: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === `${id}-frame`);
        expect(app.count(`id:${id}-frame`)).toBe(frame?.bounds.height === 0 ? 0 : 1);
        const row: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === id);
        if (!file) {
          expect(row).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        expect(row).toBeDefined();
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: row?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: row?.background });
      }
      const saving = t("filesView.editor.saving");
      expect(app.texts()).toContain(saving);
      expect(reference.nodes.some((node: ReferenceRow) => node.text?.includes(saving))).toBe(true);
    });
  }

  test("the comment action is a named pressed button controlled by the file", async () => {
    const app = await openCase("source");
    const control = target("source-comment-on-file");
    expect(app.accessibility(control)?.role).toBe("button");
    expect(app.accessibility(control)?.name).toBe(t("inlineComment.actions.commentOnFile"));
    expect(app.accessibility(control)?.pressed).toBe("false");
    await app.press(control);
    expect(app.accessibility(control)?.pressed).toBe("true");
    expect(probeCount(app, `${unit}-source:comment:true`)).toBe(1);
  });

  test("HTML annotation toggles the active preview and requests the correct unloaded preview", async () => {
    const available = await openCase("html-annotate-available");
    const direct = target("html-annotate-available-annotate");
    expect(available.accessibility(direct)?.role).toBe("button");
    expect(available.accessibility(direct)?.name).toBe(t("contextPanel.browser.annotate.toggle"));
    await available.press(direct);
    expect(available.accessibility(direct)?.pressed).toBe("true");
    expect(probeCount(available, `${unit}-html-annotate-available:annotating:true`)).toBe(1);
    const pending = await openCase("html-annotate-load");
    await pending.press(target("html-annotate-load-annotate"));
    expect(probeCount(pending, `${unit}-html-annotate-load:annotate-on-load:/workspace/docs/Readme.html`)).toBe(1);
    expect(pending.accessibility(target("html-annotate-load-mode"))?.pressed).toBe("true");
    for (const id of ["html-mobile", "html-vscode", "source"]) {
      const app = await openCase(id);
      expect(app.count(target(`${id}-annotate`))).toBe(0);
    }
  });

  test("path copies inline on desktop and from More on mobile", async () => {
    const label = t("filesView.editor.copyFilePathTitle", { path: "docs/Readme.html" });
    const desktop = await openCase("html-annotate-load");
    const path = `label:${label}`;
    expect(desktop.accessibility(path)?.role).toBe("button");
    await desktop.keyboard.press("tab");
    await desktop.keyboard.press("enter");
    expect(probeCount(desktop, `${unit}-html-annotate-load:copy-path:false`)).toBe(1);
    const mobile = await openCase("html-mobile");
    expect(mobile.count(path)).toBe(0);
    await mobile.press("id:toolbar-more");
    expect(mobile.accessibility(path)?.role).toBe("menuitem");
    await mobile.press(path);
    expect(probeCount(mobile, `${unit}-html-mobile:copy-path:true`)).toBe(1);
  });

  test("More opens and closes by keyboard, calls the menu handler, and offers auto-save on editable text", async () => {
    const app = await openCase("source");
    const autoSave = `label:${t("documentToolbar.autoSave")}`;
    for (let tab = 0; tab < 5; tab += 1) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${unit}-source:menu:true`)).toBe(1);
    expect(app.accessibility(autoSave)?.role).toBe("menuitem");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${unit}-source:menu:false`)).toBe(1);
    await app.press("id:toolbar-more");
    await app.press(autoSave);
    expect(probeCount(app, `${unit}-source:auto-save:true`)).toBe(1);
    const binary = await openCase("remote-download");
    await binary.press("id:toolbar-more");
    expect(binary.count(autoSave)).toBe(0);
    await binary.press(`label:${t("filesView.editor.saveFile")}`);
    expect(probeCount(binary, `${unit}-remote-download:download:/workspace/docs/Readme.png`)).toBe(1);
  });

  test("a closed Go to line field leaves no gap beside the save button", async () => {
    const app = await openCase("dirty-manual");
    const gap = () => {
      const save = app.layout(`label:${t("filesView.editor.saveNowManualTitle", { shortcut: "⌘S" })}`);
      const preview = app.layout(`label:${t("documentToolbar.preview")}`);
      return save && preview ? preview.x - save.x - save.width : undefined;
    };
    expect(gap()).toBe(10);
    await app.press("id:toolbar-more");
    await app.press(`label:${t("filesView.editor.goToLine")}`);
    expect(app.layout(`label:${t("goToLineDialog.actions.go")}`)?.width).toBeGreaterThan(0);
    await app.keyboard.press("escape");
    expect(gap()).toBe(10);
  });

  test("save and go-to-line are delegated to their controls", async () => {
    const diagram = await openCase("diagram-save");
    await diagram.press(`label:${t("filesView.diagram.saveDiagram")}`);
    expect(probeCount(diagram, `${unit}-diagram-save:save-diagram:/workspace/docs/Readme.drawio`)).toBe(1);
    const canvas = await openCase("canvas-save");
    await canvas.press(`label:${t("filesView.fileEditor.save")}`);
    expect(probeCount(canvas, `${unit}-canvas-save:save-canvas:/workspace/docs/Readme.canvas`)).toBe(1);
    const source = await openCase("source");
    await source.press("id:toolbar-more");
    await source.press(`label:${t("filesView.editor.goToLine")}`);
    expect(probeCount(source, `${unit}-source:go-to-line:true`)).toBe(1);
    expect(source.accessibility(`label:${t("goToLineDialog.actions.go")}`)?.disabled).toBe(true);
    await source.keyboard.press("escape");
    expect(probeCount(source, `${unit}-source:go-to-line:false`)).toBe(1);
  });
});
