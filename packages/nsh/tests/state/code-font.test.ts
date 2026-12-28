import { expect, test } from "nsh/test";

import { useUIStore } from "@/stores/useUIStore";

import { codeFontFamily } from "../../src/state/code-font";

// On Windows `ui-monospace` is Consolas, which Chromium skips for Cascadia Mono.
const MONO = '"SFMono-Regular", "Menlo", "Cascadia Mono", "Segoe UI Mono", monospace';

test("the terminal asks for the font Electron draws it in, a custom one included", () => {
  const family = codeFontFamily();
  expect(family()).toBe(MONO);
  useUIStore.setState({ monoFont: "custom", customMonoFont: "My Mono" });
  expect(family()).toBe(`"My Mono", ${MONO}`);
  useUIStore.setState({ monoFont: "system-mono", customMonoFont: "" });
  expect(family()).toBe(MONO);
});
