import { describe, expect, test } from "nsh/test";

import { fileEditorExtensionsOf } from "../../../../../../src/ported/components/views/files/view/useFileEditorExtensions";

const base = { path: "/p/src/main.ts", language: "typescript", wrapLines: false, fontSize: 14, isMobile: false };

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
});
