import { expect, test } from "nsh/test";

import { appFontSources, resolveAppFontTokens } from "../../src/state/theme-fonts";

const system = { uiFont: "system", monoFont: "system-mono", customUiFont: "", customMonoFont: "" } as const;
const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
const MONO = '"SFMono-Regular", "Menlo", "Cascadia Mono", "Segoe UI Mono", monospace';

test("the default font tokens follow React's stacks, not a theme's configured fonts", () => {
  expect(resolveAppFontTokens(system, false)).toEqual({ "font-sans": SANS, "font-mono": MONO });
});

test("a chosen interface or code font replaces the default stack and custom names keep the fallback", () => {
  expect(resolveAppFontTokens({ ...system, uiFont: "inter", monoFont: "jetbrains-mono" }, false)).toEqual({
    "font-sans": '"Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    "font-mono": '"JetBrains Mono", "SFMono-Regular", "Menlo", monospace',
  });
  expect(resolveAppFontTokens({ ...system, uiFont: "custom", monoFont: "custom", customUiFont: "My Sans", customMonoFont: "My Mono" }, false)).toEqual({
    "font-sans": `"My Sans", ${SANS}`,
    "font-mono": `"My Mono", ${MONO}`,
  });
});

test("enterprise mode falls back from a source font while a custom installed family stays", () => {
  expect(resolveAppFontTokens({ ...system, uiFont: "inter", monoFont: "jetbrains-mono" }, true)).toEqual({
    "font-sans": SANS,
    "font-mono": MONO,
  });
  expect(resolveAppFontTokens({ ...system, uiFont: "custom", customUiFont: "My Sans" }, true)["font-sans"]).toBe(`"My Sans", ${SANS}`);
});

test("source font URLs match the files React loads", () => {
  expect(appFontSources({ ...system, uiFont: "inter", monoFont: "jetbrains-mono" }, false)).toEqual([
    { family: "Inter", url: "https://cdn.jsdelivr.net/npm/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2" },
    { family: "JetBrains Mono", url: "https://cdn.jsdelivr.net/npm/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2" },
  ]);
  expect(appFontSources({ ...system, uiFont: "inter" }, true)).toEqual([]);
});
