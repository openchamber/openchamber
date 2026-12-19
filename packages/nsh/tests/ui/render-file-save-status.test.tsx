import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { fileSaveStates } from "../../src/ui/render-file-save-status.states";
import reactDark from "../../units/render-file-save-status/react.dark.layout.json";
import reactLight from "../../units/render-file-save-status/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("renderFileSaveStatus", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each state matches the measured React status in ${scheme}`, async () => {
      const app = await openUnit("render-file-save-status", { colorScheme: scheme });
      for (const state of fileSaveStates) {
        const expectedFrame = react.nodes.find((node: { testID: string | null }) => node.testID === `${state.id}-frame`);
        if (!expectedFrame) throw new Error(`Missing React fixture frame for ${state.id}`);
        expectReactBox({ id: expectedFrame?.testID, height: app.layout(`id:${state.id}-frame`)?.height }, { id: expectedFrame?.testID, height: expectedFrame.bounds.height });
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === state.id);
        if (state.branch === "empty") {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${state.id}`)).toBe(0);
          continue;
        }
        if (!expected) throw new Error(`Missing React status for ${state.id}`);
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${state.id}`)?.height, fill: app.viewStyle(`id:${state.id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height, fill: expected.background });
      }
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("each save button names and calls its own action, while status text is not a button", async () => {
    const app = await openUnit("render-file-save-status");
    for (const state of fileSaveStates) {
      if (state.branch === "empty" || state.branch === "saved" || state.branch === "saving") {
        expect(app.accessibility(`id:${state.id}`)?.role).not.toBe("button");
        continue;
      }
      const label = state.branch === "canvas" ? t("filesView.fileEditor.save")
        : state.branch === "diagram" ? t("filesView.diagram.saveDiagram")
        : t(state.draft.autoSaveEnabled ? "filesView.editor.saveNowTitle" : "filesView.editor.saveNowManualTitle", { shortcut: state.saveShortcut });
      const node = app.accessibility(`id:${state.id}`);
      expect({ role: node?.role, label: node?.label, disabled: node?.disabled }).toEqual({ role: "button", label, disabled: false });
      await app.press(`id:${state.id}`);
      const call = state.branch === "text" ? "draft" : state.branch;
      for (const action of ["draft", "canvas", "diagram"]) expect(probeCount(app, `${state.id}:${action}`)).toBe(action === call ? 1 : 0);
    }
    expect(app.texts()).toContain(t("filesView.editor.saving"));
    expect(app.texts()).toContain(t("filesView.editor.saved"));
  });

  test("Tab reaches the manual save and Enter activates it once", async () => {
    const app = await openUnit("render-file-save-status");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "save-auto-dirty:draft")).toBe(0);
    expect(probeCount(app, "save-manual-dirty:draft")).toBe(1);
  });

  test("pointer hover brings up the configured shortcut in the save tooltip", async () => {
    const app = await openUnit("render-file-save-status");
    await app.hover("id:save-auto-dirty");
    await app.waitUntil(() => app.texts().includes(t("filesView.editor.saveNowTitle", { shortcut: "⌘S" })));
    expect(probeCount(app, "save-auto-dirty:draft")).toBe(0);
  });
});
