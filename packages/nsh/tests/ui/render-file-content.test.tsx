import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { contentSlots, fileContentDraft } from "../../src/ui/render-file-content.states";
import reactDark from "../../units/render-file-content/react.dark.layout.json";
import reactLight from "../../units/render-file-content/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const idFor = (state: string) => `render-file-content-${state}`;
const open = (state: string) => openUnit("render-file-content", {}, { state: idFor(state) });

describe("renderFileContent", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the empty frame and prompt match React, ${scheme}`, async () => {
      const app = await openUnit("render-file-content", { colorScheme: scheme });
      const id = idFor("empty");
      const node = react.nodes.find((node: { testID: string | null }) => node.testID === id);
      expect(node).toBeDefined();
      if (!node) return;
      expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: node.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node.background });
      for (const item of react.nodes) if (item.text) expect(app.texts()).toContain(item.text);
    });
  }

  test("file selection takes priority over loading and errors, and loading over previews", async () => {
    expect((await open("empty")).texts()).toContain(t("filesView.editor.pickFileFromTree"));
    for (const state of ["loading", "pdf-auth"]) {
      const app = await open(state);
      expect(app.texts()).toContain(contentSlots.loading);
      expect(app.texts()).not.toContain(contentSlots.artifact);
    }
    const failed = await open("error");
    expect(failed.texts()).toContain("example.ts: Permission denied");
    expect(failed.texts()).not.toContain(contentSlots.canvas);
  });

  for (const state of ["canvas", "artifact", "markdown", "html"] as const) {
    test(`chooses the ${state} renderer`, async () => {
      const app = await open(state);
      expect(app.texts()).toContain(contentSlots[state]);
      expect(app.texts()).not.toContain(contentSlots.source);
      if (state === "canvas") expect(app.texts()).not.toContain(contentSlots.artifact);
    });
  }

  test("read-only highlighting receives the actual file path and unsaved draft", async () => {
    expect((await open("read-only")).texts()).toContain(`/workspace/example.ts — ${fileContentDraft}`);
    for (const state of ["source", "diagram-source", "json-source", "markdown-source", "html-source"]) {
      expect((await open(state)).texts()).toContain(contentSlots.source);
    }
  });

  test("JSONC accepts comments and a trailing comma; expanding and collapsing reveal and hide nested values", async () => {
    const app = await open("json");
    const expand = `id:${idFor("json")}-json-expand`;
    const collapse = `id:${idFor("json")}-json-collapse`;
    expect(app.accessibility(expand)?.name).toBe(t("jsonTreeView.actions.expandAll"));
    expect(app.accessibility(expand)?.role).toBe("button");
    await app.press(expand);
    expect(app.texts()).toContain("42");
    await app.press(collapse);
    expect(app.texts()).not.toContain("42");
  });

  test("invalid and empty JSON show their diagnostics rather than a blank source editor", async () => {
    expect((await open("json-invalid")).texts()).toContain(t("jsonTreeView.error.invalidJsonTitle"));
    expect((await open("json-empty")).texts()).toContain(t("jsonTreeView.error.emptyJson"));
  });
});
