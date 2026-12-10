import { expect, test } from "nsh/test";

import {
  getToolDiffPreviewText,
  isToolDiffPreviewOversized,
  TOOL_DIFF_PREVIEW_MAX_CHARS,
  TOOL_DIFF_PREVIEW_MAX_LINES,
} from "../../src/lib/tool-diff-preview-limit";
import fixture from "./tool-diff-preview-limit.react.fixture.json";

type FixtureCase =
  | { operation: "limits"; input: []; expected: [number, number] }
  | { operation: "preview"; input: [string]; expected: [boolean, string] };

// SAFETY: the frozen React fixture uses the tagged operation and its matching input and output tuples for every row.
const cases = fixture as FixtureCase[];

for (const [index, row] of cases.entries()) {
  test(`React fixture row ${index} (${row.operation})`, () => {
    if (row.operation === "limits") {
      expect(row.input).toEqual([]);
      expect(TOOL_DIFF_PREVIEW_MAX_CHARS).toBe(row.expected[0]);
      expect(TOOL_DIFF_PREVIEW_MAX_LINES).toBe(row.expected[1]);
      return;
    }

    expect(row.operation).toBe("preview");
    const diff = row.input[0];
    const oversized = row.expected[0];
    const preview = row.expected[1];

    expect(isToolDiffPreviewOversized(diff)).toBe(oversized);
    expect(getToolDiffPreviewText(diff)).toBe(preview);
  });
}

test("preserves diff previews at the exact character and line limits", () => {
  const characterLimit = "x".repeat(TOOL_DIFF_PREVIEW_MAX_CHARS);
  const lineLimit = Array.from({ length: TOOL_DIFF_PREVIEW_MAX_LINES }, () => "+line").join("\n");
  const terminatedLineLimit = `${lineLimit}\n`;

  expect(getToolDiffPreviewText(characterLimit)).toBe(characterLimit);
  expect(getToolDiffPreviewText(lineLimit)).toBe(lineLimit);
  expect(getToolDiffPreviewText(terminatedLineLimit)).toBe(terminatedLineLimit);
});

test("bounds oversized single-line diff previews by character count", () => {
  const patch = `+${"x".repeat(TOOL_DIFF_PREVIEW_MAX_CHARS + 1_000)}`;
  const preview = getToolDiffPreviewText(patch);

  expect(isToolDiffPreviewOversized(patch)).toBe(true);
  expect(preview.endsWith("\n…")).toBe(true);
  expect(preview.length).toBe(TOOL_DIFF_PREVIEW_MAX_CHARS + 2);
});

test("does not cut an astral character in half at the character limit", () => {
  const patch = `+${"x".repeat(TOOL_DIFF_PREVIEW_MAX_CHARS - 2)}\u{1F600}${"y".repeat(100)}`;
  const preview = getToolDiffPreviewText(patch);
  const body = preview.slice(0, -2);

  expect(isToolDiffPreviewOversized(patch)).toBe(true);
  expect(body).toBe(`+${"x".repeat(TOOL_DIFF_PREVIEW_MAX_CHARS - 2)}`);
  expect(/[\uD800-\uDFFF]/.test(body)).toBe(false);
});

test("counts bare carriage returns as line separators", () => {
  const patch = Array.from(
    { length: TOOL_DIFF_PREVIEW_MAX_LINES + 1 },
    (_, index) => `+${index}`,
  ).join("\r");

  expect(isToolDiffPreviewOversized(patch)).toBe(true);
  expect(getToolDiffPreviewText(patch).split("\r")).toHaveLength(TOOL_DIFF_PREVIEW_MAX_LINES);
});
