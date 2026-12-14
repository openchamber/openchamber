import { describe, expect, test } from "nsh/test";

import { keyboardOverlap } from "../../../../../../src/ported/components/views/files/view/useFileMobileKeyboard";

describe("useFileMobileKeyboard", () => {
  test("without a keyboard nothing scrolls", () => {
    expect(keyboardOverlap(780, 800, 0)).toBe(0);
  });

  test("a caret that ends within 20 points of the keyboard, or under it, scrolls by the overlap", () => {
    expect(keyboardOverlap(500, 800, 300)).toBe(20);
    expect(keyboardOverlap(600, 800, 300)).toBe(120);
  });

  test("a caret clear of the keyboard by more than 20 points stays", () => {
    expect(keyboardOverlap(400, 800, 300)).toBe(0);
  });
});
