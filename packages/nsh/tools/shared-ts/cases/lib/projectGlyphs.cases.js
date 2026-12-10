import { expect, test } from "bun:test";
import { PROJECT_ICON_MAP, resolveProjectColor } from "@/lib/projectGlyphs";

test("known glyphs preserve their icon and unknown glyphs stay absent", () => {
  expect([PROJECT_ICON_MAP.code, PROJECT_ICON_MAP.terminal, PROJECT_ICON_MAP.unknown])
    .toEqual(["code-box", "terminal-box", undefined]);
});

test("hex and legacy color tokens resolve without inventing a fallback", () => {
  expect(["#aBcDeF", "error", "missing", null].map(resolveProjectColor))
    .toEqual(["#aBcDeF", "var(--status-error)", null, null]);
});
