import { describe, expect, test } from "bun:test";
import { createComposerEditorViewStore } from "@/components/chat/composer/editor/viewStore";

describe("createComposerEditorViewStore", () => {
  test("fresh store", () => {
    expect(createComposerEditorViewStore());
  });
  test("each call is a new object", () => {
    const a = createComposerEditorViewStore();
    const b = createComposerEditorViewStore();
    expect(a === b);
    a.historyEmptiedForRevision = { current: 3 };
    expect(b);
  });
});
