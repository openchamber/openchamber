import { expect, test } from "nsh/test";

import { viewportContent } from "../../src/app/mobile-keyboard-mode";

const VIEWPORT = "width=device-width, initial-scale=1, viewport-fit=cover";

test("the keyboard mode adds and removes only its own part of the viewport", () => {
  const resized = viewportContent(VIEWPORT, "resize-content");
  expect(resized).toBe(`${VIEWPORT}, interactive-widget=resizes-content`);
  expect(viewportContent(resized, "resize-content")).toBe(resized);
  expect(viewportContent(resized, "native")).toBe(VIEWPORT);
});
