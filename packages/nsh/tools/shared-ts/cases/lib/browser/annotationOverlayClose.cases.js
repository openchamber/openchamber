import { describe, expect, test } from "bun:test";
import { ANNOTATION_CLOSE_CSS, ANNOTATION_EDITOR_SETUP } from "@/lib/browser/annotationOverlayClose";

describe("annotation overlay", () => {
  test("close css", () => {
    expect(ANNOTATION_CLOSE_CSS);
  });
  test("editor setup", () => {
    expect(ANNOTATION_EDITOR_SETUP);
  });
});
