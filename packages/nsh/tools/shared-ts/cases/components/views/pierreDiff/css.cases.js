import { describe, expect, test } from "bun:test";
import { HIDE_COLUMN_SCROLLBAR_CSS, HUNK_ACTION_OVERLAY_CSS, WEBKIT_SCROLL_FIX_CSS } from "@/components/views/pierreDiff/css";

describe("pierre diff css", () => {
  test("hunk action overlay", () => {
    expect(HUNK_ACTION_OVERLAY_CSS);
  });
  test("hide column scrollbar", () => {
    expect(HIDE_COLUMN_SCROLLBAR_CSS);
  });
  test("webkit scroll fix", () => {
    expect(WEBKIT_SCROLL_FIX_CSS);
  });
});
