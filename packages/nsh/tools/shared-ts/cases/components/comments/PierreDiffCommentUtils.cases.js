import { describe, expect, test } from "bun:test";
import {
  buildPierreLineAnnotations,
  buildPierreSelectionAnnotation,
  toPierreAnnotationId
} from "@/components/comments/PierreDiffCommentUtils";
const draft = (id, endLine, side) => ({ id, endLine, startLine: 1, side, text: `body ${id}` });

describe("toPierreAnnotationId", () => {
  test("review", () => {
    expect(toPierreAnnotationId({ type: "review", id: "r1" }));
  });
  test("new with side", () => {
    expect(toPierreAnnotationId({ type: "new", selection: { start: 3, end: 7, side: "deletions" } }));
  });
  test("new reversed range", () => {
    expect(toPierreAnnotationId({ type: "new", selection: { start: 9, end: 2 } }));
  });
  test("new single line", () => {
    expect(toPierreAnnotationId({ type: "new", selection: { start: 0, end: 0 } }));
  });
  test("saved draft", () => {
    expect(toPierreAnnotationId({ type: "saved", draft: draft("d1", 4) }));
  });
  test("edit draft", () => {
    expect(toPierreAnnotationId({ type: "edit", draft: draft("d-é", 4) }));
  });
});

describe("buildPierreSelectionAnnotation", () => {
  test("null selection", () => {
    expect(buildPierreSelectionAnnotation(null, null));
  });
  test("selection while editing", () => {
    expect(buildPierreSelectionAnnotation({ start: 1, end: 2 }, "d1"));
  });
  test("selection without side", () => {
    expect(buildPierreSelectionAnnotation({ start: 5, end: 2 }, null));
  });
  test("selection with side", () => {
    expect(buildPierreSelectionAnnotation({ start: 2, end: 8, side: "deletions" }, null));
  });
  test("empty editing id counts as none", () => {
    expect(buildPierreSelectionAnnotation({ start: 1, end: 1 }, ""));
  });
});

describe("buildPierreLineAnnotations", () => {
  test("empty", () => {
    expect(buildPierreLineAnnotations({ drafts: [], editingDraftId: null }));
  });
  test("drafts with sides and edit", () => {
    expect(buildPierreLineAnnotations({
      drafts: [draft("a", 10, "original"), draft("b", 3, "modified"), draft("c", 4)],
      editingDraftId: "b"
    }));
  });
  test("non-finite end lines skipped", () => {
    expect(buildPierreLineAnnotations({
      drafts: [draft("nan", Number.NaN), draft("inf", Number.POSITIVE_INFINITY), draft("ok", 2)],
      editingDraftId: null
    }));
  });
  test("fractional and low end lines", () => {
    expect(buildPierreLineAnnotations({
      drafts: [draft("f", 4.9), draft("z", 0), draft("n", -5)],
      editingDraftId: null
    }));
  });
  test("review items appended", () => {
    expect(buildPierreLineAnnotations({
      drafts: [draft("a", 1)],
      editingDraftId: null,
      reviewItems: [
        { id: "r1", lineNumber: 7, side: "additions", kind: "thread", thread: {} },
        { id: "r2", lineNumber: 2, side: "deletions", kind: "draft", comment: {} }
      ]
    }));
  });
});
