import { describe, expect, test } from "nsh/test";

import { fileEditorExtensionsOf } from "../../../../../../src/ported/components/views/files/view/useFileEditorExtensions";

const base = { path: "/p/src/main.ts", language: "typescript", wrapLines: false, fontSize: 14, isMobile: false, support: null };

describe("useFileEditorExtensions", () => {
  test("without a selected file the editor gets only the font size, as React gives only its theme", () => {
    expect(fileEditorExtensionsOf({ ...base, path: null })).toEqual({ fontSize: 14 });
  });

  test("a file gets its language, the wrap setting, bracket closing and indent guides", () => {
    expect(fileEditorExtensionsOf({ ...base, wrapLines: true })).toEqual({
      fontSize: 14, language: "typescript", softWrap: true, autoClose: true, indentGuides: true, folding: true,
    });
  });

  test("folding is a desktop aid, off on a phone as React adds codeFolding only off mobile", () => {
    expect(fileEditorExtensionsOf({ ...base, isMobile: true }).folding).toBe(false);
  });

  test("the platform's editor support adds the Git gutter, the JSON lint, import links and preview pinning", () => {
    const onDefinitionRequest = () => undefined;
    const onUserEdit = () => undefined;
    const decorations = [{ range: { start: { line: 0, column: 0 }, end: { line: 0, column: 3 } }, gutter: { class: "bg-status-info" } }];
    const extensions = fileEditorExtensionsOf({ ...base, support: { decorations, diagnostics: [], onDefinitionRequest, onUserEdit } });
    expect(extensions.decorations).toBe(decorations);
    expect(extensions.diagnostics).toEqual([]);
    expect(extensions.onDefinitionRequest).toBe(onDefinitionRequest);
    expect(extensions.onUserEdit).toBe(onUserEdit);
  });
});
