import { describe, expect, test } from "nsh/test";

import { editorLanguageOf } from "../../../../../../src/ported/components/views/files/view/useFileLanguage";

describe("useFileLanguage", () => {
  test("a known extension or file name gives packages/ui's language name", () => {
    expect(editorLanguageOf("/p/src/main.ts")).toBe("typescript");
    expect(editorLanguageOf("/p/Dockerfile")).toBe("dockerfile");
  });

  test("a file packages/ui does not name goes to the editor by its file name, which the native editor resolves", () => {
    expect(editorLanguageOf("/p/notes.unknownext")).toBe("notes.unknownext");
  });

  test("a path without a file name gives no language", () => {
    expect(editorLanguageOf("/p/")).toBeNull();
  });
});
