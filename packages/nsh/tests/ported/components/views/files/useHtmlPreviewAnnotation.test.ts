import { describe, expect, test } from "nsh/test";

import { useHtmlPreviewAnnotation } from "../../../../../src/ported/components/views/files/useHtmlPreviewAnnotation";

describe("HTML preview annotation in NSH", () => {
  test("is reported unavailable, never annotating, and its toggle starts nothing", () => {
    const annotation = useHtmlPreviewAnnotation({ frameRef: { current: null }, directory: "/repo", pageKey: "page-1", filePath: "/repo/index.html" });
    expect(annotation.available).toBe(false);
    expect(annotation.isAnnotating).toBe(false);
    annotation.toggle();
    expect(useHtmlPreviewAnnotation({ frameRef: { current: null }, directory: "/repo", pageKey: "page-2" }).isAnnotating).toBe(false);
  });
});
