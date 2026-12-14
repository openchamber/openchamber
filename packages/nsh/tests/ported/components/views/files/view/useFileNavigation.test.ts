import { describe, expect, test } from "nsh/test";

import { editorNavigationTarget, isEditorTextSyncedWithDraft } from "../../../../../../src/ported/components/views/files/view/useFileNavigation";

describe("file navigation against NSH's editor", () => {
  test("the editor counts as synced with the draft by length and its first and last 128 characters", () => {
    expect(isEditorTextSyncedWithDraft("", "")).toBe(true);
    expect(isEditorTextSyncedWithDraft("abc", "abcd")).toBe(false);
    expect(isEditorTextSyncedWithDraft("abc", "abd")).toBe(false);
    const draft = `${"a".repeat(200)}MIDDLE${"z".repeat(200)}`;
    expect(isEditorTextSyncedWithDraft(draft, draft)).toBe(true);
    expect(isEditorTextSyncedWithDraft(`${"a".repeat(200)}middle${"z".repeat(200)}`, draft)).toBe(true);
    expect(isEditorTextSyncedWithDraft(`${"a".repeat(200)}MIDDLE${"z".repeat(199)}y`, draft)).toBe(false);
  });

  test("the target line and column are clamped to the document as React clamps them, counted from 0", () => {
    const text = "first\nsecond line\n\nlast";
    expect(editorNavigationTarget(text, 2, 3)).toEqual({ line: 1, column: 2 });
    expect(editorNavigationTarget(text, 2, undefined)).toEqual({ line: 1, column: 0 });
    expect(editorNavigationTarget(text, 2, 99)).toEqual({ line: 1, column: 11 });
    expect(editorNavigationTarget(text, 0, 0)).toEqual({ line: 0, column: 0 });
    expect(editorNavigationTarget(text, 40, 2)).toEqual({ line: 3, column: 1 });
    expect(editorNavigationTarget(text, 3, 5)).toEqual({ line: 2, column: 0 });
    expect(editorNavigationTarget("", 5, 5)).toEqual({ line: 0, column: 0 });
  });
});
